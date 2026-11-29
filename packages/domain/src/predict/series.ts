/**
 * From the chance to win one map (or game) to the chance to win a series of them.
 *
 * Research: docs/research/RATINGS.md, section 4.2 ("Margin of victory through maps"). A series
 * is treated as a run of maps that are each won with the same chance, independently: a best of
 * three is won by the first side to two, so a side that wins 60% of maps wins 64.8% of best of
 * threes and 68.3% of best of fives. The backtest found this holds well enough for CS2, League
 * and Rocket League once the map chance comes from ratings worked out on maps (section 6).
 */

/** The chances of a series' three ends for the first side. */
export interface Outcome {
  win: number;
  draw: number;
  loss: number;
}

/** n choose k, exactly for the small numbers a series has. */
function choose(n: number, k: number): number {
  let out = 1;
  for (let i = 1; i <= k; i++) out = (out * (n - k + i)) / i;
  return out;
}

/**
 * The three ends of a best of `bestOf`, for a side that wins each map with chance `p`.
 *
 * Odd lengths are played until one side has a majority, so they cannot be drawn: the side wins
 * if it takes its n-th map while the other has fewer than n. Even lengths (a best of two in a
 * League group, a two-map Rocket League swiss game) are played out in full and drawn when the
 * maps are split.
 */
export function seriesOutcome(p: number, bestOf: number): Outcome {
  const q = 1 - p;
  const length = Math.max(1, Math.round(bestOf));
  if (length % 2 === 1) {
    const n = (length + 1) / 2;
    let win = 0;
    for (let k = 0; k < n; k++) win += choose(n - 1 + k, k) * p ** n * q ** k;
    return { win, draw: 0, loss: 1 - win };
  }
  let win = 0;
  let loss = 0;
  for (let k = 0; k <= length; k++) {
    const chance = choose(length, k) * p ** k * q ** (length - k);
    if (2 * k > length) win += chance;
    else if (2 * k < length) loss += chance;
  }
  return { win, draw: 1 - win - loss, loss };
}

/** The chance to win a series of `bestOf` maps, for a side that wins each map with chance `p`. */
export function seriesChance(p: number, bestOf: number): number {
  return seriesOutcome(p, bestOf).win;
}

/**
 * How many maps a series was played over, from its final score: a decided series of an odd
 * length ends when the winner has a majority, so 2–1 and 2–0 are both a best of three. A drawn
 * series was played out in full, so 1–1 is a best of two. A series one side won 1–0 is read as a
 * best of one; a forfeit of a longer series reads the same, which the store cannot tell apart.
 */
export function bestOfScore(score: readonly number[]): number {
  const [a = 0, b = 0] = score;
  if (a === b) return Math.max(1, a + b);
  return 2 * Math.max(a, b) - 1;
}
