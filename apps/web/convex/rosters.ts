import { type Infer, v } from "convex/values";
import type { Move, Tenure } from "@bearing/domain";
import { DAY, isoDay } from "@bearing/domain/days";
import { bestTeam } from "@bearing/domain/leaguepedia";
import { pageKey } from "@bearing/domain/leaguepedia-career";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, query } from "./_generated/server";
import { alertMoves } from "./lib/alerts/moves";
import { sameShape } from "./lib/compare";
import { digestOf, digestsUnder, setDigest } from "./lib/digests";
import { CAREER, careersFromWiki, PAGE } from "./lib/rosters/careers";
import { bare, rebuild } from "./lib/rosters/history";
import {
  aroundOf,
  bundle,
  EMPTY,
  latest,
  NEIGHBOURS,
  PEOPLE,
  TEAM_TENURES,
  withPeople,
} from "./lib/rosters/read";
import { placesOf, squadOf, squadsFromWiki } from "./lib/rosters/squads";
import { fromWiki, TEAM_ASKED, teamRef, touchedTeam } from "./lib/rosters/wiki";
import { competitorOf, rowOf, usable } from "./lib/rows";
import { putLineups } from "./lib/store/lineups";
import { careerEvent, careerSpan, competitor, lineupFields } from "./lib/validators";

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

/** Teams worked out in one transaction. */
const TEAMS_PER_RUN = 10;

/** A day's chain of transactions stops here, and carries on the next day. */
const RUNS_PER_DAY = 600;

/**
 * Where `derive` stands. Renamed on 2026-11-29, when a stretch's start stopped being the first
 * day played: the first run after that works out every team again, a chain of ten at a time.
 */
const CURSOR = "rosters:at2";

/** Careers: players asked about in one run, and how long an answer stands. */
const CAREERS_PER_RUN = 10;

const CAREER_DAYS = 30;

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
    const after = Number((await digestOf(ctx, CURSOR)) ?? 0);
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
    const today = isoDay(Date.now());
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
      const row = await rowOf(ctx, "lineups", key);
      const all = new Map<string, { from: string; to: string; who: string[] }>();
      for (const d of [...(row?.played ?? []), ...days])
        all.set(`${d.from}|${[...d.who].sort().join(",")}`, { from: d.from, to: d.to, who: d.who });
      const played = [...all.values()].sort((a, b) => a.from.localeCompare(b.from));
      await putLineups(ctx, [{ key, team, game: "cs2", src: "valve", played }]);
    }
    return null;
  },
});

/**
 * Where the wiki's job stands: the day it last read the changes to, and the League teams of the
 * events followed lately that it has not asked about yet.
 */
export const wikiState = internalQuery({
  args: {},
  returns: v.object({ since: v.optional(v.string()), waiting: v.array(teamRef) }),
  handler: async (ctx) => {
    const since = await digestOf(ctx, "lp:changes");
    const asked = await digestsUnder(ctx, TEAM_ASKED, 4000);
    const done = new Set(asked.map((r) => r.key.slice(TEAM_ASKED.length)));
    // League events of the top tiers followed lately (`pandascore.store`), the latest first.
    const named = await digestsUnder(ctx, "league:", 4000);
    const events = named.sort((a, b) => b.hash.localeCompare(a.hash)).slice(0, 40);
    const waiting: Infer<typeof teamRef>[] = [];
    const seen = new Set<string>();
    for (const { key } of events) {
      const event = await rowOf(ctx, "tournaments", key.slice("league:".length));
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
    const pages = await digestsUnder(ctx, PAGE, 4000);
    const asked = await digestsUnder(ctx, CAREER, 4000);
    const when = new Map(asked.map((r) => [r.key.slice(CAREER.length), r.hash]));
    const stale = isoDay(Date.parse(`${today}T00:00:00Z`) - CAREER_DAYS * DAY);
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

/** Stretches of one player: every team they have been in. */
const PLAYER_TENURES = 60;

/** Moves of one game read at once, of joins and of leaves each. */
const MOVES = 30;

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
      const rows = await ctx.db
        .query("tenures")
        .withIndex("by_team_and_from", (q) => q.eq("team", team))
        .order("desc")
        .take(TEAM_TENURES);
      for (const day of ["from", "to", "first"] as const)
        add(
          rows
            .filter((row) => (row[day] ?? "") >= "1990")
            .sort((a, b) => b[day]!.localeCompare(a[day]!) || b._creationTime - a._creationTime)
            .slice(0, 6),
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
