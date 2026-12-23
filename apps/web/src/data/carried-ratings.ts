import { useMemo } from "react";
import type { Atlas } from "@bearing/domain";
import { isRated, useRatings } from "./ratings";

const NONE: string[] = [];

/** The ids somebody else's ranking of a game lists its teams under, where Kiming rates them too. */
function theirIds(atlas: Atlas, game: string): string[] {
  if (!isRated(game)) return NONE;
  const theirs = atlas.world.rankings.find((r) => r.discipline === game);
  return theirs?.entries.flatMap((e) => e.competitorId || []).slice(0, 60) ?? NONE;
}

/**
 * The teams somebody else's ranking lists under an id that carries on as another at Kiming
 * (Valve's BetBoom, now BB Team): by that id, the team they are now.
 */
export function useCarried(
  atlas: Atlas,
  game: string,
  wanted = true,
): (id: string) => string | undefined {
  const ids = useMemo(() => (wanted ? theirIds(atlas, game) : NONE), [atlas, game, wanted]);
  const ratings = useRatings(ids);
  return (id) => ratings.get(id)?.into?.team;
}
