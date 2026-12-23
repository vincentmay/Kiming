import { v } from "convex/values";
import { internal } from "./_generated/api";
import { type MutationCtx, internalMutation } from "./_generated/server";
import { HOUR, MINUTE } from "@bearing/domain/days";

/**
 * What happens when a Rocket League match ends: the jobs that fill in its games are booked,
 * each once, however many matches end in the meantime. PandaScore's look at the matches under
 * way tells (`pandascore.refresh`).
 *
 * - start.gg, for the goals of each game (`startgg.fill`): half an hour on, then not again for
 *   four hours.
 * - ballchasing.com, for every player's line (`ballchasing.enrich`): three hours on, once the
 *   replays are likely uploaded, then not again for three hours.
 */

/** Book a job at `at` unless one is booked from `since` on; returns whether it was booked. */
async function book(ctx: MutationCtx, key: string, at: number, since: number) {
  const row = await ctx.db
    .query("digests")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first();
  if (row && Number(row.hash) > since) return false;
  if (row) await ctx.db.patch("digests", row._id, { hash: String(at) });
  else await ctx.db.insert("digests", { key, hash: String(at) });
  return true;
}

export const ended = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const now = Date.now();
    const fill = now + 30 * MINUTE;
    if (await book(ctx, "book:startgg", fill, now - 4 * HOUR + 30 * MINUTE))
      await ctx.scheduler.runAt(fill, internal.startgg.fill, {});
    const lines = now + 3 * HOUR;
    if (await book(ctx, "book:ballchasing", lines, now))
      await ctx.scheduler.runAt(lines, internal.ballchasing.enrich, {});
    return null;
  },
});
