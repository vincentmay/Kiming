"use node";

import { PANDA_GAMES } from "@bearing/domain/pandascore";
import {
  type SeriesPlayed,
  TIERS,
  RECENT,
  ratedOf,
  strengthOptionsFor,
  strengthsOf,
} from "@bearing/domain/predict";
import type { Rated } from "@bearing/domain/rating";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction } from "./_generated/server";
import { disciplineId } from "./validators";
import {
  HISTORY_WEEKS,
  type Spans,
  WEEK,
  lineupsBy,
  mondayOf,
  shownLeagues,
  spansOf,
  walkWeeks,
} from "./ratingsWalk";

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
const LINEUPS_OVERLAP = 60 * 60 * 1000;
/** The games are rated half a minute apart (`rate`). */
const GAP = 30_000;
/**
 * How long a run walks through the weeks before it leaves the rest to the next: well within the
 * time an action has, with the fit and the writes before and after it.
 */
const BUDGET = 3.5 * 60_000;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

interface Meta {
  key: string;
  at: number;
  week?: number;
  file?: Id<"_storage">;
  mark?: number;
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

interface Result {
  league?: string;
  at: number;
  teams: string[];
  names: string[];
  winner?: number;
  score: number[];
  tier?: string;
}

/** Write a list in batches through a mutation. */
async function inBatches<T>(list: T[], size: number, write: (part: T[]) => Promise<unknown>) {
  for (let i = 0; i < list.length; i += size) await write(list.slice(i, i + size));
}

/**
 * Once a day: every rated game's strengths, worked out afresh from all its results and the
 * line-ups of who played them (RATINGS.md §10.1), with the groups' middles; and once a week,
 * the Monday's point of every team's and group's history and the week's series counted into
 * each team's season.
 *
 * What it reads: the game's results, whole, a page at a time (as the ratings always have), and
 * of `lineups` only the rows changed since its last run. The line-ups it has read are kept in
 * file storage, one file a game, rewritten only when one of them changed. The first run reads
 * every line-up once and writes half a year of history.
 */
export const recompute = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const now = Date.now();
    const monday = mondayOf(now);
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
    const now = started;
    const monday = mondayOf(now);
    const metas: Meta[] = await ctx.runQuery(internal.ratings.meta, {});
    const kept = metas.find((m) => m.key === game);
    if (walking && kept?.week === monday) return null;
    const file = kept?.file;
    let spans: Spans = {};
    if (file) {
      const blob = await ctx.storage.get(file);
      if (blob) spans = JSON.parse(await blob.text()) as Spans;
    }
    const lineupAt = lineupsBy(spans);
    spans = {};

    {
      const list: SeriesPlayed[] = [];
      const names = new Map<string, string>();
      let page: string | null = null;
      do {
        const found: {
          results: Result[];
          isDone: boolean;
          continueCursor: string;
        } = await ctx.runQuery(internal.ratings.page, {
          game,
          paginationOpts: { numItems: READ, cursor: page },
        });
        for (const r of found.results) {
          const [a, b] = r.teams;
          if (!a || !b) continue;
          list.push({
            at: r.at,
            teams: [a, b],
            score: r.score,
            winner: r.winner,
            tier: r.tier,
            lineups: [lineupAt(a, r.at), lineupAt(b, r.at)],
            ...(r.league && { league: r.league }),
          });
          // The name a team played under last is the one it goes by.
          if (r.names[0]) names.set(a, r.names[0]);
          if (r.names[1]) names.set(b, r.names[1]);
        }
        page = found.isDone ? null : found.continueCursor;
      } while (page);

      // A run that goes on with the walk leaves the strengths as the run before it wrote them.
      if (!walking) {
        // League middles for League alone (RATINGS.md §11.7).
        const model = strengthsOf(list, now, strengthOptionsFor(game));
        const all: Rated[] = ratedOf(game, model, names, now);
        await inBatches(all, WRITE, (ratings) =>
          ctx.runMutation(internal.ratings.putRatings, { ratings }),
        );

        // Each tier's middle, how many teams play mostly at it, and its best.
        const middles = model.middles();
        const groups: Group[] = TIERS.map((tier) => {
          const own = all.filter(
            (r) => model.homeTier(r.team) === tier && now - r.lastPlayed <= RECENT,
          );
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
        await ctx.runMutation(internal.ratings.putGroups, { game, groups, prune: true });
      }

      // Once a week, the Monday's history and the week's series.
      if (kept?.week !== monday) {
        const first = kept?.week === undefined;
        const start = monday - (HISTORY_WEEKS - 1) * WEEK;
        const from = first
          ? Math.min(start, mondayOf(Date.UTC(new Date(monday).getUTCFullYear(), 0, 1)))
          : kept.week!;
        const seasons = first ? from : firstSeason;
        const walked = walkWeeks(game, list, {
          from,
          to: monday,
          keep: first ? start : Math.max(from + WEEK, start),
          seasons: seasons ?? -Infinity,
          until: started + BUDGET,
        });
        await inBatches(walked.points, POINTS, (points) =>
          ctx.runMutation(internal.ratings.putHistory, { game, points }),
        );
        await inBatches(walked.seasons, WRITE, (seasons) =>
          ctx.runMutation(internal.ratings.putSeasons, { game, seasons }),
        );
        await ctx.runMutation(internal.ratings.putMeta, {
          key: game,
          at: now,
          week: walked.through,
          file,
        });
        if (walked.through < monday)
          await ctx.scheduler.runAfter(0, internal.ratingsNode.rate, {
            game,
            walking: true,
            ...(seasons !== undefined && { seasons }),
          });
      }
    }
    return null;
  },
});
