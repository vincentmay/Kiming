import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { digestsUnder } from "./lib/digests";
import { followWatch, setLook } from "./lib/store/looks";

/** What is to be looked at again, and from when (`lib/store/looks.ts`), for the jobs. */

export const set = internalMutation({
  args: { key: v.string(), from: v.union(v.number(), v.null()) },
  returns: v.null(),
  handler: async (ctx, { key, from }) => {
    await setLook(ctx, key, from === null ? null : { from });
    return null;
  },
});

/** Everything on the list whose key begins with `prefix`. */
export const list = internalQuery({
  args: { prefix: v.string() },
  returns: v.array(v.object({ key: v.string(), from: v.number() })),
  handler: async (ctx, { prefix }) => {
    const rows = await ctx.db
      .query("looks")
      .withIndex("by_key", (q) => q.gte("key", prefix).lt("key", `${prefix}\uffff`))
      .take(500);
    return rows.map(({ key, from }) => ({ key, from }));
  },
});

/**
 * The notes of before there was a list (2026-12-22), put on it: the chess events' own
 * (`watch:lichess-…`), which are taken away with it, and start.gg's, which stay for its own
 * jobs. Run once, with the deploy that brought the list: `npx convex run looks:move`.
 */
export const move = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const notes = (prefix: string) => digestsUnder(ctx, prefix, 1000);
    for (const row of await notes("watch:lichess-")) {
      const from = Number(row.hash);
      if (from > 0) await setLook(ctx, row.key.slice("watch:".length), { from });
      await ctx.db.delete("digests", row._id);
    }
    for (const row of await notes("sgg-watch:")) await followWatch(ctx, row.hash);
    return (await ctx.db.query("looks").take(1000)).length;
  },
});
