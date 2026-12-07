/**
 * Trackmania drivers' rating study (RATINGS-V2.md §10.1, build plan phase 7).
 *
 *   RATINGS_DATA=C:/Users/vmay1/kiming-ratings-data node scripts/research/ratings/trackmania/study.ts walk <spec>… [--every N]
 *   … study.ts report <spec>                      the scored walk of one spec: tuning fit, test result
 *   … study.ts grid                               every spec of the grid, walked (cached), ranked on tuning
 *
 * Data: `races.jsonl` (pull.mjs): each cup's qualifier fastest with times and Division 1's places.
 *
 * The forecast is of Division 1's finishing order, made before Division 1 is raced: from the
 * ratings fitted on every cup that began before the day of the cup (walk-forward, refitted each
 * `every` days), and from the cup's own qualifier, which is over by then. Scored by the
 * Plackett–Luce log-likelihood of the actual top 8 (RATINGS.md §12), and of the winner.
 *
 * The rating: a Plackett–Luce smoother. Each driver a strength s; a cup's Division 1 order is
 * drawn place by place, the next among those left with chance ∝ exp(s) ("top"), or the order of
 * knock-outs drawn from the bottom with chance ∝ exp(−s) ("ko"); the qualifier's order among its
 * fastest 64 counts with weight β; a cup weighs 0.5^(age / half-life); a Gaussian prior N(0, σ²).
 * Fitted by damped Newton steps per driver (the problem is concave), warm-started each refit.
 *
 * Features kept per scored cup and driver: the smoother's strength, the qualifier's seed
 * (−ln rank), and a times-only form (−mean log-gap to the qualifier's median over past cups).
 * The forecast is a linear mix of them, its weights fitted on the tuning years only.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { type RaceEntry, unpackField } from "../../../../packages/domain/src/sources/nadeo.ts";
import { rng } from "../metrics.ts";

const DATA = resolve(process.env.RATINGS_DATA ?? ".local/ux/ratings", "trackmania");
const DAY = 86_400_000;
const TUNE_FROM = Date.UTC(2022, 0, 1);
const TEST_FROM = Date.UTC(2025, 0, 1);
const TOP = 8;

interface Cup {
  key: string;
  type: "cotd" | "cotw";
  edition: number;
  at: number;
  entrants: number;
  /** Division 1: placed drivers by place, then those not placed. Driver indexes. */
  d1: Int32Array;
  placed: number;
  /** The qualifier's fastest, in order, and each one's log-gap to the median of them. */
  q: Int32Array;
  gap: Float64Array;
}

function load(): { cups: Cup[]; drivers: string[] } {
  const ids = new Map<string, number>();
  const drivers: string[] = [];
  const idOf = (d: string) => {
    let i = ids.get(d);
    if (i === undefined) {
      i = drivers.length;
      drivers.push(d);
      ids.set(d, i);
    }
    return i;
  };
  const cups: Cup[] = [];
  const text = readFileSync(join(DATA, "races.jsonl"), "utf8");
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const row = JSON.parse(line) as Omit<Cup, "d1" | "q" | "gap" | "placed"> & { field: string };
    const field: RaceEntry[] = unpackField(row.field);
    const inD1 = field.filter((e) => e.place !== null);
    const placed = inD1.filter((e) => e.place! > 0).sort((a, b) => a.place! - b.place!);
    if (placed.length < TOP + 1) continue;
    const rest = inD1.filter((e) => e.place === 0);
    const timed = field.filter((e) => e.time > 0);
    const times = timed.map((e) => e.time).sort((a, b) => a - b);
    const median = times[Math.floor(times.length / 2)] ?? 1;
    cups.push({
      key: row.key,
      type: row.type,
      edition: row.edition,
      at: row.at,
      entrants: row.entrants,
      d1: Int32Array.from([...placed, ...rest].map((e) => idOf(e.driver))),
      placed: placed.length,
      q: Int32Array.from(timed.map((e) => idOf(e.driver))),
      gap: Float64Array.from(timed.map((e) => Math.log(e.time / median))),
    });
  }
  cups.sort((a, b) => a.at - b.at);
  return { cups, drivers };
}

interface Spec {
  /** Half-life in days. */
  h: number;
  /** Prior spread. */
  sd: number;
  /** Weight of the qualifier's order. */
  q: number;
  dir: "top" | "ko";
}

const specName = (s: Spec) => `pl:h=${s.h},sd=${s.sd},q=${s.q},${s.dir}`;
function parseSpec(text: string): Spec {
  const m = /^pl:h=([\d.]+),sd=([\d.]+),q=([\d.]+),(top|ko)$/.exec(text);
  if (!m) throw new Error(`Not a spec: ${text}`);
  return { h: Number(m[1]), sd: Number(m[2]), q: Number(m[3]), dir: m[4] as Spec["dir"] };
}

/**
 * Adds one ranking's gradient and curvature (−second derivative) of its Plackett–Luce
 * log-likelihood to g and hInv: the first `k` of `order` chosen in turn among those left, with
 * chance ∝ exp(scale·s). Returns the log-likelihood.
 */
function accumulate(
  order: ArrayLike<number>,
  n: number,
  k: number,
  s: Float64Array,
  w: number,
  scale: number,
  g: Float64Array,
  h: Float64Array,
): number {
  const e = new Float64Array(n);
  for (let m = 0; m < n; m++) e[m] = Math.exp(scale * s[order[m]!]!);
  // Denominators from the bottom up.
  const D = new Float64Array(n);
  let sum = 0;
  for (let m = n - 1; m >= 0; m--) {
    sum += e[m]!;
    D[m] = sum;
  }
  let ll = 0;
  let C = 0;
  let E = 0;
  for (let m = 0; m < n; m++) {
    if (m < k) {
      C += 1 / D[m]!;
      E += 1 / (D[m]! * D[m]!);
      ll += scale * s[order[m]!]! - Math.log(D[m]!);
    }
    const i = order[m]!;
    const chosen = m < k ? 1 : 0;
    g[i]! += w * scale * (chosen - e[m]! * C);
    h[i]! += w * scale * scale * (e[m]! * C - e[m]! * e[m]! * E);
  }
  return ll;
}

/** The smoother fitted on the cups before index `end`, as seen at time `now`, from `s` on. */
function fit(
  cups: Cup[],
  end: number,
  now: number,
  spec: Spec,
  s: Float64Array,
  iterations: number,
) {
  const n = s.length;
  const g = new Float64Array(n);
  const h = new Float64Array(n);
  const prior = 1 / (spec.sd * spec.sd);
  const lambda = Math.LN2 / (spec.h * DAY);
  const rev = new Int32Array(64);
  for (let it = 0; it < iterations; it++) {
    g.fill(0);
    h.fill(0);
    for (let c = end - 1; c >= 0; c--) {
      const cup = cups[c]!;
      const w = Math.exp(-lambda * (now - cup.at));
      if (w < 0.01) break;
      if (spec.dir === "top") accumulate(cup.d1, cup.d1.length, cup.placed, s, w, 1, g, h);
      else {
        // Knocked out from the last place up; those not placed are left out.
        const k = cup.placed;
        const order = k <= rev.length ? rev : new Int32Array(k);
        for (let m = 0; m < k; m++) order[m] = cup.d1[k - 1 - m]!;
        accumulate(order, k, k - 1, s, w, -1, g, h);
      }
      if (spec.q > 0 && cup.q.length > 1)
        accumulate(cup.q, cup.q.length, cup.q.length - 1, s, w * spec.q, 1, g, h);
    }
    let most = 0;
    for (let i = 0; i < n; i++) {
      const hi = h[i]!;
      if (hi === 0 && s[i] === 0) continue;
      let step = (g[i]! - prior * s[i]!) / (hi + prior);
      if (step > 1) step = 1;
      else if (step < -1) step = -1;
      s[i]! += step;
      if (Math.abs(step) > most) most = Math.abs(step);
    }
    if (most < 1e-4) break;
  }
}

/** What is kept of each scored cup: its D1 order and each entrant's three features. */
interface Scored {
  key: string;
  at: number;
  type: string;
  edition: number;
  placed: number;
  n: number;
  /** Per D1 entrant, in D1's order: strength, seed, times form. */
  f: number[];
}

function walk(spec: Spec, cups: Cup[], drivers: number, every: number): Scored[] {
  const s = new Float64Array(drivers);
  // Times-only form: decayed sums of each driver's log-gaps, carried along.
  const half = 180 * DAY;
  const lambdaT = Math.LN2 / half;
  const tSum = new Float64Array(drivers);
  const tW = new Float64Array(drivers);
  const tAt = new Float64Array(drivers);
  const out: Scored[] = [];
  let next = 0; // cups folded into the times form
  let fitted = -Infinity;
  const first = cups.findIndex((c) => c.at >= TUNE_FROM);
  for (let c = first; c < cups.length; c++) {
    const cup = cups[c]!;
    const day = Math.floor(cup.at / DAY) * DAY;
    if (day >= fitted + every * DAY) {
      const end = cups.findIndex((x) => x.at >= day);
      fit(cups, end, day, spec, s, fitted === -Infinity ? 200 : 25);
      fitted = day;
    }
    // The times form as of the cup's day.
    for (; next < cups.length && cups[next]!.at < day; next++) {
      const x = cups[next]!;
      for (let m = 0; m < x.q.length; m++) {
        const i = x.q[m]!;
        const decay = Math.exp(-lambdaT * (x.at - tAt[i]!));
        tSum[i] = tSum[i]! * decay + x.gap[m]!;
        tW[i] = tW[i]! * decay + 1;
        tAt[i] = x.at;
      }
    }
    const rank = new Map<number, number>();
    for (let m = 0; m < cup.q.length; m++) rank.set(cup.q[m]!, m + 1);
    const f: number[] = [];
    for (let m = 0; m < cup.d1.length; m++) {
      const i = cup.d1[m]!;
      const decay = Math.exp(-lambdaT * (day - tAt[i]!));
      const w = tW[i]! * decay;
      const form = w > 0 ? -(tSum[i]! * decay) / (w + 1) : 0;
      f.push(s[i]!, -Math.log(rank.get(i) ?? cup.q.length + 1), form);
    }
    out.push({
      key: cup.key,
      at: cup.at,
      type: cup.type,
      edition: cup.edition,
      placed: cup.placed,
      n: cup.d1.length,
      f,
    });
  }
  return out;
}

/** The top-8 and winner log-likelihoods of one cup under weights a (strength, seed, times). */
function cupLL(x: Scored, a: readonly number[], grad?: number[], hess?: number[][]) {
  const n = x.n;
  const r = new Float64Array(n);
  for (let m = 0; m < n; m++)
    r[m] = a[0]! * x.f[3 * m]! + a[1]! * x.f[3 * m + 1]! + a[2]! * x.f[3 * m + 2]!;
  let top = 0;
  let win = 0;
  const k = Math.min(TOP, x.placed);
  for (let j = 0; j < k; j++) {
    let max = -Infinity;
    for (let m = j; m < n; m++) if (r[m]! > max) max = r[m]!;
    let D = 0;
    const mean = [0, 0, 0];
    const second = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    for (let m = j; m < n; m++) {
      const e = Math.exp(r[m]! - max);
      D += e;
      if (grad)
        for (let u = 0; u < 3; u++) {
          mean[u]! += e * x.f[3 * m + u]!;
          for (let v = 0; v < 3; v++) second[u]![v]! += e * x.f[3 * m + u]! * x.f[3 * m + v]!;
        }
    }
    const ll = r[j]! - max - Math.log(D);
    top += ll;
    if (j === 0) win = ll;
    if (grad && hess)
      for (let u = 0; u < 3; u++) {
        grad[u]! += x.f[3 * j + u]! - mean[u]! / D;
        for (let v = 0; v < 3; v++)
          hess[u]![v]! += second[u]![v]! / D - (mean[u]! / D) * (mean[v]! / D);
      }
  }
  return { top, win };
}

/** The weights (only those in `free`) that give the tuning cups the best top-8 likelihood. */
function fitWeights(rows: Scored[], free: number[]): number[] {
  const a = [0, 0, 0];
  for (let it = 0; it < 30; it++) {
    const g = [0, 0, 0];
    const H = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ];
    for (const x of rows) cupLL(x, a, g, H);
    // Newton on the free weights (a small dense solve).
    const idx = free;
    const M = idx.map((u) => idx.map((v) => H[u]![v]!));
    const b = idx.map((u) => g[u]!);
    const step = solve(M, b);
    let most = 0;
    idx.forEach((u, i) => {
      a[u]! += step[i]!;
      most = Math.max(most, Math.abs(step[i]!));
    });
    if (most < 1e-6) break;
  }
  return a;
}

function solve(M: number[][], b: number[]): number[] {
  const n = b.length;
  const A = M.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r]![c]!) > Math.abs(A[p]![c]!)) p = r;
    [A[c], A[p]] = [A[p]!, A[c]!];
    for (let r = c + 1; r < n; r++) {
      const f = A[r]![c]! / A[c]![c]!;
      for (let k = c; k <= n; k++) A[r]![k]! -= f * A[c]![k]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let v = A[r]![n]!;
    for (let k = r + 1; k < n; k++) v -= A[r]![k]! * x[k]!;
    x[r] = v / A[r]![r]!;
  }
  return x;
}

const weekOf = (at: number) => Math.floor((at - Date.UTC(2020, 0, 6)) / (7 * DAY));

/** Mean per-cup difference b − a (higher is better: log-likelihoods), with a 95% week-block interval. */
function paired(a: number[], b: number[], weeks: number[], resamples = 2000) {
  const by = new Map<number, { sum: number; n: number }>();
  let total = 0;
  for (let i = 0; i < a.length; i++) {
    const d = b[i]! - a[i]!;
    total += d;
    const w = by.get(weeks[i]!) ?? { sum: 0, n: 0 };
    w.sum += d;
    w.n++;
    by.set(weeks[i]!, w);
  }
  const blocks = [...by.values()];
  const random = rng(7);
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

const cacheOf = (spec: Spec, every: number) =>
  join(DATA, "walks", `${specName(spec).replace(/[:,=]/g, "_")}_e${every}.json`);

function walked(spec: Spec, every: number, data: ReturnType<typeof load>): Scored[] {
  const file = cacheOf(spec, every);
  if (existsSync(file)) return JSON.parse(readFileSync(file, "utf8")) as Scored[];
  const t0 = Date.now();
  const rows = walk(spec, data.cups, data.drivers.length, every);
  mkdirSync(join(DATA, "walks"), { recursive: true });
  writeFileSync(file, JSON.stringify(rows));
  console.error(
    `${specName(spec)} every ${every}: ${rows.length} cups, ${((Date.now() - t0) / 1000).toFixed(0)} s`,
  );
  return rows;
}

/** Each model: which features it may weigh. */
const MODELS: Record<string, number[]> = {
  uniform: [],
  seed: [1],
  times: [2],
  "times+seed": [1, 2],
  rating: [0],
  "rating+seed": [0, 1],
  "rating+seed+times": [0, 1, 2],
};

function report(rows: Scored[], label: string) {
  const tune = rows.filter((x) => x.at < TEST_FROM);
  const test = rows.filter((x) => x.at >= TEST_FROM);
  const weights: Record<string, number[]> = {};
  for (const [name, free] of Object.entries(MODELS))
    weights[name] = free.length ? fitWeights(tune, free) : [0, 0, 0];
  const scoreOf = (set: Scored[], name: string) => set.map((x) => cupLL(x, weights[name]!));
  const weeks = test.map((x) => weekOf(x.at));
  console.log(`\n${label}: tuning ${tune.length} cups, test ${test.length} cups`);
  const base = scoreOf(test, "uniform");
  const seed = scoreOf(test, "seed");
  const times = scoreOf(test, "times");
  console.log(
    "model               weights (rating, seed, times)   tune top8   test top8  test win   Δtop8 vs times [95%]        Δtop8 vs seed [95%]",
  );
  for (const name of Object.keys(MODELS)) {
    const tuneLL = scoreOf(tune, name).reduce((a, b) => a + b.top, 0) / tune.length;
    const t = scoreOf(test, name);
    const top = t.reduce((a, b) => a + b.top, 0) / t.length;
    const win = t.reduce((a, b) => a + b.win, 0) / t.length;
    const vsT = paired(
      times.map((x) => x.top),
      t.map((x) => x.top),
      weeks,
    );
    const vsS = paired(
      seed.map((x) => x.top),
      t.map((x) => x.top),
      weeks,
    );
    const w = weights[name]!.map((v) => v.toFixed(3).padStart(7)).join(" ");
    const ci = (d: { mean: number; lo: number; hi: number }) =>
      `${d.mean >= 0 ? "+" : ""}${d.mean.toFixed(4)} [${d.lo.toFixed(4)}, ${d.hi.toFixed(4)}]`;
    console.log(
      `${name.padEnd(19)} ${w}         ${tuneLL.toFixed(4)}    ${top.toFixed(4)}   ${win.toFixed(4)}   ${ci(vsT).padEnd(26)} ${ci(vsS)}`,
    );
  }
  // The best cups only: the evening Cup of the Day and the weekly cups.
  const main = test.filter((x) => x.type === "cotw" || x.edition === 1);
  if (main.length) {
    const m = (name: string) => main.map((x) => cupLL(x, weights[name]!).top);
    const d = paired(
      m("times+seed"),
      m("rating+seed"),
      main.map((x) => weekOf(x.at)),
    );
    console.log(
      `evening and weekly cups only (${main.length}): rating+seed vs times+seed ${d.mean.toFixed(4)} [${d.lo.toFixed(4)}, ${d.hi.toFixed(4)}]`,
    );
  }
  void base;
}

const GRID: Spec[] = [];
for (const h of [60, 120, 240, 480])
  for (const sd of [0.5, 1, 2])
    for (const q of [0, 0.5])
      for (const dir of ["top", "ko"] as const) GRID.push({ h, sd, q, dir });

const [command = "", ...rest] = process.argv.slice(2);
const everyAt = rest.indexOf("--every");
const every = everyAt >= 0 ? Number(rest[everyAt + 1]) : 1;
const specs = rest.filter((x, i) => x.startsWith("pl:") && rest[i - 1] !== "--every");
const data = load();
console.error(
  `${data.cups.length} cups, ${data.drivers.length} drivers, ${new Date(data.cups[0]?.at ?? 0).toISOString().slice(0, 10)} on`,
);

if (command === "walk") for (const s of specs) walked(parseSpec(s), every, data);
else if (command === "report")
  for (const s of specs) report(walked(parseSpec(s), every, data), specName(parseSpec(s)));
else if (command === "grid") {
  const ranked: { spec: Spec; tune: number }[] = [];
  for (const spec of GRID) {
    const rows = walked(spec, every, data);
    const tune = rows.filter((x) => x.at < TEST_FROM);
    const a = fitWeights(tune, [0, 1]);
    const ll = tune.reduce((sum, x) => sum + cupLL(x, a).top, 0) / tune.length;
    ranked.push({ spec, tune: ll });
  }
  ranked.sort((x, y) => y.tune - x.tune);
  for (const r of ranked)
    console.log(`${specName(r.spec).padEnd(32)} tune top8 (rating+seed) ${r.tune.toFixed(4)}`);
} else console.log("study.ts walk|report|grid <spec>… [--every N]");
