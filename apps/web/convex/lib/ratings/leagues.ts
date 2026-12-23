import { type Infer, v } from "convex/values";
import type { MutationCtx } from "../../_generated/server";
import { same } from "../compare";
import { rowOf } from "../rows";
import { disciplineId } from "../validators";

/** A league as kept beside the results (`leagues`). */
export const leagueRow = v.object({
  key: v.string(),
  game: disciplineId,
  name: v.string(),
  image: v.optional(v.string()),
});

/** Leagues as the results name them, each written only where it is new or changed. */
export async function putLeagueRows(ctx: MutationCtx, leagues: Infer<typeof leagueRow>[]) {
  for (const doc of leagues) {
    const row = await rowOf(ctx, "leagues", doc.key);
    if (!row) await ctx.db.insert("leagues", doc);
    else {
      const { _id, _creationTime, ...was } = row;
      if (!same(was, doc)) await ctx.db.replace("leagues", _id, doc);
    }
  }
}
