/**
 * How forecasts are scored (docs/research/RATINGS.md, §3.3). Fixed before any model was run.
 *
 * - Log-loss: −ln of the chance given to what happened; lower is better. A coin toss scores
 *   ln 2 = 0.693. The primary measure: it is a proper scoring rule and punishes confident
 *   mistakes hardest (Gneiting & Raftery 2007).
 * - Brier: squared gap between chance and outcome; lower is better, 0.25 for a coin toss.
 * - Accuracy: share of series the favourite won; an even forecast counts half.
 * - ECE: expected calibration error, the average gap between the forecast and the observed rate
 *   over ten equal-width bins of the favourite's chance, weighted by the bin's size.
 * - Differences between two models are judged by a paired block bootstrap over calendar weeks
 *   (results within a week share events and so are not independent), 2,000 resamples, 95%
 *   percentile interval.
 */

export interface Scored {
  /** The chance given to the first side; `y` 1 if it won, 0 if it lost. */
  p: number;
  y: number;
  /** Week index, for the bootstrap's blocks. */
  week: number;
}

const EPS = 1e-9;

export function logLoss(p: number, y: number): number {
  const q = Math.min(1 - EPS, Math.max(EPS, y ? p : 1 - p));
  return -Math.log(q);
}

export interface Summary {
  n: number;
  logLoss: number;
  brier: number;
  accuracy: number;
  ece: number;
}

export function summarize(rows: readonly Scored[]): Summary {
  const n = rows.length;
  if (!n) return { n: 0, logLoss: NaN, brier: NaN, accuracy: NaN, ece: NaN };
  let ll = 0;
  let brier = 0;
  let acc = 0;
  for (const { p, y } of rows) {
    ll += logLoss(p, y);
    brier += (p - y) ** 2;
    acc += p === 0.5 ? 0.5 : p > 0.5 === (y === 1) ? 1 : 0;
  }
  return { n, logLoss: ll / n, brier: brier / n, accuracy: acc / n, ece: ece(rows) };
}

/** Bins of the favourite's chance: 50–55%, 55–60% … 95–100%. */
export function reliability(rows: readonly Scored[], width = 0.05) {
  const bins = new Map<number, { n: number; said: number; won: number }>();
  for (const { p, y } of rows) {
    const fav = p >= 0.5 ? p : 1 - p;
    const won = p >= 0.5 ? y : 1 - y;
    const i = Math.min(Math.floor((fav - 0.5) / width), Math.round(0.5 / width) - 1);
    const bin = bins.get(i) ?? { n: 0, said: 0, won: 0 };
    bin.n++;
    bin.said += fav;
    bin.won += won;
    bins.set(i, bin);
  }
  return [...bins.entries()]
    .sort((x, y) => x[0] - y[0])
    .map(([i, b]) => ({
      from: 0.5 + i * width,
      to: 0.5 + (i + 1) * width,
      n: b.n,
      said: b.said / b.n,
      won: b.won / b.n,
    }));
}

export function ece(rows: readonly Scored[]): number {
  const n = rows.length;
  return reliability(rows).reduce((s, b) => s + (b.n / n) * Math.abs(b.said - b.won), 0);
}

/** A small, seeded generator, so that the bootstrap gives the same interval every run. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The mean difference in log-loss, `b` minus `a`, over the same series, with a 95% interval from
 * a block bootstrap over weeks. Negative means `b` is better.
 */
export function pairedDiff(
  a: readonly Scored[],
  b: readonly Scored[],
  resamples = 2000,
  seed = 7,
): { mean: number; lo: number; hi: number } {
  if (a.length !== b.length) throw new Error("Paired rows must line up.");
  const weeks = new Map<number, { sum: number; n: number }>();
  let total = 0;
  for (let i = 0; i < a.length; i++) {
    const d = logLoss(b[i]!.p, b[i]!.y) - logLoss(a[i]!.p, a[i]!.y);
    total += d;
    const w = weeks.get(a[i]!.week) ?? { sum: 0, n: 0 };
    w.sum += d;
    w.n++;
    weeks.set(a[i]!.week, w);
  }
  const blocks = [...weeks.values()];
  const random = rng(seed);
  const means: number[] = [];
  for (let r = 0; r < resamples; r++) {
    let sum = 0;
    let n = 0;
    for (let k = 0; k < blocks.length; k++) {
      const block = blocks[Math.floor(random() * blocks.length)]!;
      sum += block.sum;
      n += block.n;
    }
    means.push(sum / n);
  }
  means.sort((x, y) => x - y);
  return {
    mean: total / a.length,
    lo: means[Math.floor(0.025 * resamples)]!,
    hi: means[Math.floor(0.975 * resamples)]!,
  };
}

/** A 95% interval for one model's log-loss, by the same block bootstrap. */
export function intervalOf(rows: readonly Scored[], resamples = 2000, seed = 11) {
  const zero = rows.map((r) => ({ ...r, p: 0.5 }));
  const d = pairedDiff(zero, rows, resamples, seed);
  const ln2 = Math.log(2);
  return { mean: ln2 + d.mean, lo: ln2 + d.lo, hi: ln2 + d.hi };
}
