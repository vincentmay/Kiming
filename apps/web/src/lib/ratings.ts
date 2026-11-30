import { type Forecast, type StrengthPoint, forecastOf } from "@bearing/domain/predict";
import { RATED, type Rated, confident } from "@bearing/domain/rating";
import { convexQuery } from "@convex-dev/react-query";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { api } from "../../convex/_generated/api";
import { reader } from "./backend";
import { withheldOf } from "./later";
import { useAtlas } from "./world";

/**
 * Kiming's own team ratings: from the store, or on the sample world from the sample's own,
 * worked out in the browser. They are read apart from the world, a few at a time, by the pages
 * that show them.
 */

const sampleQuery = queryOptions({
  queryKey: ["ratings", "sample"],
  queryFn: async (): Promise<Rated[]> => {
    const { sampleRatings } = await import("@bearing/domain/sample");
    return sampleRatings();
  },
  staleTime: Infinity,
});

/** Whether Kiming rates a game at all. */
export function isRated(game: string): boolean {
  return RATED.some((g) => g === game);
}

/**
 * The teams whose rating is not shown: a rating moves with every result, so a team with a result
 * kept to watch later has none to show until it is watched.
 */
function useWithheld(): Set<string> {
  return withheldOf(useAtlas());
}

/** A game's best-rated teams, in order; undefined while they are on their way. */
export function useTopRatings(game: string): Rated[] | undefined {
  const withheld = useWithheld();
  const top = useTopRated(game);
  return useMemo(
    () => (top && withheld.size ? top.filter((r) => !withheld.has(r.team)) : top),
    [top, withheld],
  );
}

function useTopRated(game: string): Rated[] | undefined {
  const rated = isRated(game);
  const stored = useQuery({
    ...convexQuery(api.ratings.top, { game: rated ? (game as Rated["game"]) : "cs2" }),
    enabled: !!reader && rated,
  });
  const sample = useQuery({ ...sampleQuery, enabled: !reader && rated });
  if (!rated) return [];
  if (reader) return stored.data;
  return sample.data?.filter((r) => r.game === game && r.rank).sort((x, y) => x.rank! - y.rank!);
}

/** The ratings of the teams named, by team; those without one are left out. */
export function useRatings(ids: string[]): Map<string, Rated> {
  return useRatingsOf(ids).ratings;
}

/** The same, and whether they are still on their way. */
export function useRatingsOf(ids: string[]): { ratings: Map<string, Rated>; loading: boolean } {
  const wanted = useMemo(() => [...new Set(ids)].sort(), [ids]);
  const stored = useQuery({
    ...convexQuery(api.ratings.of, { ids: wanted }),
    enabled: !!reader && wanted.length > 0,
  });
  const sample = useQuery({ ...sampleQuery, enabled: !reader && wanted.length > 0 });
  const list = reader ? stored.data : sample.data;
  const withheld = useWithheld();
  const ratings = useMemo(
    () =>
      new Map(
        (list ?? [])
          .filter((r) => wanted.includes(r.team) && !withheld.has(r.team))
          .map((r) => [r.team, r]),
      ),
    [list, wanted, withheld],
  );
  const loading = wanted.length > 0 && (reader ? stored.isPending : sample.isPending);
  return { ratings, loading };
}

// ---------------------------------------------------------------------------------------------
// Kiming's strengths (docs/research/RATINGS.md). The store keeps them in the same rows as the
// Glicko-2 ratings they replace; until a deployment has worked them out, every hook below gives
// what the store has today: no history, no groups, no season, and chances worked out from the
// old ratings the way they were meant to be read.

const WEEK = 7 * 24 * 60 * 60 * 1000;
/** Weeks a strength's history reaches back on a chart. */
export const HISTORY_WEEKS = 26;

/**
 * Whether a row is one of Kiming's strengths (of maps, with a group) rather than a Glicko-2
 * rating of whole series: the strengths keep no volatility.
 */
export function isStrength(r: Pick<Rated, "volatility">): boolean {
  return r.volatility === 0;
}

/**
 * The chance before a series of `bestOf` maps between two rated sides (RATINGS.md §5): from
 * strengths, per map and carried through the length; from old ratings, of the series whole.
 * `firm` false marks it rough; `shown` false means too little is known to say.
 */
export function chanceOf(a: Rated, b: Rated, bestOf: number, now: number): Forecast {
  if (isStrength(a) && isStrength(b))
    return forecastOf(a, b, bestOf, {}, { a: now - a.lastPlayed, b: now - b.lastPlayed });
  // The old ratings were never tested for chances beyond their own gate: shown only where both
  // are confident, as they always were, and then plainly.
  const f = forecastOf(a, b, bestOf, { unit: "series" });
  const sure = confident(a, now) && confident(b, now);
  return { ...f, shown: sure, firm: sure };
}

/** Monday 00:00 UTC of the week `t` falls in, as the history's points are dated. */
export function mondayOf(t: number): number {
  const day = Math.floor(t / (24 * 60 * 60 * 1000));
  return (day - ((day + 3) % 7)) * 24 * 60 * 60 * 1000;
}

/**
 * A history's points, one a week up to this week: a week the store has no point for kept what
 * the week before had (the store writes a point only where it changed). The last `weeks`.
 */
export function weekly(
  points: readonly StrengthPoint[],
  now: number,
  weeks = HISTORY_WEEKS,
): StrengthPoint[] {
  if (!points.length) return [];
  const end = Math.max(mondayOf(now), points.at(-1)!.at);
  const out: StrengthPoint[] = [];
  let i = 0;
  let held: StrengthPoint | undefined;
  for (let at = end - (weeks - 1) * WEEK; at <= end; at += WEEK) {
    while (i < points.length && points[i]!.at <= at) held = points[i++];
    if (held) out.push({ ...held, at });
  }
  return out;
}

/**
 * The weekly history of each key named (team ids, or `groupHistoryKey`s), filled week by week
 * up to this week; empty where the store keeps none, as before a deployment that writes them.
 */
export function useStrengthHistories(keys: string[], now: number): Map<string, StrengthPoint[]> {
  const wanted = useMemo(() => [...new Set(keys)].sort(), [keys]);
  const stored = useQuery({
    ...convexQuery(api.ratings.history, { keys: wanted }),
    enabled: !!reader && wanted.length > 0,
    retry: false,
  });
  const data = stored.data;
  const week = mondayOf(now);
  // A strength moves with every result: not for a team with a result kept to watch later.
  const withheld = useWithheld();
  return useMemo(
    () =>
      new Map(
        (data ?? [])
          .filter((h) => !withheld.has(h.key))
          .map((h) => [h.key, weekly(h.points, week)]),
      ),
    [data, week, withheld],
  );
}

/** One team's strength over the last half year, week by week; empty where none is kept. */
export function useStrengthHistory(team: string | undefined, now: number): StrengthPoint[] {
  const keys = useMemo(() => (team ? [team] : []), [team]);
  return useStrengthHistories(keys, now).get(team ?? "") ?? NO_POINTS;
}

const NO_POINTS: StrengthPoint[] = [];

/** A group of teams a game's strengths are measured against: a tier, later a league. */
export interface RatingGroup {
  key: string;
  kind: "tier" | "league";
  rating: number;
  deviation: number;
  /** Teams of the group seen within half a year. */
  teams: number;
  /** Its best teams, best first: a tier's placed three; a league's usual teams. */
  best: string[];
  /** A league's (RATINGS.md §11.6): its name and picture, place among the shown leagues, usual
   * tier, maps against other leagues, and the chance it stands above the next one down. */
  name?: string;
  image?: string;
  rank?: number;
  tier?: string;
  cross?: number;
  above?: number;
}

/** The history key of a group of a game. */
export const groupHistoryKey = (game: string, group: string) => `group:${game}:${group}`;

/** A group's name for the screens: "Tier S" for PandaScore's tiers. */
export function groupName(key: string, name?: string): string {
  const tier = /^tier:(\w)$/.exec(key)?.[1];
  return tier ? `Tier ${tier.toUpperCase()}` : (name ?? "League");
}

/**
 * What a game's Leagues view shows (RATINGS.md §11.6): League's own leagues where the store
 * keeps them, by Kiming's strength, each with the chance it stands above the next; elsewhere
 * the level of each tier's events. Tier S is left out for CS2, whose top tier's middle swings as
 * teams' usual tier flips between S and A. Undefined while on its way; empty where the store
 * keeps nothing yet.
 */
export function useLeagueView(
  game: string,
): { kind: "league" | "tier"; groups: RatingGroup[] } | undefined {
  const groups = useRatingGroups(game);
  return useMemo(() => {
    if (!groups) return undefined;
    const leagues = groups
      .filter((g) => g.kind === "league")
      .sort((x, y) => (x.rank ?? 99) - (y.rank ?? 99));
    if (leagues.length) return { kind: "league", groups: leagues };
    return {
      kind: "tier",
      groups: groups.filter((g) => g.kind === "tier" && !(game === "cs2" && g.key === "tier:s")),
    };
  }, [groups, game]);
}

/** The names of a game's leagues, by key, for the tags of its tables. */
export function useLeagueNames(game: string): Map<string, string> {
  const groups = useRatingGroups(game);
  return useMemo(
    () => new Map((groups ?? []).flatMap((g) => (g.name ? [[g.key, g.name] as const] : []))),
    [groups],
  );
}

/** A game's groups, the strongest first; empty where the store keeps none yet. */
export function useRatingGroups(game: string): RatingGroup[] | undefined {
  const rated = isRated(game);
  const stored = useQuery({
    ...convexQuery(api.ratings.groups, { game: rated ? (game as Rated["game"]) : "cs2" }),
    enabled: !!reader && rated,
    retry: false,
  });
  const data = stored.data;
  const failed = stored.isError;
  return useMemo(() => {
    if (!rated || !reader || failed) return [];
    return data
      ? [...data].filter((g) => g.teams > 0).sort((x, y) => y.rating - x.rating)
      : undefined;
  }, [data, rated, failed]);
}

/** The placed teams of one group of a game, best first; undefined while on their way. */
export function useGroupRatings(game: string, group: string | undefined): Rated[] | undefined {
  const rated = isRated(game) && !!group;
  const stored = useQuery({
    ...convexQuery(api.ratings.group, {
      game: rated ? (game as Rated["game"]) : "cs2",
      league: group ?? "",
    }),
    enabled: !!reader && rated,
    retry: false,
  });
  const withheld = useWithheld();
  const data = stored.isError ? [] : stored.data;
  return useMemo(
    () => (data && withheld.size ? data.filter((r) => !withheld.has(r.team)) : data),
    [data, withheld],
  );
}

/** A team's latest season against its strength (RATINGS.md §9.3). */
export interface SeasonRating {
  season: string;
  /** The Monday up to which its series are counted. */
  through: number;
  played: number;
  /** A draw counts half. */
  won: number;
  /** Wins the chances before each series added up to. */
  expected: number;
  /** How far won − expected may stray by luck alone (one standard deviation). */
  noise: number;
  /** The average strength of the opponents faced, as they stood before each series. */
  schedule: number;
  peak?: { at: number; rating: number };
}

/** A team's season measured against its strength; undefined where none is kept. */
export function useSeasonRating(team: string | undefined): SeasonRating | undefined {
  const stored = useQuery({
    ...convexQuery(api.ratings.season, { team: team ?? "" }),
    enabled: !!reader && !!team,
    retry: false,
  });
  const withheld = useWithheld();
  if (!team || withheld.has(team)) return undefined;
  return stored.data ?? undefined;
}
