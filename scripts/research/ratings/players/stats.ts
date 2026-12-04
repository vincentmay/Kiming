/**
 * Small statistics for the player-ratings study (PLAYER-RATINGS.md): a ridge logistic
 * regression by Newton steps, correlations, Spearman–Brown, and the paired log-loss difference
 * with a block bootstrap over weeks (as `../metrics.ts`, Künsch 1989).
 */

export const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
export const logLoss = (p: number, y: number) => {
  const q = Math.min(1 - 1e-12, Math.max(1e-12, p));
  return -(y * Math.log(q) + (1 - y) * Math.log(1 - q));
};

/** Solves A x = b for a small symmetric positive-definite A (Cholesky). */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const L = A.map((r) => r.map(() => 0));
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++) {
      let s = A[i]![j]!;
      for (let k = 0; k < j; k++) s -= L[i]![k]! * L[j]![k]!;
      L[i]![j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j]![j]!;
    }
  const y = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    let s = b[i]!;
    for (let k = 0; k < i; k++) s -= L[i]![k]! * y[k]!;
    y[i] = s / L[i]![i]!;
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i]!;
    for (let k = i + 1; k < n; k++) s -= L[k]![i]! * x[k]!;
    x[i] = s / L[i]![i]!;
  }
  return x;
}

/**
 * Logistic regression with an intercept (beta[0]) and a ridge penalty `lambda` on the other
 * coefficients, by Newton's method. For a handful of features.
 */
export function logisticFit(X: number[][], y: number[], lambda = 0, noIntercept = false) {
  const p = (X[0]?.length ?? 0) + 1;
  let beta = new Array<number>(p).fill(0);
  for (let it = 0; it < 30; it++) {
    const g = new Array<number>(p).fill(0);
    const H = Array.from({ length: p }, () => new Array<number>(p).fill(0));
    for (let i = 0; i < X.length; i++) {
      const x = [noIntercept ? 0 : 1, ...X[i]!];
      let eta = 0;
      for (let k = 0; k < p; k++) eta += beta[k]! * x[k]!;
      const mu = sigmoid(eta);
      const w = mu * (1 - mu);
      for (let a = 0; a < p; a++) {
        g[a] += (y[i]! - mu) * x[a]!;
        for (let b = 0; b <= a; b++) H[a]![b] += w * x[a]! * x[b]!;
      }
    }
    for (let a = 0; a < p; a++) for (let b = 0; b < a; b++) H[b]![a] = H[a]![b]!;
    for (let a = 1; a < p; a++) {
      g[a] -= lambda * beta[a]!;
      H[a]![a] += lambda;
    }
    if (noIntercept) H[0]![0] = 1;
    const step = solve(H, g);
    beta = beta.map((b, k) => b + step[k]!);
    if (Math.max(...step.map(Math.abs)) < 1e-9) break;
  }
  return {
    beta,
    predict: (x: number[]) => sigmoid(beta[0]! + x.reduce((s, v, k) => s + beta[k + 1]! * v, 0)),
  };
}

export function corr(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 3) return Number.NaN;
  const mx = xs.reduce((s, x) => s + x, 0) / n;
  const my = ys.reduce((s, x) => s + x, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    sxx += (xs[i]! - mx) ** 2;
    syy += (ys[i]! - my) ** 2;
  }
  return sxy / Math.sqrt(sxx * syy);
}

/** Spearman–Brown: the reliability of a mean of k× as many observations. */
export const spearmanBrown = (r: number, k = 2) => (k * r) / (1 + (k - 1) * r);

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

export interface Row {
  p: number;
  y: number;
  week: number;
}

export const meanLogLoss = (rows: readonly Row[]) =>
  rows.reduce((s, r) => s + logLoss(r.p, r.y), 0) / rows.length;

/** Log-loss of b minus a (negative: b is better), with a 95% interval from a block bootstrap over weeks. */
export function pairedDiff(a: readonly Row[], b: readonly Row[], resamples = 2000, seed = 7) {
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

export const signed = (x: number, d = 4) => (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(d);
export const ci = (m: { mean: number; lo: number; hi: number }, d = 4) =>
  `${signed(m.mean, d)} [${signed(m.lo, d)}, ${signed(m.hi, d)}]`;
export const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : Number.NaN;
};
