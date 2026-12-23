import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { rowOf } from "./rows";

// What the jobs remember between runs (`digests`), each note under a key: a fingerprint of what
// was read, the day something was asked for, a cursor.

type Ctx = QueryCtx | MutationCtx;

/** What is noted under a key. */
export async function digestOf(ctx: Ctx, key: string): Promise<string | undefined> {
  return (await rowOf(ctx, "digests", key))?.hash;
}

/** The notes whose keys begin with `prefix`, `limit` at most. */
export function digestsUnder(ctx: Ctx, prefix: string, limit: number): Promise<Doc<"digests">[]> {
  return ctx.db
    .query("digests")
    .withIndex("by_key", (q) => q.gte("key", prefix).lt("key", `${prefix}\uffff`))
    .take(limit);
}

/** Notes something; written only where it changed. */
export async function setDigest(ctx: MutationCtx, key: string, hash: string) {
  const row = await rowOf(ctx, "digests", key);
  if (!row) await ctx.db.insert("digests", { key, hash });
  else if (row.hash !== hash) await ctx.db.patch("digests", row._id, { hash });
}

/** Forgets a note, if there is one. */
export async function dropDigest(ctx: MutationCtx, key: string) {
  const row = await rowOf(ctx, "digests", key);
  if (row) await ctx.db.delete("digests", row._id);
}
