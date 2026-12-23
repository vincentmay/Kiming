import type { DataModel, Doc, TableNames } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/** The tables whose rows are found by Kiming's own key. */
type Keyed = {
  [T in TableNames]: DataModel[T]["indexes"] extends { by_key: unknown } ? T : never;
}[TableNames];

type Ctx = QueryCtx | MutationCtx;

/** The row of a table with this key, or null. */
export function rowOf<T extends Keyed>(ctx: Ctx, table: T, key: string): Promise<Doc<T> | null> {
  // The index is the same on every one of these tables, which the types cannot say of any `T`.
  const rows = ctx.db.query(table as "matches").withIndex("by_key", (q) => q.eq("key", key));
  return rows.first() as Promise<Doc<T> | null>;
}

/** A team or player, or null. */
export async function competitorOf(ctx: Ctx, key: string) {
  return (await rowOf(ctx, "competitors", key))?.doc ?? null;
}

/**
 * The store's own row, or null while there is nothing to read: before anything was loaded, and
 * in the middle of being reloaded.
 */
export async function usable(ctx: Ctx) {
  const source = await ctx.db.query("source").first();
  return source && !source.loading ? source : null;
}
