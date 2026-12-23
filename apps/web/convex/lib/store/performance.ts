import type { MutationCtx } from "../../_generated/server";
import { rowOf } from "../rows";
import { perfMap } from "../validators";

/** Where the daily recompute stands, in `ratingMeta`: its copy in file storage and its mark. */
export const META = "performance";

/**
 * Keep maps not kept yet. A map is known by its key (`od-<match id>`, or the League fingerprint of
 * its lines), so the same map from the live job and from the history loader is kept once. One
 * index read per map, and a write for each new one.
 */
export async function keepPerfMaps(
  ctx: MutationCtx,
  maps: readonly (typeof perfMap.type)[],
): Promise<number> {
  let added = 0;
  const seen = Date.now();
  for (const map of maps) {
    const had = await rowOf(ctx, "perfMaps", map.key);
    if (had) continue;
    await ctx.db.insert("perfMaps", { ...map, seen });
    added++;
  }
  return added;
}
