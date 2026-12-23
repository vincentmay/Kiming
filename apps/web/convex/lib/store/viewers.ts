import type { QueryCtx } from "../../_generated/server";

/**
 * Whether anyone is looking, which sets the live sources' pace (`ingest.tick`).
 *
 * Every match under way used to be asked about every half minute, around the clock, though on
 * most days nobody had Kiming open for most of the day: on Convex's free plan that alone read
 * more in a month than the plan allows. Now a person's visit is a sign: the edge sends one when
 * a person asks it for the world, at most once in five minutes for each Cloudflare location
 * (`functions/data/world.json.ts`), and the app sends one itself where there is no edge to ask
 * (`src/data/world/load.ts`). Search engines and other programs send none. While someone has looked
 * lately the sources are asked every half minute; otherwise every few minutes, which keeps the
 * record nearly as current and costs a tenth.
 */

/** How long one sign keeps the live sources at their quick pace: two of the edge's five minutes. */
export const WATCHED = 10 * 60_000;

/** Whether a person has looked within `WATCHED` before `now`. */
export async function watched(ctx: QueryCtx, now: number): Promise<boolean> {
  const row = await ctx.db.query("viewers").first();
  return !!row && now - row.at < WATCHED;
}
