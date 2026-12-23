import type { Infer } from "convex/values";
import type { QueryCtx } from "../../_generated/server";
import { tournament } from "../validators";

/** Events of the top three tiers in the window; more than any few weeks have had. */
const EVENTS = 1000;

/**
 * Events of tiers S to B that end on `since` or later, and any not yet given an end of their
 * own. Those of tiers C and D are kept in the store and read by the pages that show them.
 */
export async function recentEvents(ctx: QueryCtx, since: string): Promise<Tournament[]> {
  const [ended, open] = await Promise.all([
    endedEvents(ctx, since, undefined),
    openEvents(ctx, since, undefined),
  ]);
  return [...ended, ...open];
}

/**
 * Events that end on `since` or later and before `today`; without `today`, every one that ends
 * on `since` or later.
 */
export async function endedEvents(ctx: QueryCtx, since: string, today: string | undefined) {
  const rows = await ctx.db
    .query("tournaments")
    .withIndex("by_minor_and_end", (q) => {
      const from = q.eq("minor", undefined).gte("end", since);
      return today ? from.lt("end", today) : from;
    })
    .take(EVENTS);
  return rows.map((row) => row.doc);
}

/**
 * Events not given an end of their own, of the weeks read; with `today`, also those that end
 * today or later.
 */
export async function openEvents(ctx: QueryCtx, since: string, today: string | undefined) {
  const [later, unsorted] = await Promise.all([
    today
      ? ctx.db
          .query("tournaments")
          .withIndex("by_minor_and_end", (q) => q.eq("minor", undefined).gte("end", today))
          .take(EVENTS)
      : [],
    ctx.db
      .query("tournaments")
      .withIndex("by_minor_and_end", (q) => q.eq("minor", undefined).eq("end", undefined))
      .take(EVENTS),
  ]);
  return [...later, ...unsorted.filter((row) => row.doc.end >= since)].map((row) => row.doc);
}

export type Tournament = Infer<typeof tournament>;
