/**
 * Chess (docs/research/RATINGS.md, §8): chances of a win, a draw and a loss from FIDE ratings,
 * fitted on the first half of Kiming's games by date and scored on the second.
 *
 *   node scripts/research/ratings/chess.ts
 */

import {
  CHESS_MODEL,
  type Speed,
  chessOutcome,
  speedOf,
} from "../../../packages/domain/src/predict/chess.ts";
import { loadWorld } from "./data.ts";
import { rng } from "./metrics.ts";

interface G {
  white: number;
  black: number;
  /** 1 White won, 0.5 drawn, 0 Black won. */
  s: number;
  speed: Speed;
  at: number;
  event: string;
}

const world = loadWorld();
const events = new Map(world.frame.tournaments.map((t) => [t.id, t]));
const rating = new Map(
  world.frame.competitors
    .filter((c) => c.rating?.system === "FIDE")
    .map((c) => [c.id, c.rating!.value]),
);
const games: G[] = [];
for (const m of world.settled) {
  const event = events.get(m.tournamentId);
  if (event?.discipline !== "chess" || m.status !== "finished") continue;
  const [ra, rb] = m.sides.map((s) => (s.competitorId ? rating.get(s.competitorId) : undefined));
  if (!ra || !rb) continue;
  for (const g of m.games) {
    if (g.status !== "finished" || g.firstSide === undefined || g.winner === undefined) continue;
    const whiteIsA = g.firstSide === 0;
    const sA = g.winner === "draw" ? 0.5 : g.winner === 0 ? 1 : 0;
    games.push({
      white: whiteIsA ? ra : rb,
      black: whiteIsA ? rb : ra,
      s: whiteIsA ? sA : 1 - sA,
      speed: speedOf(event.name),
      at: Date.parse(m.scheduledAt),
      event: event.id,
    });
  }
}
games.sort((x, y) => x.at - y.at);
const half = Math.floor(games.length / 2);
const fitSet = games.slice(0, half);
const testSet = games.slice(half);

type Model = typeof CHESS_MODEL;
const nll = (m: Model, set: G[]) => {
  let s = 0;
  for (const g of set) {
    const o = chessOutcome(g.white, g.black, g.speed, m);
    s -= Math.log(Math.max(1e-12, g.s === 1 ? o.win : g.s === 0 ? o.loss : o.draw));
  }
  return s / set.length;
};

/** Nelder–Mead on a few numbers: enough for a likelihood this smooth. */
function minimize(f: (x: number[]) => number, x0: number[], step = 0.5, iters = 3000): number[] {
  const n = x0.length;
  let simplex = [x0, ...x0.map((_, i) => x0.map((v, j) => (i === j ? v + step : v)))].map((x) => ({
    x,
    f: f(x),
  }));
  for (let it = 0; it < iters; it++) {
    simplex.sort((a, b) => a.f - b.f);
    const best = simplex[0]!;
    const worst = simplex[n]!;
    const centroid = x0.map((_, j) => simplex.slice(0, n).reduce((s, p) => s + p.x[j]!, 0) / n);
    const at = (t: number) => centroid.map((c, j) => c + t * (worst.x[j]! - c));
    const r = { x: at(-1), f: 0 };
    r.f = f(r.x);
    if (r.f < best.f) {
      const e = { x: at(-2), f: 0 };
      e.f = f(e.x);
      simplex[n] = e.f < r.f ? e : r;
    } else if (r.f < simplex[n - 1]!.f) simplex[n] = r;
    else {
      const c = { x: at(0.5), f: 0 };
      c.f = f(c.x);
      if (c.f < worst.f) simplex[n] = c;
      else
        simplex = simplex.map((p) =>
          p === best
            ? p
            : {
                x: p.x.map((v, j) => (v + best.x[j]!) / 2),
                f: f(p.x.map((v, j) => (v + best.x[j]!) / 2)),
              },
        );
    }
    if (Math.abs(simplex[n]!.f - simplex[0]!.f) < 1e-10) break;
  }
  simplex.sort((a, b) => a.f - b.f);
  return simplex[0]!.x;
}

const build = (x: number[], full: boolean): Model => ({
  scale: full ? x[4]! : 400,
  white: full ? x[0]! : 0,
  drawBase: x[1]!,
  drawPerHundred: full ? x[2]! : 0,
  drawSpeed: { standard: 0, rapid: full ? x[3]! : 0, blitz: full ? x[3]! * 2 : 0 },
});

// C0: FIDE's expected score with one draw rate for all, the rate of the fitting half.
const drawRate = fitSet.filter((g) => g.s === 0.5).length / fitSet.length;
function c0(g: G) {
  const e = 1 / (1 + 10 ** (-(g.white - g.black) / 400));
  const draw = Math.min(drawRate, 2 * Math.min(e, 1 - e));
  return { win: e - draw / 2, draw, loss: 1 - e - draw / 2 };
}
const c1x = minimize((x) => nll(build([0, x[0]!, 0, 0, 400], false), fitSet), [0]);
const c1 = build([0, c1x[0]!, 0, 0, 400], false);
const c2x = minimize((x) => nll(build(x, true), fitSet), [30, 0, 0.2, -0.3, 400], 0.5);
const c2 = build(c2x, true);

function score(fn: (g: G) => { win: number; draw: number; loss: number }, set: G[]) {
  let ll = 0;
  let brier = 0;
  let hit = 0;
  for (const g of set) {
    const o = fn(g);
    const p = g.s === 1 ? o.win : g.s === 0 ? o.loss : o.draw;
    ll -= Math.log(Math.max(1e-12, p));
    // The three-way Brier score: summed over the three ends.
    brier +=
      (o.win - (g.s === 1 ? 1 : 0)) ** 2 +
      (o.draw - (g.s === 0.5 ? 1 : 0)) ** 2 +
      (o.loss - (g.s === 0 ? 1 : 0)) ** 2;
    const pick = o.win >= o.draw && o.win >= o.loss ? 1 : o.loss >= o.draw ? 0 : 0.5;
    hit += pick === g.s ? 1 : 0;
  }
  return {
    n: set.length,
    logLoss: ll / set.length,
    brier: brier / set.length,
    accuracy: hit / set.length,
  };
}

/** Block bootstrap over events: the difference in log-loss of `b` against `a`. */
function diff(a: (g: G) => { win: number; draw: number; loss: number }, b: typeof a, set: G[]) {
  const by = new Map<string, number[]>();
  const ll = (fn: typeof a, g: G) => {
    const o = fn(g);
    return -Math.log(Math.max(1e-12, g.s === 1 ? o.win : g.s === 0 ? o.loss : o.draw));
  };
  for (const g of set) {
    const list = by.get(g.event) ?? [];
    list.push(ll(b, g) - ll(a, g));
    by.set(g.event, list);
  }
  const blocks = [...by.values()];
  const random = rng(5);
  const means: number[] = [];
  for (let r = 0; r < 2000; r++) {
    let s = 0;
    let n = 0;
    for (let k = 0; k < blocks.length; k++) {
      const block = blocks[Math.floor(random() * blocks.length)]!;
      for (const d of block) s += d;
      n += block.length;
    }
    means.push(s / n);
  }
  means.sort((x, y) => x - y);
  const all = blocks.flat();
  return { mean: all.reduce((s, x) => s + x, 0) / all.length, lo: means[50]!, hi: means[1949]! };
}

const fmt = (x: number) => x.toFixed(4);
console.log(
  `Games: ${games.length} (fit ${fitSet.length}, test ${testSet.length}); events ${new Set(games.map((g) => g.event)).size}`,
);
console.log(
  `Speeds: ${JSON.stringify(games.reduce((m, g) => ({ ...m, [g.speed]: (m[g.speed] ?? 0) + 1 }), {} as Record<string, number>))}`,
);
console.log(
  `Draw rate (fit half): ${(100 * drawRate).toFixed(1)}%; White scored ${(100 * (games.reduce((s, g) => s + g.s, 0) / games.length)).toFixed(1)}%`,
);
console.log(`C1 fitted: ln ν = ${fmt(c1.drawBase)}`);
console.log(`C2 fitted: ${JSON.stringify(c2)}`);
console.log(
  "| Model | n | Log-loss (3-way) | Brier (3-way) | Most likely end right | Δ log-loss vs C0 [95% CI] |",
);
console.log("|---|---:|---:|---:|---:|---:|");
const uniform = () => ({ win: 1 / 3, draw: 1 / 3, loss: 1 / 3 });
for (const [name, fn] of [
  ["Uniform (⅓ each)", uniform],
  ["C0 FIDE expected score + one draw rate", c0],
  ["C1 Davidson, one ν", (g: G) => chessOutcome(g.white, g.black, g.speed, c1)],
  [
    "C2 Davidson, White's edge, ν by level and speed, fitted scale",
    (g: G) => chessOutcome(g.white, g.black, g.speed, c2),
  ],
  ["C2 with the domain's constants", (g: G) => chessOutcome(g.white, g.black, g.speed)],
] as const) {
  const s = score(fn, testSet);
  const d = name.startsWith("C0") ? undefined : diff(c0, fn, testSet);
  console.log(
    `| ${name} | ${s.n} | ${fmt(s.logLoss)} | ${fmt(s.brier)} | ${(100 * s.accuracy).toFixed(1)}% | ${d ? `${fmt(d.mean)} [${fmt(d.lo)}, ${fmt(d.hi)}]` : "–"} |`,
  );
}

// Draw rate by mean rating band, observed against C2, on all games.
console.log("\n| Mean rating | n | Draws seen | C2 said |");
console.log("|---|---:|---:|---:|");
for (const [lo, hi] of [
  [0, 2000],
  [2000, 2200],
  [2200, 2400],
  [2400, 2600],
  [2600, 3000],
] as const) {
  const set = games.filter((g) => (g.white + g.black) / 2 >= lo && (g.white + g.black) / 2 < hi);
  if (!set.length) continue;
  const seen = set.filter((g) => g.s === 0.5).length / set.length;
  const said =
    set.reduce((s, g) => s + chessOutcome(g.white, g.black, g.speed, c2).draw, 0) / set.length;
  console.log(
    `| ${lo}–${hi} | ${set.length} | ${(100 * seen).toFixed(1)}% | ${(100 * said).toFixed(1)}% |`,
  );
}
