import {
  type PandaPast,
  PANDA_GAMES,
  leagueOf,
  leagueOfEvent,
  mapResult,
} from "@bearing/domain/pandascore";
import { regionOf } from "@bearing/domain/predict";
import type { ThenRow } from "@bearing/domain/ratings-history";
import { paginationOptsValidator } from "convex/server";
import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  type MutationCtx,
  type QueryCtx,
  internalAction,
  internalMutation,
  internalQuery,
  query,
} from "./_generated/server";
import { settleResult } from "./forecasts";
import { patchResult, result, writeResult } from "./results";
import { disciplineId } from "./validators";
import { HISTORY_WEEKS, REACH } from "./ratingsWalk";
import { readDigests } from "./ingest";

/**
 * Kiming's own team ratings, from every finished series PandaScore lists for the rated games
 * (and Rocket League's sets from start.gg, kept by `startgg.ts` and counted only once switched
 * on: docs/research/RATINGS.md §15).
 *
 * Two jobs. Once an hour `backfill` reads finished matches, the newest first, a hundred to a
 * page: at first back through two years, a little each hour; once that is done, only the pages
 * that are new since the last look, which is one request per game on most hours. The years
 * before those two come from `backfill.ts`. Once a day `recompute` works every game's strengths
 * out afresh from the last two years of results and the line-ups of who played them
 * (`@bearing/domain/predict`, studied in docs/research/RATINGS.md), and once a week adds a point
 * to every team's history and the week's series to its season. That job runs in Node
 * (`ratingsNode.ts`), for the memory the fit needs, and keeps its own copy of the two years in
 * file storage, so that a day reads only the results that changed (`changed`); its reads and
 * writes are here.
 *
 * The free plan allows 1,000 requests an hour and the hourly sync already uses about 300, so a
 * run of the backfill spends at most `BUDGET` of them, a second apart: PandaScore refuses bursts.
 */

const BASE = "https://api.pandascore.co";
const DAY = 24 * 60 * 60 * 1000;
/** Requests one run of the backfill may spend, across every game. */
const BUDGET = 120;
/** Between two requests. */
const SPACING = 1000;
const PER_PAGE = 100;
/**
 * Each look at what is new reads back a little past where the last one began, for the matches
 * that ended in the meantime but were listed late.
 */
const OVERLAP = DAY;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** A league as kept beside the results (`leagues`). */
export const leagueRow = v.object({
  key: v.string(),
  game: disciplineId,
  name: v.string(),
  image: v.optional(v.string()),
});

/** Leagues as the results name them, each written only where it is new or changed. */
export async function putLeagueRows(ctx: MutationCtx, leagues: Infer<typeof leagueRow>[]) {
  for (const doc of leagues) {
    const row = await ctx.db
      .query("leagues")
      .withIndex("by_key", (q) => q.eq("key", doc.key))
      .first();
    if (!row) await ctx.db.insert("leagues", doc);
    else {
      const { _id, _creationTime, ...was } = row;
      if (!same(was, doc)) await ctx.db.replace("leagues", _id, doc);
    }
  }
}

/** A team's rating as it is kept and read. */
export const rated = v.object({
  team: v.string(),
  game: disciplineId,
  name: v.string(),
  rating: v.number(),
  deviation: v.number(),
  volatility: v.number(),
  series: v.number(),
  lastPlayed: v.number(),
  rank: v.optional(v.number()),
  league: v.optional(v.string()),
  smoother: v.optional(v.number()),
  elo: v.optional(v.number()),
  listed: v.optional(v.number()),
  idle: v.optional(v.boolean()),
  left: v.optional(v.object({ team: v.string(), name: v.string() })),
  rebuilt: v.optional(v.boolean()),
  into: v.optional(v.object({ team: v.string(), name: v.string() })),
});

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Where a game's reading stands. A pass reads pages from the newest until it reaches `mark`,
 * the oldest end it still wants; `top` is the newest end it has seen, where the next pass will
 * stop. The first pass's mark is two years back, so it is the backfill; every pass after it
 * reads only what is new.
 */
export interface Progress {
  page: number;
  mark: number;
  top: number;
}

export function progressOf(hash: string | undefined, now: number): Progress {
  const floor = now - REACH;
  try {
    const p = JSON.parse(hash ?? "") as Partial<Progress>;
    if (typeof p.page === "number" && typeof p.mark === "number" && typeof p.top === "number")
      return { page: p.page, mark: Math.max(p.mark, floor), top: p.top };
  } catch {
    // Nothing kept yet, or something that is not ours: begin a first pass.
  }
  return { page: 1, mark: floor, top: 0 };
}

/**
 * Where a game's reading stands after one more page: the next page of the same pass, or, when
 * the page was the last there is or reached back past the mark, the first page of a new pass
 * that stops where this one began. `ends` are when the page's matches began, newest first;
 * null for a page that PandaScore would not give, which ends the pass too.
 */
export function nextProgress(
  progress: Progress,
  ends: number[] | null,
  /** How many matches the page had, dated or not; a short page is the last. */
  count = ends?.length ?? 0,
): { progress: Progress; over: boolean } {
  const top = Math.max(progress.top, ...(ends ?? []));
  const oldest = ends?.length ? Math.min(...ends) : undefined;
  const over = !ends || count < PER_PAGE || (oldest !== undefined && oldest < progress.mark);
  if (!over) return { progress: { ...progress, page: progress.page + 1, top }, over };
  return {
    progress: { page: 1, mark: top ? top - OVERLAP : progress.mark, top: 0 },
    over,
  };
}

/** One page of results, and where the reading stands after it; both in one transaction. */
export const putResults = internalMutation({
  args: {
    results: v.array(result),
    digest: v.object({ key: v.string(), hash: v.string() }),
    leagues: v.optional(v.array(leagueRow)),
  },
  returns: v.null(),
  handler: async (ctx, { results, digest, leagues }) => {
    const now = Date.now();
    for (const fresh of results)
      // The chance kept for the match as it began is scored now (`forecasts.ts`). A result read
      // again, as the overlap between looks does, is written only if it changed.
      if ((await writeResult(ctx, fresh, now)) === "new") await settleResult(ctx, fresh);
    if (leagues?.length) await putLeagueRows(ctx, leagues);
    const row = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.eq("key", digest.key))
      .first();
    if (!row) await ctx.db.insert("digests", digest);
    else if (row.hash !== digest.hash)
      await ctx.db.patch("digests", row._id, { hash: digest.hash });
    return null;
  },
});

/**
 * Once an hour: read finished matches for every rated game, as far as the run's allowance goes.
 * Each game gets an even share of what is left; what one does not need passes to the next.
 * A refusal for too many requests ends the run; it carries on from there next hour.
 */
export const backfill = internalAction({
  args: { budget: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const token = process.env.PANDASCORE_TOKEN;
    if (!token || !(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const kept: Record<string, string> = await readDigests(ctx, "results");
    let left = Math.min(args.budget ?? BUDGET, BUDGET);
    for (const [i, game] of PANDA_GAMES.entries()) {
      const key = `results:${game.slug}`;
      let progress = progressOf(kept[key], Date.now());
      const share = Math.floor(left / (PANDA_GAMES.length - i));
      for (let spent = 0; spent < share; spent++) {
        await pause(SPACING);
        left--;
        const response = await fetch(
          // Finished only: "past" also lists matches called off. In order of when they began, the
          // one time nearly every finished match has; the few without come first, and are not
          // taken for how far back a page reaches.
          `${BASE}/${game.slug}/matches/past?filter[status]=finished&sort=-begin_at&per_page=${PER_PAGE}&page=${progress.page}`,
          { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } },
        ).catch(() => null);
        // The hour's allowance is used up: stop, and carry on next time.
        if (response?.status === 429) return null;
        // No answer at all: try this game again next time.
        if (!response) break;
        // An answer that is not a page (the plan does not reach this far back, say) ends the
        // pass, so that a game cannot get stuck asking for the same page every hour.
        const list = response.ok
          ? ((await response.json().catch(() => null)) as PandaPast[] | null)
          : null;
        const results = (list ?? []).flatMap((m) => mapResult(m, game.discipline) ?? []);
        // The leagues the page names, once each: kept beside the results for their names.
        const leagues = [
          ...new Map(
            (list ?? []).flatMap((m) => {
              const l = leagueOf(m);
              return l ? [[l.key, { ...l, game: game.discipline }] as const] : [];
            }),
          ).values(),
        ];
        const ends = list
          ? list.flatMap((m) => {
              const at = Date.parse(m.begin_at ?? "");
              return Number.isFinite(at) ? [at] : [];
            })
          : null;
        const next = nextProgress(progress, ends, list?.length);
        // Only what is within reach is kept: the page that crosses the mark has some older, which
        // a first pass does not want and a later one has already.
        const wanted = results.filter((r) => r.at >= progress.mark);
        await ctx.runMutation(internal.ratings.putResults, {
          results: wanted,
          digest: { key, hash: JSON.stringify(next.progress) },
          leagues,
        });
        progress = next.progress;
        if (next.over) break;
      }
    }
    return null;
  },
});

/** A result as the ratings' copy keeps it (`ratingsNode.rate`): only what the fit needs. */
const kept = v.object({
  key: v.string(),
  at: v.number(),
  teams: v.array(v.string()),
  names: v.array(v.string()),
  winner: v.optional(v.number()),
  score: v.array(v.number()),
  tier: v.optional(v.string()),
  league: v.optional(v.string()),
  /** RATINGS-V2.md §4.8: the region its event names (`regionOf`), where exactly one. */
  region: v.optional(v.string()),
  source: v.optional(v.literal("start.gg")),
});
const keptPage = v.object({
  results: v.array(kept),
  isDone: v.boolean(),
  continueCursor: v.string(),
});

function keptOf(r: Doc<"results">): Infer<typeof kept> {
  return {
    key: r.key,
    at: r.at,
    teams: r.teams,
    names: r.names,
    winner: r.winner,
    score: r.score,
    tier: r.tier,
    league: r.league,
    region: regionOf(r.label),
    source: r.source,
  };
}

/**
 * One page of all of a game's results, PandaScore's and start.gg's: what the ratings' copy is
 * built from afresh (`ratingsNode.rate`, once a month or when it is missing). Since Kiming Rating
 * v2 the copy holds every year: the strengths read the last two, the player Elo all of them
 * (RATINGS-V2.md §11.1). In the order they were last written, so one that changes while the pages
 * are read comes once more, as it is then; `mergeCopy` puts them in the order they were played.
 */
export const window = internalQuery({
  args: { game: disciplineId, paginationOpts: paginationOptsValidator },
  returns: keptPage,
  handler: async (ctx, { game, paginationOpts }) => {
    const found = await ctx.db
      .query("results")
      .withIndex("by_game_and_seen", (q) => q.eq("game", game))
      .paginate(paginationOpts);
    return {
      results: found.page.map(keptOf),
      isDone: found.isDone,
      continueCursor: found.continueCursor,
    };
  },
});

/**
 * One page of a game's results written or changed after `since` (`results.seen`): all the
 * daily ratings read of the table once their copy exists, whatever the table's size.
 */
export const changed = internalQuery({
  args: { game: disciplineId, since: v.number(), paginationOpts: paginationOptsValidator },
  returns: keptPage,
  handler: async (ctx, { game, since, paginationOpts }) => {
    const found = await ctx.db
      .query("results")
      .withIndex("by_game_and_seen", (q) => q.eq("game", game).gt("seen", since))
      .paginate(paginationOpts);
    return {
      results: found.page.map(keptOf),
      isDone: found.isDone,
      continueCursor: found.continueCursor,
    };
  },
});

/** Ratings as worked out; a team's row is written only where a rounded figure has changed. */
export const putRatings = internalMutation({
  args: { ratings: v.array(rated) },
  returns: v.number(),
  handler: async (ctx, { ratings }) => {
    let written = 0;
    for (const doc of ratings) {
      const row = await ctx.db
        .query("ratings")
        .withIndex("by_team", (q) => q.eq("team", doc.team))
        .first();
      if (!row) {
        await ctx.db.insert("ratings", doc);
        written++;
        continue;
      }
      const { _id, _creationTime, ...was } = row;
      if (same(fields(was), fields(doc))) continue;
      // Replaced whole, so that a place the team no longer holds goes with it.
      await ctx.db.replace("ratings", _id, doc);
      written++;
    }
    return written;
  },
});

/** A rating's fields in one order, so that two can be compared as text. */
function fields(r: Infer<typeof rated>) {
  return [
    r.team,
    r.game,
    r.name,
    r.rating,
    r.deviation,
    r.volatility,
    r.series,
    r.lastPlayed,
    r.rank ?? null,
    r.league ?? null,
    r.smoother ?? null,
    r.elo ?? null,
    r.listed ?? null,
    r.idle ?? null,
    r.left ? [r.left.team, r.left.name] : null,
    r.rebuilt ?? null,
    r.into ? [r.into.team, r.into.name] : null,
  ];
}

// ---------------------------------------------------------------------------------------------
// Line-ups, groups, history and seasons (worked out in `ratingsNode.ts`)

const metaRow = v.object({
  key: v.string(),
  at: v.number(),
  week: v.optional(v.number()),
  file: v.optional(v.id("_storage")),
  mark: v.optional(v.number()),
  model: v.optional(v.string()),
});

/** Where the ratings' jobs stand: a few rows. */
export const meta = internalQuery({
  args: {},
  returns: v.array(metaRow),
  handler: async (ctx) => {
    const rows = await ctx.db.query("ratingMeta").take(50);
    return rows.map(({ _id, _creationTime, ...row }) => row);
  },
});

/** One row of where the jobs stand; a line-ups file it replaces is deleted with it. */
export const putMeta = internalMutation({
  args: metaRow.fields,
  returns: v.null(),
  handler: async (ctx, doc) => {
    const row = await ctx.db
      .query("ratingMeta")
      .withIndex("by_key", (q) => q.eq("key", doc.key))
      .first();
    if (!row) {
      await ctx.db.insert("ratingMeta", doc);
      return null;
    }
    if (row.file && doc.file !== undefined && row.file !== doc.file)
      await ctx.storage.delete(row.file);
    await ctx.db.patch("ratingMeta", row._id, doc);
    return null;
  },
});

/** A job's state taken out, with its file: the copies of two years kept before Rating v2. */
export const dropMeta = internalMutation({
  args: { key: v.string() },
  returns: v.null(),
  handler: async (ctx, { key }) => {
    const row = await ctx.db
      .query("ratingMeta")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first();
    if (!row) return null;
    if (row.file) await ctx.storage.delete(row.file);
    await ctx.db.delete("ratingMeta", row._id);
    return null;
  },
});

const span = v.object({ from: v.string(), to: v.string(), who: v.array(v.string()) });

/**
 * PandaScore's event line-ups of the rated games changed since `since`, a page at a time: the
 * recompute keeps its own copy of them (`Spans`) and reads only what changed.
 */
export const changedLineups = internalQuery({
  args: { since: v.number(), paginationOpts: paginationOptsValidator },
  returns: v.object({
    rows: v.array(
      v.object({
        key: v.string(),
        team: v.string(),
        game: disciplineId,
        at: v.number(),
        played: v.array(span),
      }),
    ),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, { since, paginationOpts }) => {
    const found = await ctx.db
      .query("lineups")
      .withIndex("by_at", (q) => q.gt("at", since))
      .paginate(paginationOpts);
    const rated = new Set<string>(PANDA_GAMES.map((g) => g.discipline));
    return {
      // Valve's files name players by handle, not by id, and Leaguepedia's by page: only the
      // events' line-ups are of the ids the results use (RATINGS.md §3.1).
      rows: found.page.flatMap((r) =>
        r.src === "events" && rated.has(r.game)
          ? [
              {
                key: r.key,
                team: r.team,
                game: r.game,
                at: r.at,
                played: (r.played ?? []).map(({ from, to, who }) => ({ from, to, who })),
              },
            ]
          : [],
      ),
      isDone: found.isDone,
      continueCursor: found.continueCursor,
    };
  },
});

const groupRow = v.object({
  key: v.string(),
  kind: v.union(v.literal("tier"), v.literal("league")),
  rating: v.number(),
  deviation: v.number(),
  teams: v.number(),
  best: v.array(v.string()),
  // A league's (RATINGS.md §11.6): its name and picture, place among the shown, usual tier,
  // maps against other leagues and the chance it stands above the next one down.
  name: v.optional(v.string()),
  image: v.optional(v.string()),
  rank: v.optional(v.number()),
  tier: v.optional(v.string()),
  cross: v.optional(v.number()),
  above: v.optional(v.number()),
});

/** A game's groups as worked out, each written only where it changed. */
export const putGroups = internalMutation({
  args: { game: disciplineId, groups: v.array(groupRow), prune: v.optional(v.boolean()) },
  returns: v.null(),
  handler: async (ctx, { game, groups, prune }) => {
    // A league no longer shown goes: the Leagues ranking shows only those under its gate.
    if (prune) {
      const keys = new Set(groups.map((g) => g.key));
      const rows = await ctx.db
        .query("ratingGroups")
        .withIndex("by_game_and_key", (q) => q.eq("game", game))
        .take(500);
      for (const row of rows)
        if (row.kind === "league" && !keys.has(row.key))
          await ctx.db.delete("ratingGroups", row._id);
    }
    for (const g of groups) {
      const doc = { game, ...g };
      const row = await ctx.db
        .query("ratingGroups")
        .withIndex("by_game_and_key", (q) => q.eq("game", game).eq("key", g.key))
        .first();
      if (!row) await ctx.db.insert("ratingGroups", doc);
      else {
        const { _id, _creationTime, ...was } = row;
        if (!same(was, doc)) await ctx.db.replace("ratingGroups", _id, doc);
      }
    }
    return null;
  },
});

const point = v.object({
  key: v.string(),
  at: v.number(),
  rating: v.number(),
  deviation: v.number(),
  smoother: v.optional(v.number()),
  elo: v.optional(v.number()),
});

/** How long a point is kept: the store's half year, and a week to spare. */
const KEPT = (HISTORY_WEEKS + 1) * 7 * DAY;

/** Rows of a key read at most where its history is still a row a point. */
const ROWS = 400;

type Line = { model?: string; points: number[][] };

const packed = (p: Omit<Infer<typeof point>, "key">): ThenRow => [
  Math.round(p.at / DAY),
  p.rating,
  p.deviation,
  p.smoother ?? 0,
  p.elo ?? 0,
];

/** A key's history as it was kept before, a row a point, as one line; null where it has none. */
async function rowsAsLine(ctx: QueryCtx, key: string): Promise<Line | null> {
  const rows = await ctx.db
    .query("ratingHistory")
    .withIndex("by_key_and_at", (q) => q.eq("key", key))
    .order("desc")
    .take(ROWS);
  if (!rows.length) return null;
  const model = rows[0]!.model;
  return { ...(model && { model }), points: rows.reverse().map(packed) };
}

const lineOf = (ctx: QueryCtx, key: string) =>
  ctx.db
    .query("ratingLines")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first();

/**
 * Points, oldest first, of one model (`historyModelOf`). A point is added only after the key's
 * last one, and only where it would not say the same: a gap in the history means the figure did
 * not move. Points of the key older than the half year kept go as a new one comes (the years
 * before are files on R2). Reads per key: its row; so a key's points are best sent together.
 */
export const putHistory = internalMutation({
  args: { game: disciplineId, points: v.array(point), model: v.optional(v.string()) },
  returns: v.number(),
  handler: async (ctx, { game, points, model }) => {
    let written = 0;
    const byKey = new Map<string, ThenRow[]>();
    for (const p of points) byKey.set(p.key, [...(byKey.get(p.key) ?? []), packed(p)]);
    for (const [key, added] of byKey) {
      const row = await lineOf(ctx, key);
      const kept = row ?? (await rowsAsLine(ctx, key));
      // Points of another model say something else: a line never mixes two.
      const line = kept && kept.model === model ? [...kept.points] : [];
      const had = line.length;
      for (const p of added) {
        const last = line.at(-1);
        if (last && (last[0]! >= p[0] || (last[1] === p[1] && last[2] === p[2]))) continue;
        line.push(p);
      }
      if (line.length === had) continue;
      written += line.length - had;
      const since = line.at(-1)![0]! - KEPT / DAY;
      const doc = {
        key,
        game,
        ...(model && { model }),
        points: line.filter((p) => p[0]! >= since),
      };
      if (row) await ctx.db.replace("ratingLines", row._id, doc);
      else await ctx.db.insert("ratingLines", doc);
    }
    return written;
  },
});

/**
 * A model's change (RATINGS-V2.md §9.3): the kept history of the teams and groups named goes,
 * so that the walk of the new model writes it afresh, and with `season` their row of that
 * season, which the walk counts again from its first week (`putSeasons` would add the new count
 * to the old). A page of keys at a time; returns whether a key had more rows than one call takes.
 */
export const dropHistory = internalMutation({
  args: { keys: v.array(v.string()), season: v.optional(v.string()) },
  returns: v.boolean(),
  handler: async (ctx, { keys, season }) => {
    let more = false;
    for (const key of keys) {
      if (season) {
        const row = await ctx.db
          .query("ratingSeasons")
          .withIndex("by_team_and_season", (q) => q.eq("team", key).eq("season", season))
          .first();
        if (row) await ctx.db.delete("ratingSeasons", row._id);
      }
      const line = await lineOf(ctx, key);
      if (line) await ctx.db.delete("ratingLines", line._id);
      const rows = await ctx.db
        .query("ratingHistory")
        .withIndex("by_key_and_at", (q) => q.eq("key", key))
        .take(ROWS);
      for (const row of rows) await ctx.db.delete("ratingHistory", row._id);
      if (rows.length === ROWS) more = true;
    }
    return more;
  },
});

/** Keys one step of `packHistory` takes: about two thousand rows. */
const PACKED = 40;

/**
 * Once, by hand: every key's history written as one row (`ratingLines`), and with `clear`, in a
 * second run, the rows it was made of taken out, for those keys whose line says the same as they
 * do. It carries on by itself from the last key it did, and can be started again from any.
 */
export const packHistory = internalMutation({
  args: { after: v.optional(v.string()), clear: v.optional(v.boolean()) },
  returns: v.object({ keys: v.number(), last: v.string(), differ: v.array(v.string()) }),
  handler: async (ctx, { after = "", clear }) => {
    let last = after;
    let keys = 0;
    const differ: string[] = [];
    while (keys < PACKED) {
      const next = await ctx.db
        .query("ratingHistory")
        .withIndex("by_key_and_at", (q) => q.gt("key", last))
        .first();
      if (!next) break;
      keys++;
      last = next.key;
      const line = await lineOf(ctx, last);
      const was = (await rowsAsLine(ctx, last))!;
      if (!line) {
        if (clear) differ.push(last);
        else await ctx.db.insert("ratingLines", { key: last, game: next.game, ...was });
        continue;
      }
      // A line written to since it was made holds the same points and later ones.
      const held = new Set(line.points.map(String));
      const since = line.points[0]![0]!;
      if (!was.points.every((p) => p[0]! < since || held.has(String(p)))) differ.push(last);
      else if (clear) {
        const rows = await ctx.db
          .query("ratingHistory")
          .withIndex("by_key_and_at", (q) => q.eq("key", last))
          .take(ROWS);
        for (const row of rows) await ctx.db.delete("ratingHistory", row._id);
      }
    }
    if (differ.length) console.error(`ratings: ${differ.join(", ")} differ from their rows`);
    if (keys === PACKED)
      await ctx.scheduler.runAfter(0, internal.ratings.packHistory, { after: last, clear });
    else console.log(`ratings: the last key was ${last}`);
    return { keys, last, differ };
  },
});

/** One page of a game's rated teams' ids: the keys of its kept history. */
export const teamsPage = internalQuery({
  args: { game: disciplineId, paginationOpts: paginationOptsValidator },
  returns: v.object({
    teams: v.array(v.string()),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, { game, paginationOpts }) => {
    const found = await ctx.db
      .query("ratings")
      .withIndex("by_game_and_rank", (q) => q.eq("game", game))
      .paginate(paginationOpts);
    return {
      teams: found.page.map((r) => r.team),
      isDone: found.isDone,
      continueCursor: found.continueCursor,
    };
  },
});

const recentSeries = v.object({
  at: v.number(),
  opponent: v.string(),
  won: v.number(),
  p: v.number(),
});

/** How many of a team's series are kept against what its rating said (§7.2). */
export const RECENT_SERIES = 10;

/**
 * The series of the weeks walked laid over each team's last ten, by time and opponent (a week
 * walked twice adds nothing twice). Written only where the list changed.
 */
export const putRecent = internalMutation({
  args: {
    game: disciplineId,
    recent: v.array(v.object({ team: v.string(), series: v.array(recentSeries) })),
  },
  returns: v.null(),
  handler: async (ctx, { game, recent }) => {
    for (const { team, series } of recent) {
      const row = await ctx.db
        .query("ratingRecent")
        .withIndex("by_team", (q) => q.eq("team", team))
        .first();
      const byKey = new Map((row?.series ?? []).map((x) => [`${x.at}|${x.opponent}`, x]));
      for (const x of series) byKey.set(`${x.at}|${x.opponent}`, x);
      const next = [...byKey.values()].sort((a, b) => a.at - b.at).slice(-RECENT_SERIES);
      if (!row) await ctx.db.insert("ratingRecent", { team, game, series: next });
      else if (!same(row.series, next))
        await ctx.db.patch("ratingRecent", row._id, { series: next });
    }
    return null;
  },
});

const seasonDelta = v.object({
  team: v.string(),
  season: v.string(),
  through: v.number(),
  played: v.number(),
  won: v.number(),
  expected: v.number(),
  variance: v.number(),
  schedule: v.number(),
  peak: v.optional(v.object({ at: v.number(), rating: v.number() })),
  start: v.optional(v.object({ at: v.number(), rating: v.number() })),
});

/**
 * Weeks of a team's season added to what is kept. A run that has already been counted (one cut
 * short and run again) is not counted twice: what is kept says up to which Monday it counts.
 */
export const putSeasons = internalMutation({
  args: { game: disciplineId, seasons: v.array(seasonDelta) },
  returns: v.null(),
  handler: async (ctx, { game, seasons }) => {
    for (const d of seasons) {
      const row = await ctx.db
        .query("ratingSeasons")
        .withIndex("by_team_and_season", (q) => q.eq("team", d.team).eq("season", d.season))
        .first();
      if (!row) {
        await ctx.db.insert("ratingSeasons", { game, ...d });
        continue;
      }
      if (row.through >= d.through) continue;
      await ctx.db.patch("ratingSeasons", row._id, {
        through: d.through,
        played: row.played + d.played,
        won: row.won + d.won,
        expected: row.expected + d.expected,
        variance: row.variance + d.variance,
        schedule: row.schedule + d.schedule,
        peak: !row.peak || (d.peak && d.peak.rating > row.peak.rating) ? d.peak : row.peak,
        start: row.start ?? d.start,
      });
    }
    return null;
  },
});

// ---------------------------------------------------------------------------------------------
// Leagues of the results kept before they came with them (RATINGS.md §11.6)

/**
 * One page of a game's events: each one's league (from its picture's address), its own key,
 * and its stages' match ids. Read only by `fillLeagues`.
 */
export const eventsPage = internalQuery({
  args: { game: disciplineId, paginationOpts: paginationOptsValidator },
  returns: v.object({
    events: v.array(
      v.object({
        event: v.string(),
        league: v.optional(leagueRow),
        stages: v.array(v.object({ stage: v.string(), matches: v.array(v.string()) })),
      }),
    ),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, { game, paginationOpts }) => {
    const found = await ctx.db
      .query("tournaments")
      .withIndex("by_doc_discipline_and_end", (q) => q.eq("doc.discipline", game))
      .paginate(paginationOpts);
    return {
      events: found.page
        .filter((t) => t.key.startsWith("ps-serie-"))
        .map(({ key, doc }) => {
          const league = leagueOfEvent(doc);
          return {
            event: key,
            ...(league && { league: { ...league, game } }),
            stages: doc.stages.map((s) => ({
              stage: s.id,
              matches: s.rounds.flatMap((r) => r.matchIds),
            })),
          };
        }),
      isDone: found.isDone,
      continueCursor: found.continueCursor,
    };
  },
});

/** Results' league, event and stage, written only where a result has none yet. */
export const fillResults = internalMutation({
  args: {
    items: v.array(
      v.object({
        key: v.string(),
        league: v.optional(v.string()),
        event: v.string(),
        stage: v.string(),
      }),
    ),
    leagues: v.array(leagueRow),
  },
  returns: v.number(),
  handler: async (ctx, { items, leagues }) => {
    let written = 0;
    for (const item of items) {
      const row = await ctx.db
        .query("results")
        .withIndex("by_key", (q) => q.eq("key", item.key))
        .first();
      if (!row) continue;
      const patch = {
        ...(row.league === undefined && item.league !== undefined && { league: item.league }),
        ...(row.event === undefined && { event: item.event }),
        ...(row.stage === undefined && { stage: item.stage }),
      };
      if (!Object.keys(patch).length) continue;
      await patchResult(ctx, row, patch, Date.now());
      written++;
    }
    await putLeagueRows(ctx, leagues);
    return written;
  },
});

/**
 * Once, after the deployment that keeps leagues with the results (and safe to run again): the
 * league, event and stage of every result kept before, from the events the store has, by the
 * match ids their stages list (RATINGS.md §11.6, as the study joined them). Reads each rated
 * game's events once, about 4 MB in all; writes only where a result has none yet.
 */
export const fillLeagues = internalAction({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    let written = 0;
    for (const { discipline: game } of PANDA_GAMES) {
      const items: { key: string; league?: string; event: string; stage: string }[] = [];
      const leagues = new Map<string, Infer<typeof leagueRow>>();
      let cursor: string | null = null;
      do {
        const found: {
          events: {
            event: string;
            league?: Infer<typeof leagueRow>;
            stages: { stage: string; matches: string[] }[];
          }[];
          isDone: boolean;
          continueCursor: string;
        } = await ctx.runQuery(internal.ratings.eventsPage, {
          game,
          paginationOpts: { numItems: 100, cursor },
        });
        for (const e of found.events) {
          if (e.league) leagues.set(e.league.key, e.league);
          for (const s of e.stages)
            for (const key of s.matches)
              items.push({ key, league: e.league?.key, event: e.event, stage: s.stage });
        }
        cursor = found.isDone ? null : found.continueCursor;
      } while (cursor);
      const all = [...leagues.values()];
      for (let i = 0; i < items.length; i += FILL)
        written += await ctx.runMutation(internal.ratings.fillResults, {
          items: items.slice(i, i + FILL),
          leagues: i === 0 ? all : [],
        });
    }
    return written;
  },
});

/** Results filled in at once. */
const FILL = 250;

/** A game's leagues by key, for their names and pictures (`ratingsNode.recompute`). */
export const leaguesOf = internalQuery({
  args: { game: disciplineId },
  returns: v.array(leagueRow),
  handler: async (ctx, { game }) => {
    const rows = await ctx.db
      .query("leagues")
      .withIndex("by_game", (q) => q.eq("game", game))
      .take(2000);
    return rows.map(({ _id, _creationTime, ...doc }) => doc);
  },
});

/** How many teams a page may ask about at once. */
const NAMED = 60;

/** The ratings of the teams a page names, of those that have one. */
export const of = query({
  args: { ids: v.array(v.string()) },
  returns: v.array(rated),
  handler: async (ctx, { ids }) => {
    const out: Infer<typeof rated>[] = [];
    for (const team of [...new Set(ids)].slice(0, NAMED)) {
      const row = await ctx.db
        .query("ratings")
        .withIndex("by_team", (q) => q.eq("team", team))
        .first();
      if (!row) continue;
      const { _id, _creationTime, ...doc } = row;
      out.push(doc);
    }
    return out;
  },
});

/**
 * Rows a table returns at most: every listed team of the largest table (CS2's, about 300) with
 * room to spare. A row is about 300 bytes; the pages ask for the logos and trends of only the
 * rows they show (`useSystems`).
 */
const TABLE = 600;

/**
 * A game's table as listed (RATINGS-V2.md §11.3), in rating order: the placed teams with their
 * number and, among them, the greyed ones without (`idle`), `TABLE` rows at most, or its
 * first `limit` (the Rankings tab's cards, which show a few). Until the rows have been written
 * with the table's rules (`listed`), the placed teams alone, as before.
 */
export const top = query({
  args: { game: disciplineId, limit: v.optional(v.number()) },
  returns: v.array(rated),
  handler: async (ctx, { game, limit }) => {
    const n = Math.max(1, Math.min(TABLE, Math.floor(limit ?? TABLE)));
    let rows = await ctx.db
      .query("ratings")
      .withIndex("by_game_and_listed", (q) => q.eq("game", game).gte("listed", 1))
      .take(n);
    if (!rows.length)
      rows = await ctx.db
        .query("ratings")
        .withIndex("by_game_and_rank", (q) => q.eq("game", game).gte("rank", 1))
        .take(n);
    return rows.map(({ _id, _creationTime, ...doc }) => doc);
  },
});

/** The placed teams of one group of a game (`tier:a`), best first, `TABLE` at most. */
export const group = query({
  args: { game: disciplineId, league: v.string() },
  returns: v.array(rated),
  handler: async (ctx, { game, league }) => {
    const rows = await ctx.db
      .query("ratings")
      .withIndex("by_game_and_league_and_rank", (q) =>
        q.eq("game", game).eq("league", league).gte("rank", 1),
      )
      .take(TABLE);
    return rows.map(({ _id, _creationTime, ...doc }) => doc);
  },
});

/** Where each group of a game stands: its tiers (and, later, its leagues). */
export const groups = query({
  args: { game: disciplineId },
  returns: v.array(groupRow),
  handler: async (ctx, { game }) => {
    const rows = await ctx.db
      .query("ratingGroups")
      .withIndex("by_game_and_key", (q) => q.eq("game", game))
      .take(100);
    return rows.map(({ _id, _creationTime, game: _game, ...doc }) => doc);
  },
});

/**
 * The kept points of each key named (a team's id, or a group's history key), oldest first: the
 * half year up to the key's latest point (RATINGS-V2.md §9.3; the years before are on R2). Sixty
 * keys at most.
 */
export const history = query({
  args: { keys: v.array(v.string()) },
  returns: v.array(
    v.object({
      key: v.string(),
      points: v.array(
        v.object({
          at: v.number(),
          rating: v.number(),
          deviation: v.number(),
          smoother: v.optional(v.number()),
          elo: v.optional(v.number()),
        }),
      ),
      model: v.optional(v.string()),
    }),
  ),
  handler: async (ctx, { keys }) => {
    const out = [];
    for (const key of [...new Set(keys)].slice(0, NAMED)) {
      const line = (await lineOf(ctx, key)) ?? (await rowsAsLine(ctx, key));
      if (!line?.points.length) continue;
      const since = line.points.at(-1)![0]! - HISTORY_WEEKS * 7;
      out.push({
        key,
        points: (line.points as ThenRow[])
          .filter(([day]) => day > since)
          .map(([day, rating, deviation, smoother, elo]) => ({
            at: day * DAY,
            rating,
            deviation,
            ...(smoother && { smoother }),
            ...(elo && { elo }),
          })),
        ...(line.model && { model: line.model }),
      });
    }
    return out;
  },
});

/** A team's last ten series against what its rating said before each; null where none is kept. */
export const recent = query({
  args: { team: v.string() },
  returns: v.union(v.null(), v.array(recentSeries)),
  handler: async (ctx, { team }) => {
    const row = await ctx.db
      .query("ratingRecent")
      .withIndex("by_team", (q) => q.eq("team", team))
      .first();
    return row?.series ?? null;
  },
});

/** A team's latest season measured against its strength, or null where none is kept. */
export const season = query({
  args: { team: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      season: v.string(),
      through: v.number(),
      played: v.number(),
      won: v.number(),
      expected: v.number(),
      noise: v.number(),
      schedule: v.number(),
      peak: v.optional(v.object({ at: v.number(), rating: v.number() })),
    }),
  ),
  handler: async (ctx, { team }) => {
    const row = await ctx.db
      .query("ratingSeasons")
      .withIndex("by_team_and_season", (q) => q.eq("team", team))
      .order("desc")
      .first();
    if (!row || !row.played) return null;
    return {
      season: row.season,
      through: row.through,
      played: row.played,
      won: row.won,
      expected: row.expected,
      noise: Math.sqrt(row.variance),
      schedule: row.schedule / row.played,
      peak: row.peak,
    };
  },
});
