import { v } from "convex/values";
import type { Match } from "@bearing/domain";
import { HOUR } from "@bearing/domain/days";
import { SAMPLE_NOW } from "@bearing/domain/sample";
import type { Doc } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { match as matchDoc } from "../validators";
import { games } from "./answer";

/** The store's own clock: the sample lives at its pinned moment, moved on since it was loaded. */
export function clockOf(sample: number | null, now: number): number {
  return sample === null ? now : Date.parse(SAMPLE_NOW) + (now - sample);
}

export const upcoming = v.object({
  /** When they were last read. */
  at: v.number(),
  sample: v.union(v.null(), v.number()),
  disciplines: v.array(v.any()),
  matches: v.array(matchDoc),
});

export async function keptAhead(ctx: QueryCtx, source: Doc<"source">) {
  const row = await ctx.db.query("upcoming").first();
  // A store loaded anew holds other matches.
  const good = row && row.at >= source.loadedAt ? row : null;
  return {
    row,
    kept: {
      at: good?.at ?? 0,
      sample: source.kind === "sample" ? source.loadedAt : null,
      disciplines: await games(ctx),
      matches: (good?.matches ?? []) as Match[],
    },
  };
}

/** Two hours: a page asked for later than this after the last look has the matches read anew. */
export const LOOK_AGAIN = 2 * HOUR;
