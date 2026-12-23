import { DAY, HOUR } from "@bearing/domain/days";
import { type LichessRound, type LichessTour, nextLook } from "@bearing/domain/lichess";

/** How many broadcasts are followed at once: the top of the game, not every club night. */
export const TOURS = 5;

/** A broadcast under way is read again after this long, for the rounds that are over since. */
const BREADTH_AGAIN = 12 * HOUR;

/** A broadcast that runs for longer than this is a league of engines, not an event. */
const BREADTH_SPAN = 400 * DAY;

/** `/api/broadcast/top`: on its first page what is under way, on every page what is over. */
export interface Listing {
  active?: { tour: LichessTour }[];
  past?: { currentPageResults?: { tour: LichessTour }[] };
}

export interface Pick {
  id: string;
  /** Over: read once, whole. Otherwise read again now and then, the rounds that are over. */
  over: boolean;
  /** Below the top two tiers of chess: kept as tier C, without the moves. */
  lower: boolean;
}

/**
 * Which broadcasts of one page of the listing to read now: tier 3 and up, none that the hourly
 * look follows, none read whole before, an event under way only half a day after it was last
 * read. What is over comes first, the higher tiers first.
 */
export function breadthPicks(
  listing: Listing,
  /** For each broadcast listed, what is noted of it: `tour:<id>` and `breadth:<id>`. */
  noted: Record<string, string>,
  now: number,
): Pick[] {
  const tier = (tour: LichessTour) => tour.tier ?? 0;
  const active = (listing.active ?? []).map((entry) => entry.tour);
  // What the hourly look follows (`sync`): the top of what is under way.
  const followed = new Set(
    active
      .filter((tour) => tier(tour) >= 4)
      .sort((a, b) => tier(b) - tier(a))
      .slice(0, TOURS)
      .map((tour) => tour.id),
  );
  const fit = (tour: LichessTour) => {
    const [start = 0, end = start] = tour.dates ?? [];
    return tier(tour) >= 3 && !followed.has(tour.id) && end - start <= BREADTH_SPAN;
  };
  const due = (tour: LichessTour) =>
    fit(tour) &&
    noted[`tour:${tour.id}`] !== "whole" &&
    now - Number(noted[`breadth:${tour.id}`] ?? 0) > BREADTH_AGAIN;
  const over = (listing.past?.currentPageResults ?? [])
    .map((entry) => entry.tour)
    .filter(due)
    .sort((a, b) => tier(b) - tier(a));
  const going = active
    .filter(due)
    .sort(
      (a, b) =>
        Number(noted[`breadth:${a.id}`] ?? 0) - Number(noted[`breadth:${b.id}`] ?? 0) ||
        tier(b) - tier(a),
    );
  return [
    ...over.map((tour) => ({ id: tour.id, over: true, lower: tier(tour) < 4 })),
    ...going.map((tour) => ({ id: tour.id, over: false, lower: tier(tour) < 4 })),
  ];
}

const MINOR_ROUNDS = 4;

/** While a round is being played, its event is looked at again after this long. */
const MINOR_AGAIN = 40 * 60_000;

/** A round over for longer than this before it was seen over is the breadth's to read. */
const MINOR_LATE = 3 * HOUR;

/**
 * The broadcasts under way of the lower tier (tier 3, kept as tier C), from the first page of
 * Lichess's list: none the hourly look follows, none that runs for more than a year.
 */
export function minorPicks(listing: Listing): string[] {
  return (listing.active ?? [])
    .map((entry) => entry.tour)
    .filter((tour) => {
      const tier = tour.tier ?? 0;
      const [start = 0, end = start] = tour.dates ?? [];
      return tier >= 3 && tier < 4 && end - start <= BREADTH_SPAN;
    })
    .map((tour) => tour.id);
}

/**
 * The rounds of a lower-tier event to read now: those begun and not over (their pairings, and
 * where each game stands), and those over since the last look that the store has not taken
 * down over (`round2:` notes), for their results. The moves are never read for them.
 */
export function minorRounds(
  rounds: LichessRound[],
  over: (id: string) => boolean,
  now: number,
): LichessRound[] {
  const begun = rounds.filter(
    (r) => !r.finished && (r.ongoing || (r.startsAt !== undefined && r.startsAt <= now)),
  );
  const ended = rounds.filter(
    (r) => r.finished && !over(r.id) && now - (r.finishedAt ?? r.startsAt ?? 0) < MINOR_LATE,
  );
  return [...ended.slice(-2), ...begun.slice(-2)].slice(0, MINOR_ROUNDS);
}

/**
 * When a lower-tier event is next looked at, or 0 for not again: a while later while a round
 * is being played (its results once it is over), when its next round begins otherwise.
 */
export function minorNext(rounds: LichessRound[], now: number): number {
  const next = nextLook(rounds, now);
  if (!next) return 0;
  if (next <= now) return now + MINOR_AGAIN;
  return Math.max(next, now + 5 * 60_000);
}
