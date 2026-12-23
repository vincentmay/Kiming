// What is to be looked at again, and from when (`looks` in the schema): a chess event whose next
// round begins, a start.gg event while it is on. The job of every minute (`ingest.tick`) reads
// only the rows whose time has come, where it used to read a note of every event there ever was.
import { readWatch } from "@bearing/domain/startgg";
import type { Doc } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { rowOf } from "../rows";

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
export const lookOf = (ctx: QueryCtx, key: string) => rowOf(ctx, "looks", key);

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

/** Puts a start.gg event on the list by its watch (`startgg.ts`): only while it is made from there. */
export async function followWatch(ctx: MutationCtx, hash: string) {
  const watch = readWatch(hash);
  if (!watch) return;
  const on = !watch.done && watch.mode !== "fill";
  await setLook(ctx, `sgg-${watch.id}`, on ? { from: watch.from, until: watch.until } : null);
}
