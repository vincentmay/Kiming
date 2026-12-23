import { type Infer, v } from "convex/values";
import { HOUR } from "@bearing/domain/days";
import { internal } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { digestOf } from "../digests";
import { underWay } from "../store/fixtures";
import { lookOf } from "../store/looks";
import { takeTurn } from "./turn";

/** No game of chess takes this long: one under way since before then was not seen to end. */
export const LONG = 12 * HOUR;

/** One event to look at now, with all the look needs to know of it. */
export const looked = v.object({
  /** Its Lichess id. */
  tour: v.string(),
  /** The rounds the store has games under way in. */
  rounds: v.array(v.string()),
  /** When it was due (`looks`). */
  from: v.optional(v.number()),
  /** The notes of how it is played (`hand`). */
  notes: v.array(v.object({ key: v.string(), hash: v.string() })),
});

/**
 * Once a minute (`ingest.tick`), given what is due: has the events looked at that have a game
 * under way or a round about to begin. The turn to ask Lichess is taken here, and everything the
 * look needs goes with it, so that it asks the store nothing before it asks Lichess.
 */
export async function lookAtChess(ctx: MutationCtx, looks: Doc<"looks">[]): Promise<void> {
  const due = await toursToLook(ctx, looks, Date.now());
  if (!due.length || !(await takeTurn(ctx, 25_000))) return;
  const tours: Infer<typeof looked>[] = [];
  for (const { tour, rounds } of due) {
    const scope = `lichess-${tour}`;
    const look = looks.find((row) => row.key === scope) ?? (await lookOf(ctx, scope));
    const notes = [];
    for (const key of [`${scope}:play`, `${scope}:play-whole`]) {
      const hash = await digestOf(ctx, key);
      if (hash !== undefined) notes.push({ key, hash });
    }
    tours.push({ tour, rounds, from: look?.from, notes });
  }
  await ctx.scheduler.runAfter(0, internal.lichess.refresh, { tours });
}

export async function toursToLook(ctx: QueryCtx, looks: Doc<"looks">[], now: number) {
  // The lower tiers' games are left to their own gentle look (`minor`): asking Lichess
  // about them every minute is not what they are kept for.
  const rows = await underWay(ctx, "lichess-", undefined).take(500);
  const due = new Set(looks.map((row) => row.key));
  const tours = new Map<string, Set<string>>();
  for (const { tournamentId, roundId, at } of rows) {
    // One begun long ago is asked about here only while its event is due; what is left over
    // from a look that failed is not chased every minute (`finishLeft`).
    if (!tournamentId.startsWith("lichess-") || (at < now - LONG && !due.has(tournamentId)))
      continue;
    const tour = tournamentId.slice("lichess-".length);
    const rounds = tours.get(tour) ?? new Set<string>();
    if (roundId.startsWith("lichess-")) rounds.add(roundId.slice("lichess-".length));
    tours.set(tour, rounds);
  }
  // An event whose next round is due is looked at even though the store knows of no game in it
  // yet: the pairings of a round are often out only as it begins.
  for (const { key } of looks) {
    const tour = key.startsWith("lichess-") && key.slice("lichess-".length);
    if (tour && !tours.has(tour)) tours.set(tour, new Set());
  }
  return [...tours].map(([tour, rounds]) => ({ tour, rounds: [...rounds] }));
}
