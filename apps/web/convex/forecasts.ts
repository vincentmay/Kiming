import { v } from "convex/values";
import type { DisciplineId } from "@bearing/domain";
import { summarize, type Summary } from "@bearing/domain/predict";
import { PREDICTED, RATED } from "@bearing/domain/rating";
import type { Doc } from "./_generated/dataModel";
import { query } from "./_generated/server";
import { disciplineId } from "./lib/validators";

/** How Kiming's chances have done; when each is kept and settled says `lib/ratings/forecasts.ts`. */

// ---------------------------------------------------------------------------------------------
// The scorecard

const estimate = v.object({ mean: v.number(), half: v.number() });

const summary = v.object({
  n: v.number(),
  unscored: v.number(),
  weeks: v.number(),
  since: v.number(),
  logLoss: estimate,
  brier: estimate,
  accuracy: estimate,
  base: v.object({ logLoss: v.number(), brier: v.number(), accuracy: v.number() }),
  gainLogLoss: estimate,
  gainBrier: estimate,
  bins: v.array(
    v.object({
      n: v.number(),
      said: v.number(),
      seen: v.number(),
      low: v.number(),
      high: v.number(),
    }),
  ),
});

/** The team games are those whose chances are shown, and so kept (`PREDICTED`). */
const TOPICS: Record<"teams" | "chess", readonly DisciplineId[]> = {
  teams: RATED.filter((game) => PREDICTED[game]),
  chess: ["chess"],
};

/** Ten years of weeks: more than any game will have for a long while. */
const WEEKS = 520;

/**
 * How Kiming's chances have done since they began to be kept: for the team games each game and
 * all of them together, or chess. `since` is when the first chance of these games was kept, or
 * else when the first of any was; 0 while none is. A few small rows per game, whatever the
 * number of matches.
 */
export const scorecard = query({
  args: { topic: v.union(v.literal("teams"), v.literal("chess")) },
  returns: v.object({
    since: v.number(),
    games: v.array(v.object({ game: disciplineId, summary })),
    all: summary,
  }),
  handler: async (ctx, { topic }) => {
    const weeks: Doc<"forecastWeeks">[] = [];
    const games: { game: DisciplineId; summary: Summary }[] = [];
    for (const game of TOPICS[topic]) {
      const rows = await ctx.db
        .query("forecastWeeks")
        .withIndex("by_game_and_week", (q) => q.eq("game", game))
        .order("desc")
        .take(WEEKS);
      weeks.push(...rows);
      games.push({ game, summary: summarize(rows) });
    }
    const all = summarize(weeks);
    const first = all.since
      ? undefined
      : await ctx.db.query("forecasts").withIndex("by_keptAt").first();
    return { since: all.since || first?.keptAt || 0, games, all };
  },
});
