import type { GameResult } from "@bearing/domain";
import type { SideView } from "./side";

export type Dot =
  | { k: "won"; side: number; label: string }
  | { k: "shared"; label: string }
  | { k: "now"; label: string }
  | { k: "open" }
  /** A result kept back to watch later: hatched. */
  | { k: "later"; label: string }
  /** A space in the line: the half-time break in a Counter-Strike map. */
  | { k: "gap" };

export function gameDot(game: GameResult, index: number, sides: SideView[], unit: string): Dot {
  const label = `${unit} ${index + 1}`;
  if (game.status === "live") return { k: "now", label };
  if (game.status !== "finished" || game.winner === undefined) return { k: "open" };
  if (game.winner === "draw") return { k: "shared", label: `${label}, draw` };
  return { k: "won", side: game.winner, label: `${label}, ${sides[game.winner]?.name ?? ""}` };
}

/** The rounds of a Counter-Strike map from `from` up to `to`, with the one being played and those to come. */
export function roundDots(game: GameResult, sides: SideView[], from: number, to: number): Dot[] {
  const rounds = game.rounds ?? [];
  const live = game.status === "live";
  const dots: Dot[] = [];
  for (let i = from; i < to; i++) {
    const r = rounds[i];
    if (r)
      dots.push({
        k: "won",
        side: r.winner,
        label: `Round ${i + 1}, ${sides[r.winner]?.name ?? ""}`,
      });
    else if (live)
      dots.push(i === rounds.length ? { k: "now", label: `Round ${i + 1}` } : { k: "open" });
  }
  return dots;
}

/** How many rounds a map has room for: twenty-four, and six more for each overtime it reaches. */
export function roundSlots(game: GameResult): number {
  const played = (game.rounds?.length ?? 0) + (game.status === "live" ? 1 : 0);
  return Math.max(24, 24 + Math.ceil((played - 24) / 6) * 6);
}

/** Every round of a Counter-Strike map, twelve to a row. */
export function roundRows(game: GameResult, sides: SideView[]): Dot[][] {
  const rows: Dot[][] = [];
  for (let i = 0; i < roundSlots(game); i += 12) {
    const row = roundDots(game, sides, i, i + 12);
    if (row.length || i < 24) rows.push(row);
  }
  return rows;
}

/** One dot per round of a cup match, in the colour of the driver who won it. */
export function cupDots(game: GameResult | undefined, sides: SideView[]): Dot[] {
  const rounds = game?.cup?.rounds ?? [];
  const dots: Dot[] = rounds.map((order, i) => ({
    k: "won",
    side: order[0] ?? 0,
    label: `Round ${i + 1}, ${sides[order[0] ?? 0]?.name ?? ""}`,
  }));
  if (game?.status === "live") dots.push({ k: "now", label: `Round ${rounds.length + 1}` });
  return dots;
}
