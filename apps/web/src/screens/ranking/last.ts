import { useState } from "react";
import { useGame } from "~/parts/game-picks";
import { useBoard } from "~/view/board";
import { keep, keptJson } from "~/viewer/device";
import { rankedGames } from "~/view/ranking/systems";
import type { SystemId } from "~/view/ranking/system";

const LAST = "bearing.ranking.v1";

/** The ranking last looked at on this device, and the table last chosen for each game. */
interface LastRanking {
  game?: string;
  by?: Record<string, SystemId>;
}

export function lastRanking(): LastRanking {
  return (keptJson(LAST) as LastRanking | null) ?? {};
}

export function keepRanking(next: LastRanking): void {
  const had = lastRanking();
  keep(LAST, JSON.stringify({ ...had, ...next, by: { ...had.by, ...next.by } }));
}

/**
 * The game the Rankings tab opens on: the one last looked at there, the one picked on Live, else
 * the first of My games.
 */
export function useFirstRanking(): string | undefined {
  const { atlas } = useBoard();
  const [picked] = useGame();
  const games = rankedGames(atlas);
  const mine = atlas.world.follows.filter((f) => f.kind === "discipline").map((f) => f.id);
  const [last] = useState(() => lastRanking().game);
  return (
    games.find((g) => g === last) ??
    games.find((g) => g === picked) ??
    games.find((g) => mine.includes(g)) ??
    games[0]
  );
}
