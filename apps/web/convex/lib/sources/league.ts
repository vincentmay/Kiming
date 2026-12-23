import { DAY, isoDay } from "@bearing/domain/days";
import type { Doc } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { digestOf } from "../digests";

/** Finished games are filled in for this long after they were played. */
export const BACKFILL = 5 * DAY;
/** The day an event's last day must not lie before for its games to be filled in still. */
export const lately = (now: number) => isoDay(now - BACKFILL - DAY);

/**
 * Of the matches being played (`underWay`), those of League, by key. Whether an event is one of
 * League's top tiers is told by its id alone (`pandascore.store`): the events themselves are
 * large and are not read. Tiers C and D keep the series and no more.
 */
export async function leagueOf(
  ctx: QueryCtx,
  live: Doc<"fixtures">[],
  now: number,
): Promise<string[]> {
  const since = lately(now);
  const league = new Map<string, boolean>();
  const keys: string[] = [];
  for (const { key, tournamentId, minor } of live) {
    if (minor) continue;
    if (!league.has(tournamentId)) {
      const seen = await digestOf(ctx, `league:${tournamentId}`);
      league.set(tournamentId, seen !== undefined && seen >= since);
    }
    if (league.get(tournamentId)) keys.push(key);
  }
  return keys;
}
