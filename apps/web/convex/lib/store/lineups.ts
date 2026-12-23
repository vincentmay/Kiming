import type { Infer } from "convex/values";
import type { MutationCtx } from "../../_generated/server";
import { sameShape } from "../compare";
import { rowOf } from "../rows";
import { lineup } from "../validators";

/**
 * Line-ups, written only where they say something new, with the moment they changed: the daily
 * roster job (`rosters.ts`) works out again only the teams whose line-ups changed since its last
 * run. Nothing the screens read is touched.
 */
export async function putLineups(ctx: MutationCtx, rows: Infer<typeof lineup>[]) {
  const now = Date.now();
  for (const fresh of rows) {
    const row = await rowOf(ctx, "lineups", fresh.key);
    if (!row) await ctx.db.insert("lineups", { ...fresh, at: now });
    else {
      const { _id, _creationTime, at: _at, ...held } = row;
      if (!sameShape(held, fresh)) await ctx.db.replace("lineups", _id, { ...fresh, at: now });
    }
  }
}
