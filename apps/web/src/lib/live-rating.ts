import type { LiveState } from "@bearing/domain/predict";
import { convexQuery } from "@convex-dev/react-query";
import { queryOptions, useQuery } from "@tanstack/react-query";
import type { FunctionReturnType } from "convex/server";
import { useMemo } from "react";
import { api } from "../../convex/_generated/api";
import { reader } from "./backend";

/**
 * Kiming's live chess ratings (docs/research/RATINGS-V2.md §8, `convex/chessLive.ts`): from the
 * store, or on the sample world from the sample's own, worked out by the same model.
 */

/** The live tables the Rankings show: a hundred places per control and the overall view. */
export type ChessLiveTop = NonNullable<FunctionReturnType<typeof api.chessLive.top>>;

const sampleQuery = queryOptions({
  queryKey: ["chess-live", "sample"],
  queryFn: async () => {
    const { sampleChessLive, SAMPLE_NOW } = await import("@bearing/domain/sample");
    const sample = sampleChessLive();
    // The sample's players are all in its world: the screens name them from there.
    return { top: { at: Date.parse(SAMPLE_NOW), ...sample.top, players: [] }, rows: sample.rows };
  },
  staleTime: Infinity,
});

/**
 * The live tables, read only by the screens that show them: undefined while on their way, null
 * where there are none (before the store's first daily job, or an older backend).
 */
export function useChessLiveTop(wanted: boolean): ChessLiveTop | null | undefined {
  const stored = useQuery({
    ...convexQuery(api.chessLive.top, {}),
    enabled: !!reader && wanted,
    retry: false,
  });
  const sample = useQuery({ ...sampleQuery, enabled: !reader && wanted });
  if (!wanted) return null;
  if (!reader) return sample.data?.top;
  if (stored.isError) return null;
  return stored.data;
}

/**
 * Some players' live states, by id: what a player's page and a game's chances read. `loading`
 * while they are on their way; a player without a row is simply missing.
 */
export function useChessLive(ids: (string | null | undefined)[]): {
  states: Map<string, LiveState>;
  loading: boolean;
} {
  const wanted = useMemo(() => [...new Set(ids.filter((id): id is string => !!id))].sort(), [ids]);
  const on = wanted.length > 0;
  const stored = useQuery({
    ...convexQuery(api.chessLive.of, { players: wanted }),
    enabled: !!reader && on,
    retry: false,
  });
  const sample = useQuery({ ...sampleQuery, enabled: !reader && on });
  const rows = reader ? stored.data : sample.data?.rows.filter((r) => wanted.includes(r.player));
  const states = useMemo(
    () => new Map((rows ?? []).map((r) => [r.player, ("lists" in r ? r.lists : {}) as LiveState])),
    [rows],
  );
  const loading = on && (reader ? stored.isPending && !stored.isError : sample.isPending);
  return { states, loading };
}
