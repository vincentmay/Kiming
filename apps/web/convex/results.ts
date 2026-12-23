import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery, query } from "./_generated/server";
import { digestOf } from "./lib/digests";
import { addSides, freshOf, reachOf, result, series, seriesOfSide } from "./lib/store/results";

/** What a team's page reads of its finished series, kept as `lib/store/results.ts` says. */

// ---------------------------------------------------------------------------------------------
// Once, after the deployment that adds the team rows

/**
 * Results kept before the team rows existed get theirs, a page at a time, each run scheduling
 * the next: `npx convex run results:sideAll`. Safe to run again: a row that has them (`seen`)
 * is left alone. Reads the table once (about 300 bytes a row).
 */
export const sideAll = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  returns: v.object({ done: v.boolean(), sided: v.number() }),
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db
      .query("results")
      .paginate({ numItems: SIDE_BATCH, cursor: cursor ?? null });
    const now = Date.now();
    let sided = 0;
    for (const row of page.page) {
      if (row.seen !== undefined) continue;
      await ctx.db.patch("results", row._id, { seen: now });
      await addSides(ctx, freshOf(row));
      sided++;
    }
    if (!page.isDone)
      await ctx.scheduler.runAfter(0, internal.results.sideAll, { cursor: page.continueCursor });
    return { done: page.isDone, sided };
  },
});

const SIDE_BATCH = 200;

/** The most series one year of one team can list: a busy team plays about 150. */
const YEAR_MOST = 400;

/**
 * A team's record year by year, the latest first (from `teamYears`, about a dozen small rows),
 * and how far back Kiming's series of its game reach (`backfill.coverageOf`).
 */
export const record = query({
  args: { team: v.string() },
  returns: v.object({
    years: v.array(
      v.object({
        year: v.number(),
        played: v.number(),
        won: v.number(),
        lost: v.number(),
        drawn: v.number(),
      }),
    ),
    /** The team's first series that Kiming has. */
    first: v.optional(v.string()),
    /** How far back the game's series are in: complete from this year on, or all of them. */
    reach: v.optional(v.object({ from: v.number(), done: v.boolean() })),
  }),
  handler: async (ctx, { team }) => {
    const rows = await ctx.db
      .query("teamYears")
      .withIndex("by_team_and_year", (q) => q.eq("team", team))
      .order("desc")
      .take(40);
    if (!rows.length) return { years: [] };
    const first = await ctx.db
      .query("teamResults")
      .withIndex("by_team_and_at", (q) => q.eq("team", team))
      .first();
    const game = rows[0]!.game;
    const reach = reachOf(await digestOf(ctx, `backfill:${game}`));
    return {
      years: rows.map(({ year, played, won, lost, drawn }) => ({
        year,
        played,
        won,
        lost,
        drawn,
      })),
      ...(first && { first: new Date(first.at).toISOString() }),
      ...(reach && { reach }),
    };
  },
});

/** A team's series of one year, the latest first. */
export const year = query({
  args: { team: v.string(), year: v.number() },
  returns: v.array(series),
  handler: async (ctx, { team, year }) => {
    const rows = await ctx.db
      .query("teamResults")
      .withIndex("by_team_and_at", (q) =>
        q
          .eq("team", team)
          .gte("at", Date.UTC(year, 0, 1))
          .lt("at", Date.UTC(year + 1, 0, 1)),
      )
      .order("desc")
      .take(YEAR_MOST);
    return rows.map(seriesOfSide);
  },
});

/**
 * Every result, a page at a time, for a copy outside the store (the ratings' backtests,
 * `scripts/research/ratings/pull.mjs`): about 300 bytes a row, so all of them once is about
 * 65 MB of database reads.
 */
export const exportPage = internalQuery({
  args: { paginationOpts: paginationOptsValidator },
  returns: v.object({
    rows: v.array(result),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, { paginationOpts }) => {
    const found = await ctx.db.query("results").paginate(paginationOpts);
    return {
      rows: found.page.map(freshOf),
      isDone: found.isDone,
      continueCursor: found.continueCursor,
    };
  },
});
