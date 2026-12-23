import { seriesScore } from "@bearing/domain";
import type { MatchView } from "~/view/match";

/**
 * How far ahead the first side is, from -1 to 1: the series first, then the game being played.
 * It decides how much of the card's sky each side's colour takes.
 */
export function leadOf(view: MatchView): number {
  const { match, game } = view;
  if (view.solo || view.sides.length !== 2) return 0;
  const series = seriesScore(match);
  const need = Math.max(1, Math.ceil(match.bestOf / 2));
  let lead = ((series[0] ?? 0) - (series[1] ?? 0)) / need;
  const [a, b] = game?.scores ?? [];
  if (a !== undefined && b !== undefined && a + b > 0) {
    // A map to thirteen, a game of goals, a fight in kills: how far apart they are in it.
    const most = view.discipline.id === "cs2" ? 13 : Math.max(a, b, 4);
    lead += ((a - b) / most) * 0.5;
  }
  return Math.max(-1, Math.min(1, lead));
}
