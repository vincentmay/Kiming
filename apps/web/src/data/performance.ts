import type { Atlas, Player } from "@bearing/domain";
import type { MeasureResult, PerfGame, PerfLevel } from "@bearing/domain/performance";
import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../convex/_generated/api";
import { reader } from "./backend";

/**
 * A League or Dota 2 player's "How they played" (PLAYER-RATINGS.md §7.2): the store's row
 * (`performance.of`, worked out once a day), or without a backend the sample's, worked out in the
 * browser from made-up maps (`@bearing/domain/sample/performance`). Undefined for every other
 * game, while it is on its way, and where there is none. A store that does not have it yet
 * answers with an error, which here is the same as having none.
 */
export interface Performance {
  game: PerfGame;
  role: number;
  level: PerfLevel;
  maps: number;
  total: number;
  pool: number;
  measures: MeasureResult[];
}

export const isPerfGame = (game: string | undefined): game is PerfGame =>
  game === "lol" || game === "dota2";

export function usePerformance(atlas: Atlas, player: Player | undefined): Performance | undefined {
  const game = player?.discipline;
  const asked = !!player && isPerfGame(game);
  const stored = useQuery({
    ...convexQuery(api.performance.of, {
      player: player?.id ?? "",
      game: isPerfGame(game) ? game : "lol",
      handle: player?.handle,
    }),
    enabled: !!reader && asked,
    retry: false,
  });
  const sample = useQuery({
    queryKey: ["performance", "sample", player?.id ?? "", game ?? ""],
    queryFn: async () => {
      const { samplePerformance } = await import("@bearing/domain/sample/performance");
      return samplePerformance(atlas.world, player!.id, game!) ?? null;
    },
    enabled: !reader && asked,
    staleTime: Infinity,
  });
  if (!asked) return undefined;
  return (reader ? stored.data : sample.data) ?? undefined;
}
