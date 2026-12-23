/**
 * How the multi-view lays out its games: how many columns, and how wide each tile is. One game
 * fills the screen, a few share it so that all of them are in sight at once, many become a wall
 * to scroll.
 */

/** Between two tiles. */
export const GAP = 12;
/** A board's tile: the board, with a player's line over and under it, and one under that. */
const BOARD_EXTRA = 90;
/** A match's tile: a 16:9 screen, with the event's line under it. */
const MATCH_EXTRA = 46;

/**
 * A tile's width for a row's height. Where boards and matches share the wall, a row is as tall
 * as its tallest tile: a tile is as wide as the narrower of the two kinds would be.
 */
export function acrossOf(boards: number, matches: number): (height: number) => number {
  const board = (h: number) => h - BOARD_EXTRA;
  const match = (h: number) => ((h - MATCH_EXTRA) * 16) / 9;
  if (!matches) return board;
  if (!boards) return match;
  return (h) => Math.min(board(h), match(h));
}

/**
 * The columns that show every tile as large as it can be while all of them stay in sight, or,
 * where that would make them too small, as many columns as tiles of the smallest size fit.
 * `across` is a tile's width for its height.
 */
export function fit(
  n: number,
  width: number,
  height: number,
  across: (height: number) => number,
  least: number,
): { cols: number; size: number } {
  if (n <= 0 || width <= 0) return { cols: 1, size: width };
  let best = { cols: 1, size: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const w = (width - GAP * (cols - 1)) / cols;
    const h = (height - GAP * (rows - 1)) / rows;
    const size = Math.min(w, across(h));
    if (size > best.size) best = { cols, size };
  }
  if (best.size >= least) return best;
  const cols = Math.max(1, Math.floor((width + GAP) / (least + GAP)));
  return { cols, size: (width - GAP * (cols - 1)) / cols };
}
