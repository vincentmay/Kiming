import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { firstDay, followEvent, inIt, KEPT, seat, seatOf } from "./lib/store/fixtures";

/** The short rows of matches and events (`lib/store/fixtures.ts`): let go once long over. */

/** Rows let go in one step, and at how many sides it stops before that: a cup has 64 a match. */
const AT_ONCE = 1000;

const SIDES_AT_ONCE = 2000;

/** Lets go of the rows of matches and events long over; once a day (`crons.ts`). */
export const forget = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const source = await ctx.db.query("source").first();
    if (source?.kind !== "live" || source.loading) return null;
    const over = await ctx.db
      .query("eventFacts")
      .withIndex("by_end", (q) => q.lt("end", firstDay()))
      .take(200);
    for (const row of over) await ctx.db.delete("eventFacts", row._id);
    let gone = 0;
    let sides = 0;
    for (const status of ["finished", "scheduled"] as const) {
      const old = ctx.db
        .query("fixtures")
        .withIndex("by_status_and_at", (q) => q.eq("status", status).lt("at", Date.now() - KEPT));
      for await (const row of old) {
        await ctx.db.delete("fixtures", row._id);
        await seat(ctx, row.key, row, null);
        gone++;
        sides += row.sides.length;
        if (gone < AT_ONCE && sides < SIDES_AT_ONCE) continue;
        await ctx.scheduler.runAfter(0, internal.fixtures.forget, {});
        return null;
      }
    }
    return null;
  },
});

/**
 * Once, by hand, for the matches and events written before there were rows of who is in them
 * and of the events in short (2026-12-22): the events first, then the matches a few at a time.
 * It goes on by itself, and does no harm run again.
 *
 *     npx convex run fixtures:fill
 */
export const fill = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())), written: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { cursor, written = 0 }) => {
    if (cursor === undefined) {
      for (const minor of [undefined, true])
        for await (const event of ctx.db
          .query("tournaments")
          .withIndex("by_minor_and_end", (q) => q.eq("minor", minor).gte("end", firstDay())))
          await followEvent(ctx, null, event);
      await ctx.scheduler.runAfter(0, internal.fixtures.fill, { cursor: null });
      return null;
    }
    const page = await ctx.db.query("fixtures").paginate({ numItems: 50, cursor });
    let more = 0;
    for (const { key, at, sides } of page.page)
      for (const competitorId of inIt({ sides }))
        if (!(await seatOf(ctx, competitorId, at, key))) {
          await ctx.db.insert("fixtureSides", { competitorId, at, key });
          more++;
        }
    if (page.isDone) console.log(`fixtures: ${written + more} rows of who is in a match`);
    else
      await ctx.scheduler.runAfter(0, internal.fixtures.fill, {
        cursor: page.continueCursor,
        written: written + more,
      });
    return null;
  },
});
