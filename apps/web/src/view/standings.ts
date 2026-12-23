import { type Match, winnerOf } from "@bearing/domain";

/** What a board brought each side: a point for a win, half each for a draw; undefined while open. */
export function boardPoints(match: Match): [number, number] | undefined {
  if (match.status !== "finished") return undefined;
  const won = winnerOf(match);
  if (won === "draw") return [0.5, 0.5];
  if (won === 0) return [1, 0];
  if (won === 1) return [0, 1];
  return undefined;
}

/**
 * The boards of a round that are another of its boards listed again, as a broadcast begun anew
 * does: the same two with the same colours are one game, the one that has a result. Two games
 * of one pairing swap the colours.
 */
export function repeated(matches: Match[]): Match[] {
  const pairing = (m: Match) => m.sides.map((s) => s.competitorId ?? m.id).join("|");
  const kept = new Map<string, Match>();
  for (const m of matches) {
    const had = kept.get(pairing(m));
    if (!had || (!boardPoints(had) && boardPoints(m))) kept.set(pairing(m), m);
  }
  return matches.filter((m) => kept.get(pairing(m)) !== m);
}
