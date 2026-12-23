import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../convex/_generated/api";
import { reader } from "./backend";

/**
 * A team's record year by year, from every series of its game Kiming has (`results.record`):
 * a dozen small rows, and how far back the game's series are in.
 */
export function useRecord(team: string | undefined) {
  const { data } = useQuery({
    ...convexQuery(api.results.record, { team: team ?? "" }),
    enabled: !!team && !!reader,
  });
  return data;
}

/** A team's series of one year, the latest first; asked for only once the year is opened. */
export function useYear(team: string, year: number, enabled: boolean) {
  const { data } = useQuery({
    ...convexQuery(api.results.year, { team, year }),
    enabled: enabled && !!reader,
  });
  return data;
}

/** How far back a game's series are in, for a page that says so (`backfill.coverage`). */
export function useCoverage(game: string | undefined) {
  const { data } = useQuery({
    ...convexQuery(api.backfill.coverage, { game: (game ?? "cs2") as "cs2" }),
    enabled: !!game && !!reader,
  });
  return data ?? undefined;
}

/**
 * What a page says of how far back Kiming's series of a game reach: from when it has them
 * (`first`, a day), and, while the backfill is still reading, which years it is filling in.
 */
export function reachWords(
  first: string | undefined,
  reach: { from: number; done: boolean } | undefined,
  whose: string,
): string {
  const month = first
    ? new Date(first).toLocaleDateString("en-GB", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      })
    : undefined;
  const has = month ? `Kiming has ${whose} series since ${month}, from PandaScore.` : "";
  const filling =
    reach && !reach.done ? ` It is still filling in ${reach.from - 1} and earlier.` : "";
  return `${has}${filling}`.trim();
}

/** What a head-to-head says of how far back a game's series reach; nothing before that is known. */
export function gameReachWords(
  game: string,
  reach: { from: number; done: boolean } | undefined,
  thisYear: number,
): string {
  if (!reach) return "";
  if (reach.done) return `Kiming has every ${game} series PandaScore lists, since ${reach.from}.`;
  if (reach.from > thisYear)
    return `Kiming is still filling in ${game} series of ${thisYear} and earlier.`;
  return `Kiming has every ${game} series since ${reach.from}, and is still filling in ${reach.from - 1} and earlier.`;
}
