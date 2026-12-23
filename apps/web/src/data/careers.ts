import {
  Atlas,
  type CareerEvent,
  type CareerSpan,
  type Competitor,
  type DisciplineId,
} from "@bearing/domain";
import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { api } from "../../convex/_generated/api";
import { reader } from "./backend";

/**
 * A League player's whole career as Leaguepedia has it (`rosters.career`). It is newer than some
 * copies of the store: a store that does not have it yet answers with an error, which here is the
 * same as having nothing, so that a page never breaks over a part it can do without. Nothing is
 * asked twice.
 */

/** The teams a career names that the world does not have yet, put in for their marks and links. */
function withPeople(atlas: Atlas, competitors: Competitor[]): Atlas {
  const missing = competitors.filter((c) => !atlas.competitor(c.id));
  if (!missing.length) return atlas;
  return new Atlas({ ...atlas.world, competitors: [...atlas.world.competitors, ...missing] });
}

export interface LeagueCareer {
  /** The player's page on Leaguepedia, for the credit. */
  page: string;
  spans: CareerSpan[];
  events: CareerEvent[];
  /** The world with the career's teams in it. */
  atlas: Atlas;
}

/**
 * A League player's career from Leaguepedia, where the store has asked for it. Undefined for
 * every other game, while it is on its way, where the store has none, and where the store
 * cannot answer at all.
 */
export function useLeagueCareer(
  atlas: Atlas,
  player: string | undefined,
  game: DisciplineId | undefined,
): { career?: LeagueCareer; loading: boolean } {
  const asked = !!reader && !!player && game === "lol";
  const stored = useQuery({
    ...convexQuery(api.rosters.career, { player: player ?? "" }),
    enabled: asked,
    retry: false,
  });
  const data = stored.data;
  return useMemo(() => {
    if (!data || !data.events.length) return { loading: asked && stored.isPending };
    return {
      career: {
        page: data.page,
        spans: data.spans,
        events: data.events,
        atlas: withPeople(atlas, data.competitors),
      },
      loading: false,
    };
  }, [data, atlas, asked, stored.isPending]);
}
