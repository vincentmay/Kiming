"use node";

import { gunzipSync, gzipSync } from "node:zlib";
import type { DisciplineId as Game } from "@bearing/domain";
import { PANDA_GAMES } from "@bearing/domain/pandascore";
import {
  TIERS,
  RECENT,
  type TeamRename,
  joinSuccessors,
  mondayOf,
  playerEloOf,
  REACH,
  ratedOf,
  rosterMarksOf,
  strengthOptionsFor,
  strengthsOf,
  successorRows,
  successorsOf,
  historyModelOf,
} from "@bearing/domain/predict";
import type { Rated } from "@bearing/domain/rating";
import { v } from "convex/values";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { type ActionCtx, internalAction } from "./_generated/server";
import { disciplineId } from "./lib/validators";
import {
  HISTORY_WEEKS,
  type KeptResult,
  type Spans,
  lineupsBy,
  mergeCopy,
  recentOnly,
  seriesOf,
  shownLeagues,
  spansOf,
  startggOnly,
  walkWeeks,
} from "./lib/ratings/walk";
import { DAY, HOUR, WEEK } from "@bearing/domain/days";
import { same } from "./lib/compare";

/**
 * The heavy part of Kiming's ratings (`ratings.ts` keeps the queries and mutations): the daily
 * fit, run in Node, whose actions have far more memory than the default runtime's 64 MB. The fit
 * holds two years of a game's results with their line-ups at once (RATINGS.md §7: about 140 MB
 * at the most in the study), which the default runtime could not be sure to hold.
 */

/** Results read at once, and ratings, seasons or groups written at once. */
const READ = 2000;
const WRITE = 200;
/** Line-ups read at once, and history points written at once. */
const LINEUPS_READ = 1000;
const POINTS = 400;
/** Each look for changed line-ups reaches back a little, for a write that was still under way. */
const LINEUPS_OVERLAP = HOUR;
/** The same for changed results. */
const RESULTS_OVERLAP = HOUR;
/** The ratings' copy of a game's results is built afresh from the table this often. */
const REBUILD = 30 * DAY;
/** The games are rated half a minute apart (`rate`). */
const GAP = 30_000;
/**
 * How long a run walks through the weeks before it leaves the rest to the next: well within the
 * time an action has, with the fit and the writes before and after it.
 */
const BUDGET = 3.5 * 60_000;

interface Meta {
  key: string;
  at: number;
  week?: number;
  file?: Id<"_storage">;
  mark?: number;
  model?: string;
}

interface Played {
  from: string;
  to: string;
  who: string[];
}

/** A group as `ratings.putGroups` takes it: a tier, or a league (RATINGS.md §11.6). */
interface Group {
  key: string;
  kind: "tier" | "league";
  rating: number;
  deviation: number;
  teams: number;
  best: string[];
  name?: string;
  image?: string;
  rank?: number;
  tier?: string;
  cross?: number;
  above?: number;
}

/** A game's series, as the fit and the walk read them. */
type Series = ReturnType<typeof seriesOf>["list"];

/** A result as the ratings' copy keeps it. */
type Copied = KeptResult & { key: string };

/** The ratings' copy of a game's results, gzipped JSON in file storage. */
async function readCopy(ctx: ActionCtx, file: Id<"_storage">): Promise<Copied[] | null> {
  const blob = await ctx.storage.get(file);
  if (!blob) return null;
  try {
    return JSON.parse(
      gunzipSync(Buffer.from(await blob.arrayBuffer())).toString("utf8"),
    ) as Copied[];
  } catch {
    return null;
  }
}

/** Every page of one of the ratings' reads of `results` (`ratings.window`, `ratings.changed`). */
async function readAll(
  read: (
    cursor: string | null,
  ) => Promise<{ results: Copied[]; isDone: boolean; continueCursor: string }>,
): Promise<Copied[]> {
  const out: Copied[] = [];
  let cursor: string | null = null;
  do {
    const found = await read(cursor);
    out.push(...found.results);
    cursor = found.isDone ? null : found.continueCursor;
  } while (cursor);
  return out;
}

/**
 * Every result of a game, as the ratings read them: the strengths the last two years
 * (`REACH`), the player Elo all of them (RATINGS-V2.md §11.1). Kept as a copy in file storage
 * between runs (`history:<game>` in `ratingMeta`; the copy of two years before v2 was
 * `results:<game>`): a run reads only the results written or changed since the last
 * (`ratings.changed`), lays them over the copy and writes it back. Once a month, or where the
 * copy is missing, it is built afresh from the whole table (`ratings.window`). So a day costs a
 * few hundred rows of database reads, and a month one read of the game's results.
 * A run that only goes on with the walk takes the copy as it is.
 */
async function resultsOf(
  ctx: ActionCtx,
  game: string,
  metas: Meta[],
  now: number,
  walking: boolean,
): Promise<Copied[]> {
  const key = `history:${game}`;
  const kept = metas.find((m) => m.key === key);
  const from = 0;
  let copy = kept?.file ? await readCopy(ctx, kept.file) : null;
  if (walking && copy) return copy;
  const fresh = !copy || !kept || now - kept.at > REBUILD;
  let rows: Copied[];
  let built = kept?.at ?? now;
  if (fresh) {
    const all = await readAll((cursor) =>
      ctx.runQuery(internal.ratings.window, {
        game: game as Game,
        paginationOpts: { numItems: READ, cursor },
      }),
    );
    rows = mergeCopy([], all, from);
    built = now;
  } else {
    const delta = await readAll((cursor) =>
      ctx.runQuery(internal.ratings.changed, {
        game: game as Game,
        since: (kept.mark ?? 0) - RESULTS_OVERLAP,
        paginationOpts: { numItems: READ, cursor },
      }),
    );
    rows = mergeCopy(copy!, delta, from);
    // Nothing new, and nothing grown too old: the copy stands as it is.
    if (!delta.length && rows.length === copy!.length) return rows;
  }
  copy = null;
  const file = await ctx.storage.store(
    new Blob([gzipSync(JSON.stringify(rows))], { type: "application/gzip" }),
  );
  await ctx.runMutation(internal.ratings.putMeta, { key, at: built, file, mark: now });
  // The copy of two years kept before Rating v2 is no longer read.
  if (metas.some((m) => m.key === `results:${game}`))
    await ctx.runMutation(internal.ratings.dropMeta, { key: `results:${game}` });
  return rows;
}

/**
 * League's renames as `leaguepedia.renames` last kept them (RATINGS-V2.md §5.5); none for the
 * other games, or before the first are kept.
 */
async function renamesOf(ctx: ActionCtx, game: string, metas: Meta[]): Promise<TeamRename[]> {
  const file = game === "lol" ? metas.find((m) => m.key === "renames:lol")?.file : undefined;
  const blob = file ? await ctx.storage.get(file) : null;
  if (!blob) return [];
  try {
    return JSON.parse(await blob.text()) as TeamRename[];
  } catch {
    return [];
  }
}

/**
 * RATINGS-V2.md §9.3: a game's kept history taken out before the walk of a new model writes it
 * afresh, key by key (its rated teams, its tiers and its leagues). Runs once per change of the
 * model: it reads the game's ratings rows and its histories once.
 */
async function dropHistoryOf(
  ctx: ActionCtx,
  game: string,
  groups: string[],
  season: string,
): Promise<void> {
  await ctx.runMutation(internal.ratings.dropHistory, { keys: groups });
  let cursor: string | null = null;
  do {
    const found: { teams: string[]; isDone: boolean; continueCursor: string } = await ctx.runQuery(
      internal.ratings.teamsPage,
      {
        game: game as Game,
        paginationOpts: { numItems: 100, cursor },
      },
    );
    await ctx.runMutation(internal.ratings.dropHistory, { keys: found.teams, season });
    cursor = found.isDone ? null : found.continueCursor;
  } while (cursor);
}

/** Write a list in batches through a mutation. */
async function inBatches<T>(list: T[], size: number, write: (part: T[]) => Promise<unknown>) {
  for (let i = 0; i < list.length; i += size) await write(list.slice(i, i + size));
}

/**
 * Once a day: every rated game's strengths, worked out afresh from all its results and the
 * line-ups of who played them (RATINGS.md §10.1), with the groups' middles; and its history as
 * known then (RATINGS-V2.md §9.5), walked to the last Monday: a point for each team at the end
 * of each day it played, a Monday point for every team idle a week or more and for every group,
 * each series against the chance it was given (a team's last ten), and the week's series
 * counted into each team's season.
 *
 * What it reads: of `results` and of `lineups` only the rows changed since its last run (each
 * game's `rate` reads its own results, `resultsOf`). What it has read of both is kept in file
 * storage, a file a game for each, rewritten only when something in it changed. The first run
 * reads two years of results and every line-up once, and writes half a year of history.
 *
 * What it writes, a week's walk over all games: a history row for each team on each day it
 * played (a few hundred), one for each team and group seen lately on the Monday (a few thousand,
 * as before), the rows older than 27 weeks of each key written to taken out, and one
 * `ratingRecent` row read and rewritten for each team that played. A walk runs once a week,
 * after its Monday; the other days only fit. A new model version (`historyModelOf`) takes a game's
 * kept history out once and walks its half year again.
 */
export const recompute = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const now = Date.now();
    const metas: Meta[] = await ctx.runQuery(internal.ratings.meta, {});
    const metaOf = (key: string) => metas.find((m) => m.key === key);

    // The line-ups changed since the last run, by game.
    const since = (metaOf("lineups")?.mark ?? 0) - LINEUPS_OVERLAP;
    let mark = metaOf("lineups")?.mark ?? 0;
    const changed = new Map<string, Spans>();
    let cursor: string | null = null;
    do {
      const found: {
        rows: {
          key: string;
          team: string;
          game: string;
          at: number;
          played: Played[];
        }[];
        isDone: boolean;
        continueCursor: string;
      } = await ctx.runQuery(internal.ratings.changedLineups, {
        since,
        paginationOpts: { numItems: LINEUPS_READ, cursor },
      });
      for (const row of found.rows) {
        const spans = changed.get(row.game) ?? {};
        spans[row.key] = { team: row.team, spans: spansOf(row.played) };
        changed.set(row.game, spans);
        mark = Math.max(mark, row.at);
      }
      cursor = found.isDone ? null : found.continueCursor;
    } while (cursor);

    for (const [i, { discipline: game }] of PANDA_GAMES.entries()) {
      const kept = metaOf(game);
      const read = Object.entries(changed.get(game) ?? {});
      if (read.length) {
        // The game's line-ups: the copy kept, with what changed laid over it.
        let spans: Spans = {};
        if (kept?.file) {
          const blob = await ctx.storage.get(kept.file);
          if (blob) spans = JSON.parse(await blob.text()) as Spans;
        }
        // What was read again only for the overlap between looks, unchanged, changes nothing.
        const fresh = read.filter(([key, row]) => !same(spans[key], row));
        if (fresh.length) {
          const file = await ctx.storage.store(
            new Blob([JSON.stringify({ ...spans, ...Object.fromEntries(fresh) })], {
              type: "application/json",
            }),
          );
          await ctx.runMutation(internal.ratings.putMeta, {
            key: game,
            at: now,
            week: kept?.week,
            file,
            ...(kept?.model && { model: kept.model }),
          });
        }
      }
      // Each game is rated in a run of its own, so that no game waits on another's time.
      await ctx.scheduler.runAfter(i * GAP, internal.ratingsNode.rate, { game });
    }
    await ctx.runMutation(internal.ratings.putMeta, { key: "lineups", at: now, mark });
    return null;
  },
});

/** A game's strengths, worked out from its series and written, with its groups. */
async function writeStrengths(
  ctx: ActionCtx,
  game: Game,
  now: number,
  of: {
    /** The game's series as played, and with the teams that carry on under a new id joined. */
    played: Series;
    list: Series;
    names: ReturnType<typeof seriesOf>["names"];
    successors: ReturnType<typeof successorsOf>;
  },
): Promise<void> {
  const { played, list, names, successors } = of;
  // League middles for League alone (RATINGS.md §11.7); the last two years.
  const model = strengthsOf(
    list.filter((r) => r.at >= now - REACH),
    now,
    strengthOptionsFor(game),
  );
  // The player Elo over every year, blended in (RATINGS-V2.md §11.1).
  const elo = playerEloOf(list.filter((r) => r.at < now));
  // A side known only from start.gg counts in the fit, and is not written. The table's
  // rules place the rest (RATINGS-V2.md §11.3): active windows and the roster core.
  const rows: Rated[] = ratedOf(game, model, names, now, {
    placeable: (team) => !startggOnly(team),
    elo,
    marks: rosterMarksOf(game, list, now),
  });
  const all = [...rows, ...successorRows(rows, recentOnly(successors, played, now), names)].filter(
    (r) => !startggOnly(r.team),
  );
  await inBatches(all, WRITE, (ratings) =>
    ctx.runMutation(internal.ratings.putRatings, { ratings }),
  );
  const groups = await groupsOf(ctx, game, model, all, now);
  await ctx.runMutation(internal.ratings.putGroups, { game, groups, prune: true });
}

/** A game's groups: its tiers, and the leagues the Leagues ranking shows. */
async function groupsOf(
  ctx: ActionCtx,
  game: Game,
  model: ReturnType<typeof strengthsOf>,
  all: Rated[],
  now: number,
): Promise<Group[]> {
  // Each tier's middle, how many teams play mostly at it, and its best.
  const middles = model.middles();
  const groups: Group[] = TIERS.map((tier) => {
    const own = all.filter((r) => model.homeTier(r.team) === tier && now - r.lastPlayed <= RECENT);
    const placed = own.filter((r) => r.rank).sort((x, y) => x.rank! - y.rank!);
    return {
      key: `tier:${tier}`,
      kind: "tier" as const,
      rating: Math.round(middles[tier].rating),
      deviation: Math.round(middles[tier].deviation),
      teams: own.length,
      best: placed.slice(0, 3).map((r) => r.team),
    };
  });
  // The leagues the Leagues ranking shows (§11.6; League only), named as the results name
  // them. A league that no longer passes the gate is taken out.
  const shown = shownLeagues(model, now);
  if (shown.length) {
    const named: { key: string; name: string; image?: string }[] = await ctx.runQuery(
      internal.ratings.leaguesOf,
      { game },
    );
    for (const l of shown) {
      const kept = named.find((n) => n.key === l.key);
      groups.push({
        key: l.key,
        kind: "league",
        rating: Math.round(l.rating),
        deviation: Math.round(l.deviation),
        teams: l.teams.length,
        best: l.teams.slice(0, 20),
        name: kept?.name ?? l.key,
        ...(kept?.image && { image: kept.image }),
        rank: l.rank,
        tier: l.tier,
        cross: Math.round(l.cross),
        ...(l.above !== undefined && { above: Math.round(l.above * 1000) / 1000 }),
      });
    }
  }
  return groups;
}

/**
 * Once a week, the history of the week's days and the week's series. A new model's history is
 * walked afresh, the old one's taken out first (RATINGS-V2.md §9.3).
 */
async function walkOn(
  ctx: ActionCtx,
  game: Game,
  list: Series,
  of: { started: number; kept: Meta | undefined; walking: boolean; firstSeason?: number },
): Promise<void> {
  const { started, kept, walking, firstSeason } = of;
  const monday = mondayOf(started);
  const model = historyModelOf(strengthOptionsFor(game));
  const stale = !walking && kept?.week !== undefined && kept.model !== model;
  if (stale) {
    const groups = await ctx.runQuery(api.ratings.groups, { game });
    // The walk below counts this year's season again from its start (`walkWeeks` counts the
    // whole years from its first Monday on, which is this one).
    await dropHistoryOf(
      ctx,
      game,
      [
        ...TIERS.map((t) => `group:${game}:tier:${t}`),
        ...groups.map((g) => `group:${game}:${g.key}`),
      ],
      String(new Date(monday).getUTCFullYear()),
    );
  }
  if (kept?.week === monday && !stale) return;
  const first = kept?.week === undefined || stale;
  const start = monday - (HISTORY_WEEKS - 1) * WEEK;
  const from = first
    ? Math.min(start, mondayOf(Date.UTC(new Date(monday).getUTCFullYear(), 0, 1)))
    : kept.week!;
  const seasons = first ? from : firstSeason;
  const walked = walkWeeks(game, list, {
    from,
    to: monday,
    // A walk that carries on: every day after the Monday it starts from, walked before.
    keep: first ? start : Math.max(from + DAY, start),
    seasons: seasons ?? -Infinity,
    until: started + BUDGET,
  });
  // A key's points together, still in order of time: its row is written once, not once for
  // every batch that has one of its days.
  const points = walked.points
    .filter((p) => !startggOnly(p.key))
    .sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
  await inBatches(points, POINTS, (points) =>
    ctx.runMutation(internal.ratings.putHistory, { game, points, model }),
  );
  const deltas = walked.seasons.filter((s) => !startggOnly(s.team));
  await inBatches(deltas, WRITE, (seasons) =>
    ctx.runMutation(internal.ratings.putSeasons, { game, seasons }),
  );
  const recent = walked.recent.filter((r) => !startggOnly(r.team));
  await inBatches(recent, WRITE, (recent) =>
    ctx.runMutation(internal.ratings.putRecent, { game, recent }),
  );
  // The line-ups' file is left as it is: the daily job may have written a newer one since
  // this run read it, which writing this one back would delete.
  await ctx.runMutation(internal.ratings.putMeta, {
    key: game,
    at: started,
    week: walked.through,
    model,
  });
  if (walked.through < monday)
    await ctx.scheduler.runAfter(0, internal.ratingsNode.rate, {
      game,
      walking: true,
      ...(seasons !== undefined && { seasons }),
    });
}

/**
 * One game's ratings (`recompute`): its strengths from all its results, written with its groups;
 * then, once a week, its history and seasons. A walk through many weeks (the first, half a year
 * and more) goes on in further runs (`walking`), each within the time an action has, as far as
 * it got kept in `week`.
 */
export const rate = internalAction({
  args: {
    game: disciplineId,
    /** A run that only goes on with the walk through the weeks. */
    walking: v.optional(v.boolean()),
    /** The first season a first walk counts, carried on to the runs that go on with it. */
    seasons: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, { game, walking, seasons: firstSeason }) => {
    const started = Date.now();
    const metas: Meta[] = await ctx.runQuery(internal.ratings.meta, {});
    const kept = metas.find((m) => m.key === game);
    if (walking && kept?.week === mondayOf(started)) return null;
    const file = kept?.file;
    let spans: Spans = {};
    if (file) {
      const blob = await ctx.storage.get(file);
      if (blob) spans = JSON.parse(await blob.text()) as Spans;
    }
    const lineupAt = lineupsBy(spans);
    spans = {};

    // start.gg's sets count only once switched on, after the backtest of RATINGS.md §15.
    const startgg = process.env.STARTGG_RATINGS === "on";
    const stored = await resultsOf(ctx, game, metas, started, !!walking);
    const { list: played, names } = seriesOf(stored, lineupAt, { startgg });
    // RATINGS-V2.md §5.5: a team that carries on under a new id is rated as one with it, by
    // its line-ups and, for League, by Leaguepedia's renames (`leaguepedia.renames`).
    const successors = successorsOf(game, played, await renamesOf(ctx, game, metas));
    const list = joinSuccessors(played, successors);

    // A run that goes on with the walk leaves the strengths as the run before it wrote them.
    if (!walking) await writeStrengths(ctx, game, started, { played, list, names, successors });
    await walkOn(ctx, game, list, { started, kept, walking: !!walking, firstSeason });
    return null;
  },
});
