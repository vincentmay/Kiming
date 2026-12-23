import { HISTORY_HOST } from "@bearing/domain/chess-history";
import type { StrengthPoint } from "@bearing/domain/predict";
import {
  type NowRow,
  type RatingsEras,
  type RatingsManifest,
  type RatingsTeams,
  type RatingsYear,
  type TeamEntry,
  type ThenRow,
  ratingsKeys,
  teamKeys,
} from "@bearing/domain/ratings-history";
import { convexQuery } from "@convex-dev/react-query";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { api } from "../../convex/_generated/api";
import { reader } from "./backend";
import { isRated } from "./ratings";

/**
 * Kiming's rating history (RATINGS-V2.md §9.3–9.4): every year before the store's recent weeks
 * from the files on R2 (`@bearing/domain/ratings-history`), the recent weeks from the store, and
 * a team's last ten series against what its rating said. Every file but a manifest is named by
 * its content and never changes, so each is asked for once and kept for the visit.
 *
 * On the sample world the same files are worked out in the browser from the sample's invented
 * years (`@bearing/domain/sample/rating-history`), unless `VITE_HISTORY_URL` names a server of
 * them (`history ratings-serve` of a sample build).
 */

const SERVED: string | undefined = import.meta.env.VITE_HISTORY_URL;
const HOST: string = SERVED || HISTORY_HOST;
/** The sample world reads files built in the browser unless a server of them is named. */
const BUILT_HERE = !reader && !SERVED;

const DAY = 24 * 60 * 60 * 1000;

class Missing extends Error {}

/** The sample's history of a game, worked out once, a moment after it is asked for. */
function sampleOf(game: string) {
  return import("@bearing/domain/sample/rating-history").then(
    (m) =>
      // Let the page draw its waiting state before the work begins.
      new Promise<ReturnType<typeof m.sampleRatingHistory>>((resolve) =>
        setTimeout(() => resolve(m.sampleRatingHistory(game)), 30),
      ),
  );
}

async function file<T>(game: string, key: string): Promise<T> {
  if (BUILT_HERE) {
    const body = (await sampleOf(game)).files.get(key);
    if (body === undefined) throw new Missing(key);
    return JSON.parse(body) as T;
  }
  const response = await fetch(`${HOST}/${key}`, { signal: AbortSignal.timeout(20_000) });
  if (response.status === 404) throw new Missing(key);
  if (!response.ok) throw new Error(`${key}: ${response.status}`);
  return (await response.json()) as T;
}

const FOREVER = { staleTime: Infinity, gcTime: 30 * 60_000, retry: 2 } as const;

/** A game's manifest; null where its files are not up (yet). */
export function useRatingsManifest(game: string | undefined) {
  const rated = !!game && isRated(game);
  const q = useQuery({
    queryKey: ["ratings-history", game, "manifest"],
    queryFn: () => file<RatingsManifest>(game!, ratingsKeys.manifest(game!)),
    enabled: rated,
    staleTime: 5 * 60_000,
    retry: (count, error) => !(error instanceof Missing) && count < 2,
  });
  if (!rated || q.error) return { manifest: null, loading: false };
  return { manifest: q.data ?? null, loading: q.isPending };
}

/** One point of a team's history as a chart draws it. */
export interface HistoryPoint extends StrengthPoint {
  /** The strengths' own rating and the player Elo's, where kept. */
  smoother?: number;
  elo?: number;
}

/** A team's peak: the best one-year average as known now, with its span (RATINGS-V2.md §7.3). */
export interface TeamPeak {
  from: number;
  to: number;
  rating: number;
}

export interface TeamRatingHistory {
  /** As known then, oldest first: the files' years and the store's recent weeks. */
  points: HistoryPoint[];
  /** As known now: month-ends, oldest first. */
  months: { at: number; rating: number; deviation: number; placed: boolean }[];
  peak?: TeamPeak;
  /** The first and last series the files know of. */
  first?: number;
  loading: boolean;
}

const thenPoint = ([d, rating, deviation, smoother, elo]: ThenRow): HistoryPoint => ({
  at: d * DAY,
  rating,
  deviation,
  smoother,
  ...(elo ? { elo } : {}),
});

/** The store's recent points of a team; on the sample world, the sample's. */
function useRecentWeeks(game: string | undefined, team: string | undefined): HistoryPoint[] {
  const stored = useQuery({
    ...convexQuery(api.ratings.history, { keys: team ? [team] : [] }),
    enabled: !!reader && !!team,
    retry: false,
  });
  const sample = useQuery({
    queryKey: ["ratings-history", game, "weeks"],
    queryFn: async () => (await sampleOf(game!)).weeks,
    enabled: !reader && !!game && !!team && isRated(game),
    ...FOREVER,
  });
  return useMemo(() => {
    if (reader) return (stored.data?.[0]?.points ?? []) as HistoryPoint[];
    return (sample.data?.get(team ?? "") ?? []).map((p) => ({
      at: p.at,
      rating: p.rating,
      deviation: p.deviation,
      smoother: p.smoother,
      ...(p.elo !== undefined && { elo: p.elo }),
    }));
  }, [stored.data, sample.data, team]);
}

/**
 * A team's whole history: every year of the files (the team's index shard, then its years'
 * shards) and the store's recent weeks after the files' last Monday.
 */
export function useTeamRatingHistory(
  game: string | undefined,
  team: string | undefined,
): TeamRatingHistory {
  const { manifest, loading } = useRatingsManifest(game);
  const keys = manifest && team ? teamKeys(manifest, team) : undefined;
  const index = useQuery({
    queryKey: ["ratings-history", game, "t", keys?.index],
    queryFn: () => file<RatingsTeams>(game!, keys!.index),
    enabled: !!keys,
    ...FOREVER,
  });
  const entry: TeamEntry | undefined = team ? index.data?.teams[team] : undefined;
  const years = useQueries({
    queries: (entry?.[3] ?? []).map((year) => {
      const key = keys?.year(year);
      return {
        queryKey: ["ratings-history", game, "y", key],
        queryFn: () => file<RatingsYear>(game!, key!),
        enabled: !!key,
        ...FOREVER,
      };
    }),
  });
  const recent = useRecentWeeks(game, team);
  const ready = years.every((y) => !y.isPending);
  // What changes when a year's file arrives: the list of queries itself is new every render.
  const stamp = years.map((y) => y.dataUpdatedAt).join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `stamp` stands for the years' data
  return useMemo(() => {
    const data = years.map((y) => y.data);
    const then: HistoryPoint[] = [];
    const now: NowRow[] = [];
    if (team && ready)
      for (const y of data) {
        for (const row of y?.asThen[team] ?? []) then.push(thenPoint(row));
        now.push(...(y?.asNow[team] ?? []));
      }
    then.sort((a, b) => a.at - b.at);
    now.sort((a, b) => a[0] - b[0]);
    // The store's weeks carry on from the files' last Monday.
    const through = manifest ? manifest.through * DAY : -Infinity;
    const points = [...then, ...recent.filter((p) => p.at > through)];
    const peak = entry?.[4];
    return {
      points,
      months: now.map(([d, rating, deviation, placed]) => ({
        at: d * DAY,
        rating,
        deviation,
        placed: placed === 1,
      })),
      ...(peak && { peak: { from: peak[0] * DAY, to: peak[1] * DAY, rating: peak[2] } }),
      ...(entry && { first: entry[1] * DAY }),
      loading: loading || (!!keys && index.isPending) || !ready,
    };
  }, [team, ready, stamp, recent, manifest, entry, loading, keys, index.isPending]);
}

/** A game's eras (RATINGS-V2.md §7.5); null where its files are not up. */
export function useEras(game: string | undefined): {
  eras: RatingsEras | null;
  manifest: RatingsManifest | null;
  loading: boolean;
} {
  const { manifest, loading } = useRatingsManifest(game);
  const q = useQuery({
    queryKey: ["ratings-history", game, "eras", manifest?.eras],
    queryFn: () => file<RatingsEras>(game!, ratingsKeys.eras(game!, manifest!.eras)),
    enabled: !!manifest,
    ...FOREVER,
  });
  return {
    eras: q.data ?? null,
    manifest,
    loading: loading || (!!manifest && q.isPending),
  };
}

/** One of a team's last series against what its rating said before it. */
export interface RecentSeries {
  at: number;
  opponent: string;
  /** 1 won, 0 lost, 0.5 drawn. */
  won: number;
  /** The chance it was given. */
  p: number;
}

/** A team's last ten series against its rating (RATINGS-V2.md §7.2); empty where none is kept. */
export function useRecentSeries(game: string | undefined, team: string | undefined) {
  const stored = useQuery({
    ...convexQuery(api.ratings.recent, { team: team ?? "" }),
    enabled: !!reader && !!team,
    retry: false,
  });
  const sample = useQuery({
    queryKey: ["ratings-history", game, "recent"],
    queryFn: async () => (await sampleOf(game!)).recent,
    enabled: !reader && !!game && !!team && isRated(game),
    ...FOREVER,
  });
  const list: RecentSeries[] | undefined = reader
    ? (stored.data ?? undefined)
    : sample.data?.get(team ?? "");
  return list ?? [];
}

/** On the sample world, a team's season against its rating, as the store keeps it; null on its way. */
export function useSampleSeason(game: string | undefined, team: string | undefined) {
  const sample = useQuery({
    queryKey: ["ratings-history", game, "seasons"],
    queryFn: async () => (await sampleOf(game!)).seasons,
    enabled: !reader && !!game && !!team && isRated(game),
    ...FOREVER,
  });
  return sample.isLoading ? null : sample.data?.get(team ?? "");
}

/** Whether the history is worked out in the browser (the sample world). */
export const historyBuiltHere = BUILT_HERE;
