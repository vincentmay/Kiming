/**
 * Scoring Kiming's chances as matches are played: each chance kept as it stood when its match
 * began, scored once the result is in, and added up per game and week.
 *
 * Research: docs/research/RATINGS.md, §2.7 and §3.3. The measures are the study's, so that what
 * is seen live can be read against the backtest:
 *
 * - Team games are scored on the two ends of a series (§3.2): a drawn series is kept but not
 *   scored, and where a draw was possible the chance of a win is read among the decided ends.
 *   Log-loss is −ln of the chance given to the winner (a coin scores 0.693), the Brier score
 *   (p − y)² (a coin scores 0.25), and accuracy the share won by the favourite.
 * - Chess is scored on all three ends (§8.2): log-loss −ln of the chance given to what happened,
 *   the Brier score summed over win, draw and loss, and accuracy the share of games whose most
 *   likely end was the one that happened.
 *
 * A tie for the favourite counts half. Uncertainty is a 95% interval: the wider of the one for
 * independent matches and the one that treats each week as a block (matches of one week share
 * events and patches, so they are not quite independent; the study resampled weeks, §3.3).
 */

import type { Outcome } from "./series.ts";

export type End = "win" | "draw" | "loss";
/** "series": a team game, two ends scored. "game": a game of chess, three ends. */
export type Scoring = "series" | "game";

export const scoringOf = (game: string): Scoring => (game === "chess" ? "game" : "series");

/** One chance against what happened. */
export interface Score {
  logLoss: number;
  brier: number;
  /** 1 where the favourite won (or the most likely end happened), ½ for a tie, else 0. */
  hit: number;
}

/** No chance is ever quite 0; a floor keeps one wrong certainty from being infinitely bad. */
const FLOOR = 1e-6;
const ENDS: readonly End[] = ["win", "draw", "loss"];

/** A team game's chance that the first side wins, among the series that are decided. */
function decided(c: Outcome): number {
  const both = c.win + c.loss;
  return both > 0 ? c.win / both : 0.5;
}

/** How a chance scores against what happened; undefined for a drawn series, which is not scored. */
export function scoreOf(c: Outcome, end: End, scoring: Scoring): Score | undefined {
  if (scoring === "series") {
    if (end === "draw") return undefined;
    const p = decided(c);
    const y = end === "win" ? 1 : 0;
    return {
      logLoss: -Math.log(Math.max(FLOOR, y ? p : 1 - p)),
      brier: (p - y) ** 2,
      hit: p === 0.5 ? 0.5 : p > 0.5 === (y === 1) ? 1 : 0,
    };
  }
  const top = Math.max(c.win, c.draw, c.loss);
  const likeliest = ENDS.filter((e) => c[e] >= top - 1e-12);
  return {
    logLoss: -Math.log(Math.max(FLOOR, c[end])),
    brier: ENDS.reduce((s, e) => s + (c[e] - (e === end ? 1 : 0)) ** 2, 0),
    hit: likeliest.includes(end) ? 1 / likeliest.length : 0,
  };
}

/** Calibration bins: tenths of the chance said, 0–10% up to 90–100%. */
export const BINS = 10;
export const binOf = (said: number) => Math.max(0, Math.min(BINS - 1, Math.floor(said * BINS)));

/**
 * What one chance adds to the calibration, as (chance said, happened) pairs. A team game adds
 * its favourite's chance and whether the favourite won (so only the bins from 50% up fill);
 * a game of chess adds each of its three ends.
 */
export function pointsOf(c: Outcome, end: End, scoring: Scoring): { said: number; seen: number }[] {
  if (scoring === "series") {
    if (end === "draw") return [];
    const p = decided(c);
    const y = end === "win" ? 1 : 0;
    return [{ said: Math.max(p, 1 - p), seen: p === 0.5 ? 0.5 : p > 0.5 ? y : 1 - y }];
  }
  return ENDS.map((e) => ({ said: c[e], seen: e === end ? 1 : 0 }));
}

/** One calibration bin: how many chances fell in it, and the sums of what was said and seen. */
export interface Bin {
  n: number;
  said: number;
  seen: number;
}

/**
 * Running sums of the scores of one game's chances (in the store, one week's). Everything the
 * scorecard shows is worked out from these, so that no chance is read again once it is added.
 */
export interface Sums {
  /** Chances scored. */
  n: number;
  logLoss: number;
  logLoss2: number;
  brier: number;
  brier2: number;
  hits: number;
  hits2: number;
  /** The same of the baseline's chances, for the very same matches. */
  baseLogLoss: number;
  baseBrier: number;
  baseHits: number;
  /** Σ (baseline − Kiming)² of log-loss and Brier: the spread of the paired differences. */
  gainLogLoss2: number;
  gainBrier2: number;
  /** Drawn series: settled, but not scored. */
  unscored: number;
  /** When the earliest chance added was kept, in milliseconds; 0 while there is none. */
  first: number;
  bins: Bin[];
}

export function emptySums(): Sums {
  return {
    n: 0,
    logLoss: 0,
    logLoss2: 0,
    brier: 0,
    brier2: 0,
    hits: 0,
    hits2: 0,
    baseLogLoss: 0,
    baseBrier: 0,
    baseHits: 0,
    gainLogLoss2: 0,
    gainBrier2: 0,
    unscored: 0,
    first: 0,
    bins: Array.from({ length: BINS }, () => ({ n: 0, said: 0, seen: 0 })),
  };
}

/** The sums with one settled chance more. `model` undefined: a drawn series, counted apart. */
export function addTo(
  sums: Sums,
  settled: {
    model: Score | undefined;
    base: Score | undefined;
    points: { said: number; seen: number }[];
    keptAt: number;
  },
): Sums {
  const first = sums.first ? Math.min(sums.first, settled.keptAt) : settled.keptAt;
  const { model, base } = settled;
  if (!model || !base) return { ...sums, unscored: sums.unscored + 1, first };
  const bins = sums.bins.map((b) => ({ ...b }));
  for (const p of settled.points) {
    const b = bins[binOf(p.said)]!;
    b.n += 1;
    b.said += p.said;
    b.seen += p.seen;
  }
  return {
    n: sums.n + 1,
    logLoss: sums.logLoss + model.logLoss,
    logLoss2: sums.logLoss2 + model.logLoss ** 2,
    brier: sums.brier + model.brier,
    brier2: sums.brier2 + model.brier ** 2,
    hits: sums.hits + model.hit,
    hits2: sums.hits2 + model.hit ** 2,
    baseLogLoss: sums.baseLogLoss + base.logLoss,
    baseBrier: sums.baseBrier + base.brier,
    baseHits: sums.baseHits + base.hit,
    gainLogLoss2: sums.gainLogLoss2 + (base.logLoss - model.logLoss) ** 2,
    gainBrier2: sums.gainBrier2 + (base.brier - model.brier) ** 2,
    unscored: sums.unscored,
    first,
    bins,
  };
}

// ---------------------------------------------------------------------------------------------
// The scorecard

/** Below this many scored matches no figure is given: only how many there are so far. */
export const MIN_SCORED = 30;
/** The calibration chart is drawn from this many scored matches on. */
export const MIN_CHART = 100;
/** A bin of the chart is drawn only with this many chances in it. */
export const MIN_BIN = 20;

const Z = 1.96;

/** A mean and the half-width of its 95% interval. */
export interface Estimate {
  mean: number;
  half: number;
}

/** One bin as the chart draws it: the mean chance said, how often it happened, and its 95% interval. */
export interface BinSummary {
  n: number;
  said: number;
  seen: number;
  low: number;
  high: number;
}

export interface Summary {
  n: number;
  unscored: number;
  /** Weeks with a scored match. */
  weeks: number;
  /** When the earliest chance was kept; 0 while there is none. */
  since: number;
  logLoss: Estimate;
  brier: Estimate;
  accuracy: Estimate;
  /** The baseline's own figures on the same matches. */
  base: { logLoss: number; brier: number; accuracy: number };
  /** How much lower Kiming's log-loss and Brier score are than the baseline's: above 0 is better. */
  gainLogLoss: Estimate;
  gainBrier: Estimate;
  bins: BinSummary[];
}

/**
 * The standard error of a mean, from per-week sums: the wider of the one for independent
 * matches and the one with weeks as blocks (a cluster-robust variance with the usual
 * small-sample factor). With fewer than two matches there is no spread to tell.
 */
function estimate(
  weeks: readonly { n: number; sum: number }[],
  squares: number,
  n: number,
): Estimate {
  const total = weeks.reduce((s, w) => s + w.sum, 0);
  if (!n) return { mean: 0, half: 0 };
  const mean = total / n;
  if (n < 2) return { mean, half: 0 };
  const independent = Math.max(0, squares - n * mean * mean) / (n * (n - 1));
  const used = weeks.filter((w) => w.n > 0);
  const g = used.length;
  const blocks =
    g >= 2
      ? ((g / (g - 1)) * used.reduce((s, w) => s + (w.sum - w.n * mean) ** 2, 0)) / (n * n)
      : 0;
  return { mean, half: Z * Math.sqrt(Math.max(independent, blocks)) };
}

/** Wilson's interval for a share `seen` of `n`: sound near 0% and 100%, where the plain one is not. */
export function wilson(seen: number, n: number): { low: number; high: number } {
  if (!n) return { low: 0, high: 1 };
  const p = seen / n;
  const z2 = Z * Z;
  const centre = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half = (Z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  return { low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

/** Every week's sums of one game (or several) put together into what the scorecard shows. */
export function summarize(weeks: readonly Sums[]): Summary {
  const sum = (f: (s: Sums) => number) => weeks.reduce((t, s) => t + f(s), 0);
  const n = sum((s) => s.n);
  const per = (f: (s: Sums) => number) => weeks.map((s) => ({ n: s.n, sum: f(s) }));
  const firsts = weeks.map((s) => s.first).filter((t) => t > 0);
  const bins = Array.from({ length: BINS }, (_, i) => {
    const b = weeks.reduce(
      (t, s) => {
        const one = s.bins[i];
        return one ? { n: t.n + one.n, said: t.said + one.said, seen: t.seen + one.seen } : t;
      },
      { n: 0, said: 0, seen: 0 },
    );
    const { low, high } = wilson(b.seen, b.n);
    return {
      n: b.n,
      said: b.n ? b.said / b.n : 0,
      seen: b.n ? b.seen / b.n : 0,
      low,
      high,
    };
  });
  return {
    n,
    unscored: sum((s) => s.unscored),
    weeks: weeks.filter((s) => s.n > 0).length,
    since: firsts.length ? Math.min(...firsts) : 0,
    logLoss: estimate(
      per((s) => s.logLoss),
      sum((s) => s.logLoss2),
      n,
    ),
    brier: estimate(
      per((s) => s.brier),
      sum((s) => s.brier2),
      n,
    ),
    accuracy: estimate(
      per((s) => s.hits),
      sum((s) => s.hits2),
      n,
    ),
    base: {
      logLoss: n ? sum((s) => s.baseLogLoss) / n : 0,
      brier: n ? sum((s) => s.baseBrier) / n : 0,
      accuracy: n ? sum((s) => s.baseHits) / n : 0,
    },
    gainLogLoss: estimate(
      per((s) => s.baseLogLoss - s.logLoss),
      sum((s) => s.gainLogLoss2),
      n,
    ),
    gainBrier: estimate(
      per((s) => s.baseBrier - s.brier),
      sum((s) => s.gainBrier2),
      n,
    ),
    bins,
  };
}

// ---------------------------------------------------------------------------------------------
// The calibration slope (RATINGS-V2.md §2.3, §11.1)

/** A chance said for the first side and whether it won: 1 a win, 0 a loss (draws left out). */
export interface Said {
  p: number;
  y: 0 | 1;
}

/** A calibration slope with its 95% interval: 1 is calibrated, below 1 too sure, above too shy. */
export interface Slope {
  n: number;
  slope: number;
  low: number;
  high: number;
}

/**
 * The calibration slope of a set of chances (Cox 1958): b of the logistic regression of what
 * happened on the log-odds of what was said, logit P(y = 1) = a + b · logit(p), fitted by
 * Newton's method, with its interval from the curvature at the fit. Undefined for fewer than
 * `MIN_SCORED` chances or where the fit does not settle (every chance on one side).
 */
export function calibrationSlope(said: readonly Said[]): Slope | undefined {
  if (said.length < MIN_SCORED) return undefined;
  const xs = said.map(({ p }) => {
    const q = Math.min(1 - 1e-9, Math.max(1e-9, p));
    return Math.log(q / (1 - q));
  });
  let a = 0;
  let b = 1;
  let info = [0, 0, 0];
  for (let step = 0; step < 50; step++) {
    let ga = 0;
    let gb = 0;
    let haa = 0;
    let hab = 0;
    let hbb = 0;
    for (let i = 0; i < said.length; i++) {
      const x = xs[i]!;
      const m = 1 / (1 + Math.exp(-(a + b * x)));
      const r = said[i]!.y - m;
      const w = m * (1 - m);
      ga += r;
      gb += r * x;
      haa += w;
      hab += w * x;
      hbb += w * x * x;
    }
    const det = haa * hbb - hab * hab;
    if (!(det > 0)) return undefined;
    const da = (hbb * ga - hab * gb) / det;
    const db = (haa * gb - hab * ga) / det;
    a += da;
    b += db;
    info = [haa, hab, hbb];
    if (Math.abs(da) + Math.abs(db) < 1e-10) break;
  }
  const [haa, hab, hbb] = info as [number, number, number];
  const se = Math.sqrt(haa / (haa * hbb - hab * hab));
  if (!Number.isFinite(b) || !Number.isFinite(se)) return undefined;
  return { n: said.length, slope: b, low: b - 1.96 * se, high: b + 1.96 * se };
}
