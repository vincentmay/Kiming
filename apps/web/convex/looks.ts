// What is to be looked at again, and from when (`looks` in the schema): a chess event whose next
// round begins, a start.gg event while it is on. The job of every minute (`ingest.tick`) reads
// only the rows whose time has come, where it used to read a note of every event there ever was.
import { readWatch } from "@bearing/domain/startgg";
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import {
  type MutationCtx,
  type QueryCtx,
  internalMutation,
  internalQuery,
} from "./_generated/server";

/** Asked for this long before its time, as the job comes by once a minute. */
const EARLY = 30_000;

/** What is due at `now`. */
export async function dueLooks(ctx: QueryCtx, now: number): Promise<Doc<"looks">[]> {
  const rows = await ctx.db
    .query("looks")
    .withIndex("by_from", (q) => q.lte("from", now + EARLY))
    .take(200);
  return rows.filter((row) => row.until === undefined || now <= row.until);
}

/** When one thing is to be looked at, or null where it is not on the list. */
export const lookOf = (ctx: QueryCtx, key: string) =>
  ctx.db
    .query("looks")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first();

/** Puts one thing on the list from a moment on, or takes it off (null). */
export async function setLook(
  ctx: MutationCtx,
  key: string,
  when: { from: number; until?: number } | null,
) {
  const row = await lookOf(ctx, key);
  if (!when) {
    if (row) await ctx.db.delete("looks", row._id);
  } else if (!row) await ctx.db.insert("looks", { key, ...when });
  else if (row.from !== when.from || row.until !== when.until)
    await ctx.db.replace("looks", row._id, { key, ...when });
}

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
    const notes = (prefix: string) =>
      ctx.db
        .query("digests")
        .withIndex("by_key", (q) => q.gte("key", prefix).lt("key", `${prefix}\uffff`))
        .take(1000);
    for (const row of await notes("watch:lichess-")) {
      const from = Number(row.hash);
      if (from > 0) await setLook(ctx, row.key.slice("watch:".length), { from });
      await ctx.db.delete("digests", row._id);
    }
    for (const row of await notes("sgg-watch:")) await followWatch(ctx, row.hash);
    return (await ctx.db.query("looks").take(1000)).length;
  },
});

/** Puts a start.gg event on the list by its watch (`startgg.ts`): only while it is made from there. */
export async function followWatch(ctx: MutationCtx, hash: string) {
  const watch = readWatch(hash);
  if (!watch) return;
  const on = !watch.done && watch.mode !== "fill";
  await setLook(ctx, `sgg-${watch.id}`, on ? { from: watch.from, until: watch.until } : null);
}
