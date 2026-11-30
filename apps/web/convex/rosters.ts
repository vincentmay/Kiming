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
  type LpCareerPlace,
  type LpCareerStats,
  type LpRename,
  PLACES_PLAYERS,
  STATS_PLAYERS,
  careerPlacesUrl,
  careerSpansUrl,
  careerStatsUrl,
  pageKey,
  readCareerEvents,
  readCareerSpans,
  renamesUrl,
  teamIdIn,
} from "@bearing/domain/leaguepedia-career";
import {
  type LpChange,
  type LpSpan,
  changesUrl,
  bestTeam,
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
import { placesOf, squadOf, squadPlace, squadView, squadsFromWiki } from "./squads";
import { careerEvent, careerSpan, competitor, lineupFields, tenure } from "./validators";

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
 * Neither table is read by the world's frame, so none of this wakes the screens. Small queries
 * read the history: a team's (`team`), a player's (`player`), the latest moves of a game
 * (`moves`), a League player's whole career (`career`) and who a team entered at one event
 * (`event`).
 *
 * A stretch's `from` is a join a source dates, and nothing else; a stretch known only from
 * play begins on its `first` day played, marked `firstEdge` where that is only the first
 * line-up Kiming has of the team (`mergeTenures` in the domain).
 *
 * League careers (`careers`): each League player whose wiki page the team's stretches name is
 * asked about once, again a month later, and again whenever the wiki records a move of theirs:
 * every team with dated days and role, every event with the wiki's sums of their games and the
 * team's final place (`sources/leaguepedia-career.ts`). Ten players a day.
 *
 * What it costs a day, on the free plans:
 *
 *     Leaguepedia   at most 5 requests, 3 s apart: one for the changes since the last run,
 *                   four for the dated stretches of six teams each; then, for the careers of
 *                   ten players, about 7 more (stretches, renames, three of games, two of places);
 *                   then the squads of up to eighteen League teams, at most 9 more (`squads.ts`)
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
/**
 * Where `derive` stands. Renamed on 2026-11-29, when a stretch's start stopped being the first
 * day played: the first run after that works out every team again, a chain of ten at a time.
 */
const CURSOR = "rosters:at2";
/** A join or leave this recent is news, and may be sent as an alert. */
const FRESH_DAYS = 7;
/** Leaguepedia: requests in one run, and teams asked about in one request. */
const WIKI_REQUESTS = 5;
/** Four teams' unbroken stretches, staff included, are some 350 rows: one answer holds them. */
const TEAMS_PER_REQUEST = 4;
/**
 * The teams asked about. Renamed on 2026-11-29, when the stretches came from `TenuresUnbroken`
 * instead of `Tenures`: every team is asked again, twenty-four a day.
 */
const TEAM_ASKED = "lpteam2:";
/** Careers: players asked about in one run, and how long an answer stands. */
const CAREERS_PER_RUN = 10;
const CAREER_DAYS = 30;
/** A player's wiki page, by Kiming's id (`lppage:<id>`), and the day they were last asked (`lpcareer:<id>`). */
const PAGE = "lppage:";
const CAREER = "lpcareer:";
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
  const pages = new Map<string, string>();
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
      if (!player) continue;
      const { page, ...rest } = d;
      dated.push({ ...rest, player, src: "leaguepedia" });
      if (page) pages.set(player, page);
    }
  }
  // The wiki's page of each player it names, for their career (`careers`).
  for (const [player, page] of pages) await setDigest(ctx, `${PAGE}${player}`, page);
  // Since when a player is in the team, where an earlier job dated it: a join by the wiki for
  // League, a first day played in Valve's files for Counter-Strike. Rows written before
  // `fromBy` are told apart by their game.
  const legacy = game === "lol" ? "leaguepedia" : game === "cs2" ? "valve" : undefined;
  const current: Current[] = roster.map((s) => {
    const by = s.fromBy ?? legacy;
    return { player: s.playerId, role: s.role, ...(s.from && by && { since: s.from, by }) };
  });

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
    // A join a source dates, or a first day played that is not merely the first line-up Kiming
    // has of the team. Stretches written before `first` kept the first day played in `from`.
    const join =
      t.from && t.fromBy
        ? { date: t.from, by: t.fromBy, was: was?.from }
        : t.first && t.firstBy && !t.firstEdge
          ? { date: t.first, by: t.firstBy, was: was?.first ?? was?.from }
          : undefined;
    if (join && join.date >= recent && join.date <= today && join.was !== join.date)
      news.push({ id: `${t.id}|join`, kind: "join", date: join.date, by: join.by, ...base });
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
      .withIndex("by_key", (q) => q.gte("key", TEAM_ASKED).lt("key", `${TEAM_ASKED}￿`))
      .take(4000);
    const done = new Set(asked.map((r) => r.key.slice(TEAM_ASKED.length)));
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
      // The one team the wiki's name means: its "T1" is not T1 Academy.
      const teams = rows.flatMap((row) =>
        row.doc.kind === "team" && row.doc.discipline === "lol" ? [row.doc] : [],
      );
      const doc = bestTeam(name, teams);
      if (!doc || seen.has(doc.id)) continue;
      seen.add(doc.id);
      out.push({ id: doc.id, name: doc.name, short: doc.short, wiki: name });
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
      await setDigest(ctx, `${TEAM_ASKED}${team}`, since);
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
 * it has of the teams those changes touched, and of the League teams not yet asked about, four
 * teams to a request. At most five requests, three seconds apart. Then the careers of ten
 * League players (`careers`), those the changes name first.
 */
export const daily = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    let moved: string[] = [];
    let touched: Infer<typeof touchedTeam>[] = [];
    try {
      ({ pages: moved, teams: touched } = await fromWiki(ctx));
    } catch (error) {
      console.warn(`rosters: the wiki's part failed (${String(error)}); the rest goes on`);
    }
    try {
      await squadsFromWiki(ctx, touched);
    } catch (error) {
      console.warn(`rosters: the squads failed (${String(error)}); the rest goes on`);
    }
    try {
      await careersFromWiki(ctx, moved, CAREERS_PER_RUN);
    } catch (error) {
      console.warn(`rosters: the careers failed (${String(error)}); the rest goes on`);
    }
    await ctx.runMutation(internal.rosters.derive, {});
    return null;
  },
});

const touchedTeam = v.object({
  id: v.string(),
  name: v.string(),
  short: v.string(),
  wiki: v.string(),
});

/**
 * The pages of the players the wiki's changes name (`pageKey`), for their careers to be asked
 * again, and the teams those changes touched, for their squads (`squads.ts`).
 */
async function fromWiki(
  ctx: ActionCtx,
): Promise<{ pages: string[]; teams: Infer<typeof touchedTeam>[] }> {
  const today = dayOf(Date.now());
  const state = await ctx.runQuery(internal.rosters.wikiState, {});
  const since = state.since ?? dayOf(Date.now() - 30 * DAY);
  const changes = await ask<LpChange>(changesUrl(since));
  // The wiki did not answer: another day.
  if (!changes) return { pages: [], teams: [] };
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
      const mine = rows.filter((r) => bestTeam(r.team, batch) === t);
      if (full && (!mine.length || (cut && isTeam(cut, t)))) continue;
      done.push({ team: t.id, dated: readSpans(mine, t, roles) });
    }
  }
  await ctx.runMutation(internal.rosters.putDated, { teams: done, since: today });
  return {
    pages: [...new Set(changes.map((c) => pageKey(c.player)).filter(Boolean))],
    teams: matched,
  };
}

// ---------------------------------------------------------------------------------------------
// Careers (League, from Leaguepedia)

/**
 * The League players whose careers are to be asked about, `count` at most: those never asked
 * first, then those whose page the wiki's latest changes name (`moved`, by `pageKey`), then
 * those last asked more than a month ago. A player is known by the page the team's stretches
 * name (`lppage:`), written by `rebuild`.
 */
export const careerState = internalQuery({
  args: { moved: v.array(v.string()), count: v.number(), today: v.string() },
  returns: v.array(v.object({ player: v.string(), page: v.string() })),
  handler: async (ctx, { moved, count, today }) => {
    const pages = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", PAGE).lt("key", `${PAGE}￿`))
      .take(4000);
    const asked = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", CAREER).lt("key", `${CAREER}￿`))
      .take(4000);
    const when = new Map(asked.map((r) => [r.key.slice(CAREER.length), r.hash]));
    const stale = dayOf(Date.parse(`${today}T00:00:00Z`) - CAREER_DAYS * DAY);
    const touched = new Set(moved);
    const order = (p: { player: string; page: string }) => {
      const day = when.get(p.player);
      if (!day) return 0;
      if (touched.has(pageKey(p.page)) && day < today) return 1;
      if (day < stale) return 2;
      return 3;
    };
    return pages
      .map((r) => ({ player: r.key.slice(PAGE.length), page: r.hash }))
      .map((p) => ({ p, rank: order(p), day: when.get(p.player) ?? "" }))
      .filter((x) => x.rank < 3)
      .sort((a, b) => a.rank - b.rank || a.day.localeCompare(b.day))
      .slice(0, count)
      .map((x) => x.p);
  },
});

/** One player's career as the wiki has it, written where it changed, and the day it was asked. */
export const putCareer = internalMutation({
  args: {
    player: v.string(),
    page: v.string(),
    spans: v.array(careerSpan),
    events: v.array(careerEvent),
    today: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, { player, page, spans, events, today }) => {
    await setDigest(ctx, `${CAREER}${player}`, today);
    // The wiki knows nothing of them under that page: nothing is written, and nothing removed.
    if (!spans.length && !events.length) return null;
    const row = await ctx.db
      .query("careers")
      .withIndex("by_player", (q) => q.eq("player", player))
      .first();
    const doc = { player, game: "lol" as const, src: "leaguepedia" as const, page, spans, events };
    if (!row) await ctx.db.insert("careers", { ...doc, checked: today });
    else {
      const { _id, _creationTime, checked: _checked, ...held } = row;
      // Only a change is written: the day asked is kept in the digest, not on the row.
      if (!sameShape(held, doc)) await ctx.db.replace("careers", _id, { ...doc, checked: today });
    }
    return null;
  },
});

/** Every row of a question, reading on past 500 rows, three answers at most; null if the wiki failed. */
async function askAll<T>(address: (offset: number) => string): Promise<T[] | null> {
  const out: T[] = [];
  for (let page = 0; page < 3; page++) {
    await pause(BREATH);
    const rows = await ask<T>(address(page * 500));
    if (!rows) return null;
    out.push(...rows);
    if (rows.length < 500) return out;
  }
  return out;
}

/**
 * The careers of up to `count` League players: their stretches, the renames of their teams,
 * the sums of their games at every event, and their events' final places. About seven
 * questions for ten players, three seconds apart. A player whose answers did not all come is
 * left for another day; the others are written.
 */
async function careersFromWiki(ctx: ActionCtx, moved: string[], count: number): Promise<void> {
  const today = dayOf(Date.now());
  const wanted = await ctx.runQuery(internal.rosters.careerState, { moved, count, today });
  if (!wanted.length) return;
  const pages = wanted.map((w) => w.page);
  const spanRows = await askAll<LpSpan>((offset) => careerSpansUrl(pages, offset));
  if (!spanRows) return;
  const teamNames = [...new Set(spanRows.map((r) => r.team).filter(Boolean))];
  await pause(BREATH);
  const renames = teamNames.length ? await ask<LpRename>(renamesUrl(teamNames.slice(0, 80))) : [];
  if (!renames) return;
  const stats: LpCareerStats[] = [];
  const statsDone = new Set<string>();
  for (let i = 0; i < pages.length; i += STATS_PLAYERS) {
    const chunk = pages.slice(i, i + STATS_PLAYERS);
    const rows = await askAll<LpCareerStats>((offset) => careerStatsUrl(chunk, offset));
    if (!rows) break;
    stats.push(...rows);
    for (const p of chunk) statsDone.add(pageKey(p));
  }
  const places: LpCareerPlace[] = [];
  const placesDone = new Set<string>();
  for (let i = 0; i < pages.length; i += PLACES_PLAYERS) {
    const chunk = pages.slice(i, i + PLACES_PLAYERS);
    const rows = await askAll<LpCareerPlace>((offset) => careerPlacesUrl(chunk, offset));
    if (!rows) break;
    places.push(...rows);
    for (const p of chunk) placesDone.add(pageKey(p));
  }
  // Kiming's ids for the teams the wiki names, where it has them.
  const named = [...new Set([...teamNames, ...stats.map((s) => s.team)])].slice(0, 60);
  const teams = named.length
    ? await ctx.runQuery(internal.rosters.teamsNamed, { names: named })
    : [];
  const teamId = teamIdIn(teams);
  const spans = readCareerSpans(spanRows, renames, teamId);
  const events = readCareerEvents(stats, places, teamId);
  for (const w of wanted) {
    const key = pageKey(w.page);
    if (!statsDone.has(key) || !placesDone.has(key)) continue;
    await ctx.runMutation(internal.rosters.putCareer, {
      player: w.player,
      page: w.page,
      spans: spans.get(key) ?? [],
      events: events.get(key) ?? [],
      today,
    });
  }
}

/**
 * Careers asked for by hand, to fill them in faster than ten a day:
 * `npx convex run rosters:careers '{"count":20}'`. Twenty at most a run, about fourteen questions.
 */
export const careers = internalAction({
  args: { count: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { count }) => {
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    await careersFromWiki(ctx, [], Math.min(Math.max(count ?? CAREERS_PER_RUN, 1), 20));
    return null;
  },
});

// ---------------------------------------------------------------------------------------------
// What the screens read

/**
 * A team's stretches, the players' others around them, and the teams and players they name. A
 * League team's page also gets its squad as Leaguepedia has it now (`squad`), and a player's
 * page where the player stands in the squads of their teams (`places`).
 */
const bundle = v.object({
  main: v.array(tenure),
  around: v.array(tenure),
  competitors: v.array(competitor),
  squad: v.optional(squadView),
  places: v.optional(v.array(squadPlace)),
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

async function withPeople(
  ctx: QueryCtx,
  main: Tenure[],
  around: Tenure[],
  more: string[] = [],
): Promise<Bundle> {
  const ids = [
    ...new Set([...more, ...[...main, ...around].flatMap((t) => [t.player, t.team])]),
  ].slice(0, PEOPLE);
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
    const squad = await squadOf(ctx, team);
    // The people the squad names that Kiming has, for their faces and links.
    const named = squad
      ? [...squad.members, ...squad.moves].flatMap((x) => (x.player ? [x.player] : []))
      : [];
    return { ...(await withPeople(ctx, main, around, named)), squad };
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
    // The squads of the teams they are in now or left lately, and of the teams they play for.
    const stints = await ctx.db
      .query("stints")
      .withIndex("by_doc_playerId", (q) => q.eq("doc.playerId", player))
      .take(20);
    const recent = [...main]
      .sort((a, b) => latest(b).localeCompare(latest(a)))
      .filter((t) => t.game === "lol");
    const teams = [
      ...new Set([
        ...stints.filter((s) => !s.doc.to).map((s) => s.doc.teamId),
        ...recent.map((t) => t.team),
      ]),
    ];
    const places = recent.length || stints.length ? await placesOf(ctx, player, teams) : [];
    return {
      ...(await withPeople(
        ctx,
        main,
        [],
        places.map((p) => p.team),
      )),
      places,
    };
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
    // Joins known only from play: their day is the first day played.
    add(
      await ctx.db
        .query("tenures")
        .withIndex("by_game_and_minor_and_first", (q) =>
          q.eq("game", game).eq("minor", undefined).gte("first", "1990"),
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
      add(
        await ctx.db
          .query("tenures")
          .withIndex("by_team_and_first", (q) => q.eq("team", team).gte("first", "1990"))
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

/**
 * A League player's whole career as Leaguepedia has it: every team with the days they joined
 * and left and the role (`spans`), and every event with the sums of their games and their
 * team's place (`events`); `seasonsOf` in the domain puts the events into seasons. Null where
 * Kiming has not asked yet, and for every other game, which has no source of careers.
 */
export const career = query({
  args: { player: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      page: v.string(),
      checked: v.string(),
      spans: v.array(careerSpan),
      events: v.array(careerEvent),
      competitors: v.array(competitor),
    }),
  ),
  handler: async (ctx, { player }) => {
    if (!(await usable(ctx))) return null;
    const row = await ctx.db
      .query("careers")
      .withIndex("by_player", (q) => q.eq("player", player))
      .first();
    if (!row) return null;
    // The teams it names that Kiming has, for their marks and links.
    const ids = [
      ...new Set([...row.spans, ...row.events].flatMap((x) => (x.team ? [x.team] : []))),
    ].slice(0, 60);
    const competitors = [];
    for (const id of ids) {
      const doc = await competitorOf(ctx, id);
      if (doc) competitors.push(doc);
    }
    return {
      page: row.page,
      checked: row.checked,
      spans: row.spans,
      events: row.events,
      competitors,
    };
  },
});

/** Teams of one event whose line-ups are read at once. */
const EVENT_TEAMS = 64;

/**
 * Who each team entered at one event, as the event's source lists them (PandaScore's line-up
 * of the edition, kept in `lineups` as the event is read), with their roles where the source
 * gives them, and the players named. This is the team as it was at the event, not as it is now.
 * Who actually played which games is in the games' lines (`playedFor` in the domain). Events
 * read before line-ups were kept (2026-11-16) have none here.
 */
export const event = query({
  args: { event: v.string() },
  returns: v.object({
    teams: v.array(
      v.object({
        team: v.string(),
        players: v.array(v.object({ player: v.string(), role: v.optional(v.string()) })),
      }),
    ),
    competitors: v.array(competitor),
  }),
  handler: async (ctx, { event }) => {
    if (!(await usable(ctx))) return { teams: [], competitors: [] };
    const prefix = `e|${event}|`;
    const rows = await ctx.db
      .query("lineups")
      .withIndex("by_key", (q) => q.gte("key", prefix).lt("key", `${prefix}\uffff`))
      .take(EVENT_TEAMS);
    const teams = rows.map((row) => {
      const seen = new Map<string, string | undefined>();
      for (const p of row.played ?? [])
        p.who.forEach((who, i) => {
          if (!who.startsWith("@")) seen.set(who, p.roles?.[i] || seen.get(who) || undefined);
        });
      return {
        team: row.team,
        players: [...seen].map(([player, role]) => (role ? { player, role } : { player })),
      };
    });
    const competitors = [];
    for (const id of teams.flatMap((t) => t.players.map((p) => p.player)).slice(0, PEOPLE)) {
      const doc = await competitorOf(ctx, id);
      if (doc) competitors.push(doc);
    }
    return { teams, competitors };
  },
});
