/**
 * How a team's season went, measured against Kiming's strengths (RATINGS.md §9).
 *
 * - Strength of schedule: the average strength of the opponents faced (as they stood before
 *   each series), the usual measure in sports ratings (Massey 1997; Sagarin).
 * - Against expectation: series won less the sum of the chances the team was given. With it,
 *   how far that may stray by chance alone (the square root of Σ p(1 − p), the spread of a sum
 *   of independent wins): a surplus within about two of these is luck as much as anything.
 *   The study found that a team's recent surplus does not foretell its next results once its
 *   strength is known (§9.2), so this describes a season; it does not predict one.
 * - Peak and change: from the strength over time (`historyOf`), as it was known each week.
 *
 * Nothing here reads or writes anything.
 */

import type { StrengthPoint } from "./strength.ts";

/** One series of the team's season, with what was known before it. */
export interface SeasonSeries {
  at: number;
  /** Whether the team won; absent for a draw, which counts half. */
  won?: boolean;
  /** What the team was expected to score, as forecast before the series: its chance to win and half its chance of a draw, as a draw counts half in `won`. */
  chance: number;
  /** The opponent's strength before the series, on the familiar scale. */
  opponent: number;
}

export interface SeasonSummary {
  played: number;
  won: number;
  /** Wins the forecasts added up to. */
  expected: number;
  /** Won less expected: above 0 the team did better than its strength said. */
  surplus: number;
  /** How far `surplus` may stray by chance alone (one standard deviation). */
  noise: number;
  /** Whether the surplus is more than chance alone would often give (beyond two `noise`). */
  notable: boolean;
  /** The average strength of the opponents faced. */
  schedule: number;
  /** The highest strength the team held in the season, and when; from its history. */
  peak?: StrengthPoint;
  /** Strength at the season's first point and its last. */
  start?: StrengthPoint;
  end?: StrengthPoint;
}

/** A team's season from its series and, where given, its strength over the season. */
export function seasonOf(
  series: readonly SeasonSeries[],
  history: readonly StrengthPoint[] = [],
): SeasonSummary {
  let won = 0;
  let expected = 0;
  let variance = 0;
  let schedule = 0;
  for (const s of series) {
    won += s.won === undefined ? 0.5 : s.won ? 1 : 0;
    expected += s.chance;
    variance += s.chance * (1 - s.chance);
    schedule += s.opponent;
  }
  const played = series.length;
  const noise = Math.sqrt(variance);
  const surplus = won - expected;
  const points = [...history].sort((x, y) => x.at - y.at);
  const peak = points.reduce<StrengthPoint | undefined>(
    (best, p) => (!best || p.rating > best.rating ? p : best),
    undefined,
  );
  return {
    played,
    won,
    expected,
    surplus,
    noise,
    notable: played > 0 && Math.abs(surplus) > 2 * noise,
    schedule: played ? schedule / played : NaN,
    peak,
    start: points[0],
    end: points.at(-1),
  };
}
