import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import type { ActionCtx, MutationCtx, QueryCtx } from "../_generated/server";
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

/** The fingerprints of one scope, by key. */
export async function readDigests(
  ctx: Pick<ActionCtx, "runQuery">,
  scope: string,
): Promise<Record<string, string>> {
  const rows = await ctx.runQuery(internal.ingest.digestList, { scope });
  return Object.fromEntries(rows.map((r) => [r.key, r.hash]));
}

/** A fingerprint of a piece of data: equal pieces have equal ones, others all but never. */
export function fingerprint(value: unknown): string {
  const text = JSON.stringify(value);
  let a = 0x811c9dc5;
  let b = 0x1b873593;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul((b << 5) ^ (b >>> 27) ^ code, 0x85ebca6b);
  }
  return `${text.length.toString(36)}.${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}
