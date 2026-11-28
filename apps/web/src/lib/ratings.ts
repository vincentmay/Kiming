import { RATED, type Rated } from "@bearing/domain/rating";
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
  const wanted = useMemo(() => [...new Set(ids)].sort(), [ids]);
  const stored = useQuery({
    ...convexQuery(api.ratings.of, { ids: wanted }),
    enabled: !!reader && wanted.length > 0,
  });
  const sample = useQuery({ ...sampleQuery, enabled: !reader && wanted.length > 0 });
  const list = reader ? stored.data : sample.data;
  const withheld = useWithheld();
  return useMemo(
    () =>
      new Map(
        (list ?? [])
          .filter((r) => wanted.includes(r.team) && !withheld.has(r.team))
          .map((r) => [r.team, r]),
      ),
    [list, wanted, withheld],
  );
}
