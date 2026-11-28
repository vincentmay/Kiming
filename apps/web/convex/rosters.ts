import {
  type Current,
  type Dated,
  type Move,
  type Played,
  type Tenure,
  isDated,
  mergeTenures,
} from "@bearing/domain";
import {
  type LpChange,
  type LpSpan,
  changesUrl,
  isTeam,
  nameKey,
  readSpans,
  spansUrl,
} from "@bearing/domain/leaguepedia";
import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  type ActionCtx,
  type MutationCtx,
  type QueryCtx,
  internalAction,
  internalMutation,
  internalQuery,
  query,
} from "./_generated/server";
import { alertMoves } from "./alerts";
import { putLineups, sameShape } from "./ingest";
import { ask } from "./leaguepedia";
import { competitor, lineupFields, tenure } from "./validators";

/**
 * Roster history: who was in which team and when, and the moves that follow from it.
 *
 * What each source says is kept as it came, in `lineups`: PandaScore's line-up of each team at
 * each event (written by `ingest.put`, at no cost in requests: the editions are read anyway),
 * Valve's match files (`valve.ts`), and Leaguepedia's dated stretches (here). Once a day
 * `derive` works out again the history of every team whose line-ups changed since its last
 * run (`mergeTenures` in the domain) and writes, into `tenures`, only the stretches that
 * changed. A move that is new and recent is sent to whoever follows its team or player and
 * has switched roster alerts on (`alerts.alertMoves`).
 *
 * Neither table is read by the world's frame, so none of this wakes the screens. Three small
 * queries read the history: a team's (`team`), a player's (`player`), and the latest moves of a
 * game (`moves`).
 *
 * What it costs a day, on the free plans:
 *
 *     Leaguepedia   at most 5 requests, 3 s apart: one for the changes since the last run,
 *                   four for the dated stretches of six teams each
 *     Valve         none of its own: the monthly ranking's files are read by `valve.sync`,
 *                   and once each, five older rankings (61 files a day, for five days)
 *     PandaScore    none: the line-ups come with the editions already read
 *     Convex        one action and one mutation per ten changed teams; each team reads its
 *                   own line-ups (a few kilobytes) and writes only stretches that changed
 */

const DAY = 86_400_000;
/** Teams worked out in one transaction. */
const TEAMS_PER_RUN = 10;
/** A day's chain of transactions stops here, and carries on the next day. */
const RUNS_PER_DAY = 600;
const CURSOR = "rosters:at";
/** A join or leave this recent is news, and may be sent as an alert. */
const FRESH_DAYS = 7;
/** Leaguepedia: requests in one run, and teams asked about in one request. */
const WIKI_REQUESTS = 5;
const TEAMS_PER_REQUEST = 6;
const BREATH = 3000;

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

async function digestOf(ctx: QueryCtx | MutationCtx, key: string) {
  return ctx.db
    .query("digests")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first();
}

async function setDigest(ctx: MutationCtx, key: string, hash: string) {
  const row = await digestOf(ctx, key);
  if (!row) await ctx.db.insert("digests", { key, hash });
  else if (row.hash !== hash) await ctx.db.patch("digests", row._id, { hash });
}

async function competitorOf(ctx: QueryCtx | MutationCtx, key: string) {
  const row = await ctx.db
    .query("competitors")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first();
  return row?.doc ?? null;
}

/** A stretch as the screens get it: without the database's own fields. */
function bare(row: Doc<"tenures">): Tenure {
  const { _id: _, _creationTime: __, ...t } = row;
  return t;
}

// ---------------------------------------------------------------------------------------------
// Working out the history

/**
 * One team's history worked out afresh from its line-ups, its roster now and the names the
 * sources write; only the stretches that changed are written. Returns the moves that are new
 * and recent: a join, however it is known, and a leave a source dates. A leave worked out from
 * playing is known only once the player has stopped, so it is never news.
 */
export async function rebuild(ctx: MutationCtx, team: string, today: string): Promise<Move[]> {
  const rows = await ctx.db
    .query("lineups")
    .withIndex("by_team", (q) => q.eq("team", team))
    .take(2000);
  const doc = await competitorOf(ctx, team);
  const game = rows[0]?.game ?? doc?.discipline;
  if (!game) return [];
  const roster = (
    await ctx.db
      .query("stints")
      .withIndex("by_doc_teamId", (q) => q.eq("doc.teamId", team))
      .take(150)
  )
    .map((r) => r.doc)
    .filter((s) => !s.to);

  // Valve and Leaguepedia name players; they are matched to the team's players by name, and
  // to any player of the game by that name where the team has none.
  const named = new Set<string>();
  const ids = new Set<string>(roster.map((s) => s.playerId));
  for (const row of rows) {
    for (const p of row.played ?? [])
      for (const w of p.who) (w.startsWith("@") ? named : ids).add(w);
    for (const d of row.dated ?? []) (d.who.startsWith("@") ? named : ids).add(d.who);
  }
  const byName = new Map<string, string>();
  if (named.size) {
    for (const id of [...ids].slice(0, 300)) {
      const c = await competitorOf(ctx, id);
      if (c?.kind === "player") byName.set(nameKey(c.handle), id);
    }
    const missing = [...named].filter((w) => !byName.has(nameKey(w.slice(1)))).slice(0, 20);
    for (const w of missing) {
      const found = await ctx.db
        .query("competitors")
        .withSearchIndex("search_doc_handle", (q) => q.search("doc.handle", w.slice(1)))
        .take(5);
      const hit = found.find(
        (r) =>
          r.doc.kind === "player" &&
          r.doc.discipline === game &&
          nameKey(r.doc.handle) === nameKey(w.slice(1)),
      );
      if (hit) byName.set(nameKey(w.slice(1)), hit.key);
    }
  }
  const resolve = (who: string) => (who.startsWith("@") ? byName.get(nameKey(who.slice(1))) : who);

  const played: Played[] = [];
  const dated: Dated[] = [];
  for (const row of rows) {
    if (row.src !== "leaguepedia")
      for (const p of row.played ?? []) {
        const pairs = p.who.flatMap((w, i) => {
          const id = resolve(w);
          return id ? [[id, p.roles?.[i] ?? ""] as const] : [];
        });
        if (!pairs.length) continue;
        played.push({
          from: p.from,
          to: p.to,
          who: pairs.map(([id]) => id),
          roles: pairs.map(([, role]) => role),
          src: row.src,
          ...(row.minor && { minor: true }),
        });
      }
    for (const d of row.dated ?? []) {
      const player = resolve(d.who);
      if (player) dated.push({ ...d, player, src: "leaguepedia" });
    }
  }
  // Since when a player is in the team, where an earlier job dated it: the wiki for League,
  // Valve's files for Counter-Strike.
  const by = game === "lol" ? "leaguepedia" : game === "cs2" ? "valve" : undefined;
  const current: Current[] = roster.map((s) => ({
    player: s.playerId,
    role: s.role,
    ...(s.from && by && { since: s.from, by }),
  }));

  const fresh = mergeTenures({ team, game, played, dated, current, today });
  const before = await ctx.db
    .query("tenures")
    .withIndex("by_team_and_from", (q) => q.eq("team", team))
    .take(2000);
  const old = new Map(before.map((r) => [r.id, r]));
  const keep = new Set(fresh.map((t) => t.id));
  const recent = dayOf(Date.parse(`${today}T00:00:00Z`) - FRESH_DAYS * DAY);
  const news: Move[] = [];
  for (const t of fresh) {
    const was = old.get(t.id);
    if (!was) await ctx.db.insert("tenures", t);
    else if (!sameShape(bare(was), t)) await ctx.db.replace("tenures", was._id, t);
    const base = { team, player: t.player, game, role: t.role };
    if (t.from && t.fromBy && t.from >= recent && t.from <= today && was?.from !== t.from)
      news.push({ id: `${t.id}|join`, kind: "join", date: t.from, by: t.fromBy, ...base });
    if (t.to && isDated(t.toBy) && t.to >= recent && t.to <= today && !was?.to)
      news.push({ id: `${t.id}|leave`, kind: "leave", date: t.to, by: t.toBy!, ...base });
  }
  for (const row of before) if (!keep.has(row.id)) await ctx.db.delete("tenures", row._id);
  return news;
}

/**
 * The teams whose line-ups changed since the last run, ten at a time, each in a transaction of
 * its own, in a chain. A team is worked out once however often its line-ups changed.
 */
export const derive = internalMutation({
  args: { runs: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { runs = 0 }) => {
    const source = await ctx.db.query("source").first();
    if (source?.kind !== "live" || source.loading) return null;
    const after = Number((await digestOf(ctx, CURSOR))?.hash ?? 0);
    const rows = await ctx.db
      .query("lineups")
      .withIndex("by_at", (q) => q.gt("at", after))
      .take(600);
    if (!rows.length) return null;
    // Rows written together share a moment: they are taken together, so none is passed over.
    const teams = new Set<string>();
    let until = after;
    let used = 0;
    for (const row of rows) {
      if (teams.size >= TEAMS_PER_RUN && row.at !== until) break;
      teams.add(row.team);
      until = row.at;
      used++;
    }
    const today = dayOf(Date.now());
    const news: Move[] = [];
    for (const team of teams) news.push(...(await rebuild(ctx, team, today)));
    await setDigest(ctx, CURSOR, String(until));
    if (news.length) await alertMoves(ctx, news);
    if ((used < rows.length || rows.length === 600) && runs < RUNS_PER_DAY)
      await ctx.scheduler.runAfter(0, internal.rosters.derive, { runs: runs + 1 });
    return null;
  },
});

// ---------------------------------------------------------------------------------------------
// Valve

/** A team's match days from Valve's files, added to those already kept. */
export const putValve = internalMutation({
  args: {
    teams: v.array(
      v.object({
        team: v.string(),
        days: v.array(v.object({ from: v.string(), to: v.string(), who: v.array(v.string()) })),
      }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, { teams }) => {
    for (const { team, days } of teams) {
      const key = `valve|${team}`;
      const row = await ctx.db
        .query("lineups")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      const all = new Map<string, { from: string; to: string; who: string[] }>();
      for (const d of [...(row?.played ?? []), ...days])
        all.set(`${d.from}|${[...d.who].sort().join(",")}`, { from: d.from, to: d.to, who: d.who });
      const played = [...all.values()].sort((a, b) => a.from.localeCompare(b.from));
      await putLineups(ctx, [{ key, team, game: "cs2", src: "valve", played }]);
    }
    return null;
  },
});

// ---------------------------------------------------------------------------------------------
// Leaguepedia

const teamRef = v.object({ id: v.string(), name: v.string(), short: v.string() });

/**
 * Where the wiki's job stands: the day it last read the changes to, and the League teams of the
 * events followed lately that it has not asked about yet.
 */
export const wikiState = internalQuery({
  args: {},
  returns: v.object({ since: v.optional(v.string()), waiting: v.array(teamRef) }),
  handler: async (ctx) => {
    const since = (await digestOf(ctx, "lp:changes"))?.hash;
    const asked = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", "lpteam:").lt("key", "lpteam:￿"))
      .take(4000);
    const done = new Set(asked.map((r) => r.key.slice("lpteam:".length)));
    // League events of the top tiers followed lately (`pandascore.store`), the latest first.
    const named = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", "league:").lt("key", "league:￿"))
      .take(4000);
    const events = named.sort((a, b) => b.hash.localeCompare(a.hash)).slice(0, 40);
    const waiting: Infer<typeof teamRef>[] = [];
    const seen = new Set<string>();
    for (const { key } of events) {
      const event = await ctx.db
        .query("tournaments")
        .withIndex("by_key", (q) => q.eq("key", key.slice("league:".length)))
        .first();
      for (const id of event?.doc.participantIds ?? []) {
        if (done.has(id) || seen.has(id)) continue;
        seen.add(id);
        const team = await competitorOf(ctx, id);
        if (team?.kind === "team") waiting.push({ id, name: team.name, short: team.short });
        if (waiting.length >= 40) return { since, waiting };
      }
    }
    return { since, waiting };
  },
});

/** The League teams the store has under names the wiki writes. */
export const teamsNamed = internalQuery({
  args: { names: v.array(v.string()) },
  returns: v.array(
    v.object({ id: v.string(), name: v.string(), short: v.string(), wiki: v.string() }),
  ),
  handler: async (ctx, { names }) => {
    const out = [];
    const seen = new Set<string>();
    for (const name of names.slice(0, 60)) {
      const rows = await ctx.db
        .query("competitors")
        .withSearchIndex("search_doc_name", (q) => q.search("doc.name", name))
        .take(5);
      for (const row of rows) {
        const doc = row.doc;
        if (doc.kind !== "team" || doc.discipline !== "lol" || seen.has(doc.id)) continue;
        if (!isTeam(name, doc)) continue;
        seen.add(doc.id);
        out.push({ id: doc.id, name: doc.name, short: doc.short, wiki: name });
      }
    }
    return out;
  },
});

/** The wiki's stretches of these teams, and how far the job has read. */
export const putDated = internalMutation({
  args: {
    teams: v.array(v.object({ team: v.string(), dated: lineupFields.dated })),
    since: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, { teams, since }) => {
    for (const { team, dated } of teams) {
      await putLineups(ctx, [{ key: `lp|${team}`, team, game: "lol", src: "leaguepedia", dated }]);
      await setDigest(ctx, `lpteam:${team}`, since);
    }
    await setDigest(ctx, "lp:changes", since);
    return null;
  },
});

/**
 * Once a day: Leaguepedia's dated stretches, then the history of every team whose line-ups
 * changed (`derive`).
 *
 * From the wiki, first who joined or left since the last run (one request), then every stretch
 * it has of the teams those changes touched, and of the League teams not yet asked about, six
 * teams to a request. At most five requests, three seconds apart.
 */
export const daily = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    try {
      await fromWiki(ctx);
    } catch (error) {
      console.warn(`rosters: the wiki's part failed (${String(error)}); the rest goes on`);
    }
    await ctx.runMutation(internal.rosters.derive, {});
    return null;
  },
});

async function fromWiki(ctx: ActionCtx): Promise<void> {
  const today = dayOf(Date.now());
  const state = await ctx.runQuery(internal.rosters.wikiState, {});
  const since = state.since ?? dayOf(Date.now() - 30 * DAY);
  const changes = await ask<LpChange>(changesUrl(since));
  // The wiki did not answer: another day.
  if (!changes) return;
  const roles = new Map<string, string>();
  for (const c of changes)
    if (c.role && !roles.has(nameKey(c.player))) roles.set(nameKey(c.player), c.role);
  const touched = [...new Set(changes.map((c) => c.team).filter(Boolean))];
  const matched = touched.length
    ? await ctx.runQuery(internal.rosters.teamsNamed, { names: touched })
    : [];
  const queue = [
    ...matched,
    ...state.waiting
      .filter((t) => !matched.some((m) => m.id === t.id))
      .map((t) => ({ ...t, wiki: t.name })),
  ];
  const done: { team: string; dated: ReturnType<typeof readSpans> }[] = [];
  for (let requests = 1; requests < WIKI_REQUESTS && queue.length; requests++) {
    const batch = queue.splice(0, TEAMS_PER_REQUEST);
    await pause(BREATH);
    const rows = await ask<LpSpan>(spansUrl(batch.map((t) => t.wiki)));
    if (!rows) break;
    // A full answer may end part of the way through a team: those after it wait for a run of
    // their own.
    const full = rows.length >= 500 && batch.length > 1;
    const cut = full ? rows.at(-1)?.team : undefined;
    for (const t of batch) {
      const mine = rows.filter((r) => isTeam(r.team, t));
      if (full && (!mine.length || (cut && isTeam(cut, t)))) continue;
      done.push({ team: t.id, dated: readSpans(mine, t, roles) });
    }
  }
  await ctx.runMutation(internal.rosters.putDated, { teams: done, since: today });
}

// ---------------------------------------------------------------------------------------------
// What the screens read

/** A team's stretches, the players' others around them, and the teams and players they name. */
const bundle = v.object({
  main: v.array(tenure),
  around: v.array(tenure),
  competitors: v.array(competitor),
});
type Bundle = Infer<typeof bundle>;
const EMPTY: Bundle = { main: [], around: [], competitors: [] };

/** Stretches of one team, as far back as the store has them. */
const TEAM_TENURES = 400;
/** Players of a team whose other stretches are read, the latest to move first. */
const NEIGHBOURS = 40;
/** Stretches of one player: every team they have been in. */
const PLAYER_TENURES = 60;
/** Moves of one game read at once, of joins and of leaves each. */
const MOVES = 30;
/** Teams and players read by name for one answer. */
const PEOPLE = 300;

async function usable(ctx: QueryCtx) {
  const source = await ctx.db.query("source").first();
  return !!source && !source.loading;
}

/** The latest day a stretch speaks of. */
const latest = (t: Tenure) => t.to ?? t.from ?? "";

async function withPeople(ctx: QueryCtx, main: Tenure[], around: Tenure[]): Promise<Bundle> {
  const ids = [...new Set([...main, ...around].flatMap((t) => [t.player, t.team]))].slice(
    0,
    PEOPLE,
  );
  const competitors = [];
  for (const id of ids) {
    const doc = await competitorOf(ctx, id);
    if (doc) competitors.push(doc);
  }
  return { main, around, competitors };
}

/** Every other stretch of these players, outside the stretches already had. */
async function aroundOf(ctx: QueryCtx, players: string[], had: Set<string>, each: number) {
  const out: Tenure[] = [];
  for (const player of players) {
    const rows = await ctx.db
      .query("tenures")
      .withIndex("by_player_and_from", (q) => q.eq("player", player))
      .take(each);
    for (const row of rows) if (!had.has(row.id)) out.push(bare(row));
  }
  return out;
}

/** One team's roster history, with where its players came from and went to. */
export const team = query({
  args: { team: v.string() },
  returns: bundle,
  handler: async (ctx, { team }) => {
    if (!(await usable(ctx))) return EMPTY;
    const main = (
      await ctx.db
        .query("tenures")
        .withIndex("by_team_and_from", (q) => q.eq("team", team))
        .take(TEAM_TENURES)
    ).map(bare);
    const moved = [
      ...new Set([...main].sort((a, b) => latest(b).localeCompare(latest(a))).map((t) => t.player)),
    ];
    const around = await aroundOf(
      ctx,
      moved.slice(0, NEIGHBOURS),
      new Set(main.map((t) => t.id)),
      30,
    );
    return withPeople(ctx, main, around);
  },
});

/** One player's career: every team they have been in. */
export const player = query({
  args: { player: v.string() },
  returns: bundle,
  handler: async (ctx, { player }) => {
    if (!(await usable(ctx))) return EMPTY;
    const main = (
      await ctx.db
        .query("tenures")
        .withIndex("by_player_and_from", (q) => q.eq("player", player))
        .take(PLAYER_TENURES)
    ).map(bare);
    return withPeople(ctx, main, []);
  },
});

/**
 * The latest joins and leaves of one game, of the teams of the top three tiers, and those of
 * the teams named (the viewer's own), with where each player came from or went to.
 */
export const moves = query({
  args: { game: lineupFields.game, teams: v.optional(v.array(v.string())) },
  returns: bundle,
  handler: async (ctx, { game, teams }) => {
    if (!(await usable(ctx))) return EMPTY;
    const found = new Map<string, Tenure>();
    const add = (rows: Doc<"tenures">[]) => {
      for (const row of rows) found.set(row.id, bare(row));
    };
    add(
      await ctx.db
        .query("tenures")
        .withIndex("by_game_and_minor_and_from", (q) =>
          q.eq("game", game).eq("minor", undefined).gte("from", "1990"),
        )
        .order("desc")
        .take(MOVES),
    );
    add(
      await ctx.db
        .query("tenures")
        .withIndex("by_game_and_minor_and_to", (q) =>
          q.eq("game", game).eq("minor", undefined).gte("to", "1990"),
        )
        .order("desc")
        .take(MOVES),
    );
    for (const team of (teams ?? []).slice(0, 12)) {
      add(
        await ctx.db
          .query("tenures")
          .withIndex("by_team_and_from", (q) => q.eq("team", team).gte("from", "1990"))
          .order("desc")
          .take(6),
      );
      add(
        await ctx.db
          .query("tenures")
          .withIndex("by_team_and_to", (q) => q.eq("team", team).gte("to", "1990"))
          .order("desc")
          .take(6),
      );
    }
    const main = [...found.values()];
    const around = await aroundOf(
      ctx,
      [...new Set(main.map((t) => t.player))],
      new Set(found.keys()),
      20,
    );
    return withPeople(ctx, main, around);
  },
});
