import { RATED } from "@bearing/domain/rating";
import {
  type Said,
  calibrationSlope,
  strengthOptionsFor,
  teamModelOf,
} from "@bearing/domain/predict";
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, query } from "./_generated/server";
import { disciplineId } from "./lib/validators";
import { DAY } from "@bearing/domain/days";

/**
 * Kiming Rating v2's calibration check (RATINGS-V2.md §11.1, §12 phase 1): once a month, each
 * team game's calibration slope over the last year of its own kept chances (`forecasts.ts`),
 * those of the model running now only. 1 is calibrated; below 1 the chances were too sure,
 * above too shy. No stretch is applied to the chances: the study found one gains at most 0.0008
 * (§4.5). A stretch is to be considered only if a game's slope stays outside [0.85, 1.15] for
 * two years running. The info sheet shows the slope (`of`).
 *
 * Cost: once a month, one read of the last year's kept chances (a few tens of thousands of
 * small rows over all games) and a write of six rows.
 */

/** The chances it reads: a year's. */
const SPAN = 365 * DAY;
const PAGE = 2000;

const said = v.object({ game: disciplineId, model: v.string(), p: v.number(), y: v.number() });

/** One page of the kept chances from `from` on: settled, of a team game, not drawn. */
export const page = internalQuery({
  args: { from: v.number(), paginationOpts: paginationOptsValidator },
  returns: v.object({ rows: v.array(said), isDone: v.boolean(), continueCursor: v.string() }),
  handler: async (ctx, { from, paginationOpts }) => {
    const found = await ctx.db
      .query("forecasts")
      .withIndex("by_keptAt", (q) => q.gte("keptAt", from))
      .paginate(paginationOpts);
    const rows = found.page.flatMap((f) =>
      RATED.includes(f.game) && (f.end === "win" || f.end === "loss") && f.win + f.loss > 0
        ? [
            {
              game: f.game,
              model: f.model,
              p: f.win / (f.win + f.loss),
              y: f.end === "win" ? 1 : 0,
            },
          ]
        : [],
    );
    return { rows, isDone: found.isDone, continueCursor: found.continueCursor };
  },
});

const row = v.object({
  game: disciplineId,
  at: v.number(),
  model: v.string(),
  n: v.number(),
  slope: v.number(),
  low: v.number(),
  high: v.number(),
});

/** Each game's slope as worked out; a game without enough chances keeps what it had. */
export const put = internalMutation({
  args: { rows: v.array(row) },
  returns: v.null(),
  handler: async (ctx, { rows }) => {
    for (const r of rows) {
      const was = await ctx.db
        .query("calibration")
        .withIndex("by_game", (q) => q.eq("game", r.game))
        .unique();
      if (was) await ctx.db.replace("calibration", was._id, r);
      else await ctx.db.insert("calibration", r);
    }
    return null;
  },
});

/** Once a month: every team game's slope over the last year of the running model's chances. */
export const check = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const now = Date.now();
    const byGame = new Map<string, Said[]>();
    const models = new Map(
      RATED.map((game) => [game, teamModelOf(true, strengthOptionsFor(game))] as const),
    );
    let cursor: string | null = null;
    do {
      const found: {
        rows: { game: string; model: string; p: number; y: number }[];
        isDone: boolean;
        continueCursor: string;
      } = await ctx.runQuery(internal.calibration.page, {
        from: now - SPAN,
        paginationOpts: { numItems: PAGE, cursor },
      });
      for (const r of found.rows) {
        if (models.get(r.game as (typeof RATED)[number]) !== r.model) continue;
        const list = byGame.get(r.game) ?? [];
        list.push({ p: r.p, y: r.y ? 1 : 0 });
        byGame.set(r.game, list);
      }
      cursor = found.isDone ? null : found.continueCursor;
    } while (cursor);
    const rows = RATED.flatMap((game) => {
      const s = calibrationSlope(byGame.get(game) ?? []);
      return s ? [{ game, at: now, model: models.get(game)!, ...s }] : [];
    });
    await ctx.runMutation(internal.calibration.put, { rows });
    return null;
  },
});

/** A game's last calibration check, for the info sheet; null before the first. */
export const of = query({
  args: { game: disciplineId },
  returns: v.union(row, v.null()),
  handler: async (ctx, { game }) => {
    const r = await ctx.db
      .query("calibration")
      .withIndex("by_game", (q) => q.eq("game", game))
      .unique();
    if (!r) return null;
    const { _id, _creationTime, ...rest } = r;
    return rest;
  },
});
