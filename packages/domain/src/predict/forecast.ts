/**
 * A chance before a series, from two strengths and how unsure each is.
 *
 * Research: docs/research/RATINGS.md, §4.2 (maps and series) and §5 (when to show a chance).
 * The chance to win one map follows the logistic curve of the difference in strength; since
 * neither strength is known exactly, that chance is averaged over every difference the two
 * uncertainties allow, and only then carried through the series' length (`series.ts`). The
 * backtest found the result calibrated even for teams Kiming knows little about (§5.1), so a
 * chance can be shown for every series, marked as rough where `firm` is false.
 */

import { seriesOutcome } from "./series.ts";

/** Between the familiar scale (1500 in the middle) and the logistic one: Glicko-2's constant. */
export const SCALE = 173.7178;

const DAY = 24 * 60 * 60 * 1000;

/** An event's tier as the results keep it, in lower case: "s" is the top, "d" the bottom. */
export type Tier = "s" | "a" | "b" | "c" | "d";
export const TIERS: readonly Tier[] = ["s", "a", "b", "c", "d"];
export const tierOf = (tier?: string): Tier | undefined =>
  TIERS.find((t) => t === tier?.toLowerCase());

/** A strength on the familiar scale and how far off it may be (one standard deviation). */
export interface RatingLike {
  rating: number;
  deviation: number;
}

/** §5: below this spread (`Forecast.spread`, in points) a chance is shown plainly. */
export const FIRM = 160;
/**
 * §5: from this spread on, the backtest found the chances no longer calibrated (the favourite
 * won less often than said), so no chance is shown: "too little known".
 */
export const UNKNOWN = 280;
/** §5: a side not seen for this long makes a chance rough, whatever its deviation. */
export const RECENT = 180 * DAY;
/**
 * RATINGS-V2.md §4.12: how far a side may have moved since the maps its strength is read from,
 * in points, a side. A deviation says how sure the fit is of a strength as the maps show it; the
 * fit holds each strength still over them, so a chance adds what a strength drifts by before the
 * series (the process noise of a state-space model: Glickman 1999's c, TrueSkill's τ). Chosen on
 * 2022–2024 (`spread.ts drift`); not part of a strength's deviation.
 */
export const DRIFT = 50;

/** A chance worked out before a series. */
export interface Forecast {
  /** The first side's chance to win the series, and the second's. */
  win: number;
  loss: number;
  /** The chance of a draw, for a series of an even length. */
  draw: number;
  /** The first side's chance to win one map. */
  map: number;
  /**
   * How unsure the gap between the two is, in points: both sides' deviations together and, from
   * the strengths, each side's drift (`DRIFT`, RATINGS-V2.md §4.12). The lower, the surer.
   */
  spread: number;
  /** Whether the chance is sure enough to show plainly; otherwise it is shown as rough. */
  firm: boolean;
  /** Whether a chance should be shown at all: false where too little is known (`UNKNOWN`). */
  shown: boolean;
}

/**
 * Points and weights for an average over a standard normal: Simpson's rule on ±6 deviations,
 * exact to well under a tenth of a percentage point for every chance asked of it here.
 */
const NODES = (() => {
  const n = 48;
  const h = 12 / n;
  const out: { z: number; w: number }[] = [];
  let total = 0;
  for (let i = 0; i <= n; i++) {
    const z = -6 + i * h;
    const simpson = i === 0 || i === n ? 1 : i % 2 ? 4 : 2;
    const w = (simpson * Math.exp((-z * z) / 2) * h) / 3;
    out.push({ z, w });
    total += w;
  }
  return out.map(({ z, w }) => ({ z, w: w / total }));
})();

/**
 * The average of `f` over the difference in strength between two sides: a normal with the
 * difference of the ratings as its middle and both deviations in its spread. `f` takes the
 * chance to win one map at a given true difference.
 */
export function overStrength(
  a: RatingLike,
  b: RatingLike,
  f: (pMap: number) => number,
  /** How unsure the difference is, in points, where known; else both deviations together. */
  gap = Math.hypot(a.deviation, b.deviation),
): number {
  const mean = (a.rating - b.rating) / SCALE;
  const spread = gap / SCALE;
  let out = 0;
  for (const { z, w } of NODES) out += w * f(1 / (1 + Math.exp(-(mean + spread * z))));
  return out;
}

/**
 * The chance before a series of `bestOf` maps. `away` is how long ago each side last played,
 * in milliseconds; a side away longer than `recent` makes the chance rough. With `unit`
 * "series", the strengths are taken to be of whole series and `bestOf` is not used (the
 * Glicko-2 ratings of `rating.ts` are of that kind).
 */
export function forecastOf(
  a: RatingLike,
  b: RatingLike,
  bestOf: number,
  {
    unit = "map",
    firm = FIRM,
    recent = RECENT,
    spread = Math.hypot(a.deviation, b.deviation),
  }: {
    unit?: "map" | "series";
    firm?: number;
    recent?: number;
    /**
     * How unsure the difference between the two is, in points, where the caller knows it
     * (`Strengths.forecast`: parts both sides carry cancel); else both deviations together.
     */
    spread?: number;
  } = {},
  away?: { a: number; b: number },
): Forecast {
  const length = unit === "map" ? Math.max(1, Math.round(bestOf)) : 1;
  const win = overStrength(a, b, (p) => seriesOutcome(p, length).win, spread);
  const draw = length % 2 ? 0 : overStrength(a, b, (p) => seriesOutcome(p, length).draw, spread);
  const map = overStrength(a, b, (p) => p, spread);
  const isRecent = !away || Math.max(away.a, away.b) <= recent;
  return {
    win,
    draw,
    loss: 1 - win - draw,
    map,
    spread,
    firm: spread < firm && isRecent,
    shown: spread < UNKNOWN,
  };
}
