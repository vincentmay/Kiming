import type { Mark } from "@bearing/domain";
import type { Doc } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";

/** More than anyone keeps by hand; a ceiling so that an account cannot be used as storage. */
export const LIMIT = 500;
/** The matches a team or event mark carries as still open when it was set. */
export const OPEN = 50;

export function markOf(row: Doc<"watchLater">): Mark {
  return {
    kind: row.kind,
    id: row.target,
    since: row.since,
    ...(row.open ? { open: row.open } : {}),
    ...(row.watched ? { watched: true } : {}),
  };
}

export async function marksOf(ctx: QueryCtx | MutationCtx, user: string) {
  return ctx.db
    .query("watchLater")
    .withIndex("by_user", (q) => q.eq("user", user))
    .take(LIMIT);
}
