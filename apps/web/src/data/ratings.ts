import type { StrengthPoint } from "@bearing/domain/predict";
import { RATED, type Rated } from "@bearing/domain/rating";
import { convexQuery } from "@convex-dev/react-query";
import type { FunctionReturnType } from "convex/server";
import { type UseQueryResult, queryOptions, useQueries, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { api } from "../../convex/_generated/api";
import { inParts, reader } from "./backend";
import { withheldOf } from "~/viewer/hidden-scores";
import { useAtlas } from "~/data/world/atlas";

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

/**
 * A row of a table. `kept`: the team has a result the viewer keeps for later, so its figures are
 * not said; it stays in its place, since a gap in the numbers would tell more.
 */
export type TableRated = Rated & { kept?: true };

const markKept = (rows: Rated[] | undefined, withheld: Set<string>): TableRated[] | undefined =>
  rows && withheld.size
    ? rows.map((r) => (withheld.has(r.team) ? { ...r, kept: true as const } : r))
    : rows;

/**
 * The rows of a game's table a page that shows only its first few reads (the Rankings tab's
 * cards, the top two): a whole table is hundreds of rows, sent again whenever it changes.
 */
export const FIRST = 50;

/**
 * A game's table as listed, in rating order (RATINGS-V2.md §11.3): the placed teams with their
 * number and, among them, the greyed ones without (`idle`); undefined while on its way. With
 * `limit`, its first rows only (`FIRST` for a page that shows a few).
 */
export function useTopRatings(game: string, limit?: number): TableRated[] | undefined {
  const withheld = useWithheld();
  const top = useTopRated(game, limit);
  return useMemo(() => markKept(top, withheld), [top, withheld]);
}

function useTopRated(game: string, limit?: number): Rated[] | undefined {
  const rated = isRated(game);
  const stored = useQuery({
    ...convexQuery(api.ratings.top, {
      game: rated ? (game as Rated["game"]) : "cs2",
      ...(limit !== undefined && { limit }),
    }),
    enabled: !!reader && rated,
  });
  const sample = useQuery({ ...sampleQuery, enabled: !reader && rated });
  if (!rated) return [];
  if (reader) return stored.data;
  return sample.data
    ?.filter((r) => r.game === game && r.listed)
    .sort((x, y) => x.listed! - y.listed!)
    .slice(0, limit);
}

/** The ratings of the teams named, by team; those without one are left out. */
export function useRatings(ids: string[]): Map<string, Rated> {
  return useRatingsOf(ids).ratings;
}

/**
 * The same, and whether they are still on their way. `places`: of the teams whose rating is not
 * shown for a result kept back, the place alone, which the table shows of them too.
 */
const NAMED = 60;
const allNamed = (results: UseQueryResult<Rated[]>[]) => ({
  data: results.flatMap((r) => r.data ?? []),
  isPending: results.some((r) => r.isPending),
});

export function useRatingsOf(ids: string[]): {
  ratings: Map<string, Rated>;
  places: Map<string, number>;
  loading: boolean;
} {
  const wanted = useMemo(() => [...new Set(ids)].sort(), [ids]);
  // One read answers for `NAMED` teams at most: more are asked for in parts.
  const parts = useMemo(() => inParts(wanted, NAMED), [wanted]);
  const stored = useQueries({
    queries: parts.map((part) => ({
      ...convexQuery(api.ratings.of, { ids: part }),
      enabled: !!reader && part.length > 0,
    })),
    combine: allNamed,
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
  const places = useMemo(
    () =>
      new Map(
        (list ?? []).flatMap((r) =>
          withheld.has(r.team) && r.rank ? [[r.team, r.rank] as const] : [],
        ),
      ),
    [list, withheld],
  );
  const loading = wanted.length > 0 && (reader ? stored.isPending : sample.isPending);
  return { ratings, places, loading };
}

// ---------------------------------------------------------------------------------------------
// Kiming's strengths (docs/research/RATINGS.md). The store keeps them in the same rows as the
// Glicko-2 ratings they replace; until a deployment has worked them out, every hook below gives
// what the store has today: no history, no groups, no season, and chances worked out from the
// old ratings the way they were meant to be read.

const WEEK = 7 * 24 * 60 * 60 * 1000;
/** Weeks a strength's history reaches back on a chart. */
export const HISTORY_WEEKS = 26;

// The chance a match's page shows is worked out in the domain package, where the backend works
// out the same one to keep for scoring (`convex/forecasts.ts`).
export { chanceOf, isStrength } from "@bearing/domain/predict";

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

/** Keys one read of `ratings.history` takes (it takes sixty). */
const HISTORY_KEYS = 50;

type Histories = FunctionReturnType<typeof api.ratings.history>;

function allHistories(results: { data?: Histories }[]): Histories {
  return results.flatMap((r) => r.data ?? []);
}

/**
 * The weekly history of each key named (team ids, or `groupHistoryKey`s), filled week by week
 * up to this week; empty where the store keeps none, as before a deployment that writes them.
 */
export function useStrengthHistories(
  keys: string[],
  now: number,
  /** On the sample world: the game whose weeks are worked out in the browser for these keys. */
  sampleGame?: string,
): Map<string, StrengthPoint[]> {
  const parts = useMemo(() => inParts(keys, HISTORY_KEYS), [keys]);
  const sample = useQuery({
    queryKey: ["ratings-history", sampleGame, "half"],
    queryFn: async () =>
      (await import("@bearing/domain/sample/rating-history")).sampleRatingHistory(sampleGame!).half,
    enabled: !reader && !!sampleGame && isRated(sampleGame),
    staleTime: Infinity,
    gcTime: Infinity,
  });
  const data = useQueries({
    queries: parts.map((part) => ({
      ...convexQuery(api.ratings.history, { keys: part }),
      enabled: !!reader,
      retry: false,
    })),
    combine: allHistories,
  });
  const week = mondayOf(now);
  // A strength moves with every result: not for a team with a result kept to watch later.
  const withheld = useWithheld();
  return useMemo(() => {
    const sampled = sample.data;
    const stored = sampled
      ? keys.flatMap((key) => {
          const points = sampled.get(key);
          return points?.length ? [{ key, points }] : [];
        })
      : (data ?? []);
    return new Map(
      stored.filter((h) => !withheld.has(h.key)).map((h) => [h.key, weekly(h.points, week)]),
    );
  }, [data, sample.data, keys, week, withheld]);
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

/** The leagues whose best play the Mid-Season Invitational and Worlds, by their names. */
const TOP_LEAGUES = new Set(["LCK", "LPL", "LEC", "LCS", "LCP", "CBLOL"]);

/**
 * League's top leagues, by the keys of their groups: what its table opens on. The leagues under
 * them meet these too seldom for one table to say much of both. Undefined while on their way,
 * empty for a game without leagues.
 */
export function useTopLeagues(game: string): ReadonlySet<string> | undefined {
  const leagues = useLeagues(game);
  return useMemo(
    () =>
      leagues &&
      new Set(leagues.flatMap((g) => (TOP_LEAGUES.has(g.name?.trim() ?? "") ? [g.key] : []))),
    [leagues],
  );
}

/**
 * League's own leagues, by Kiming's strength (RATINGS.md §11.6), where the store keeps them.
 * Other games have none: their groups are the tiers of the events a team mostly plays, which say
 * nothing about where the best teams are (they play in several). Undefined while on its way.
 */
export function useLeagues(game: string): RatingGroup[] | undefined {
  const groups = useRatingGroups(game);
  return useMemo(
    () =>
      groups?.filter((g) => g.kind === "league").sort((x, y) => (x.rank ?? 99) - (y.rank ?? 99)),
    [groups],
  );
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
export function useGroupRatings(game: string, group: string | undefined): TableRated[] | undefined {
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
  return useMemo(() => markKept(data, withheld), [data, withheld]);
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

/** A team's season measured against its strength; undefined where none is kept, null on its way. */
export function useSeasonRating(team: string | undefined): SeasonRating | null | undefined {
  const stored = useQuery({
    ...convexQuery(api.ratings.season, { team: team ?? "" }),
    enabled: !!reader && !!team,
    retry: false,
  });
  const withheld = useWithheld();
  if (!team || withheld.has(team)) return undefined;
  return stored.isLoading ? null : (stored.data ?? undefined);
}
