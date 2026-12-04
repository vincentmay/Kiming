/**
 * RATINGS-V2.md §8: does a Kiming chess rating add anything over FIDE's three lists?
 *
 *   node scripts/research/ratings/v2/chess-v2.ts [check|run]
 *
 * Data: every Lichess broadcast game (2020 on) between two players with FIDE ids and a result
 * (`chess-load.ts`). Each game's PGN carries both players' ratings as the organiser entered them
 * (`WhiteElo`/`BlackElo`): FIDE's published rating at the time, of the list the organiser chose.
 *
 * Every model gives a rating gap and a mean level; a Davidson model (as `packages/domain/src/
 * predict/chess.ts`: White's edge, scale, draw share by level and speed) turns them into win,
 * draw and loss. Its six numbers are fitted per model on the tuning year (2024) and the models
 * are scored on 2025-01 to 2026-11, on the same games, by 3-way log-loss, with 95% intervals
 * from a bootstrap over events.
 *
 * Models:
 *   header     the game's own PGN ratings (FIDE's list for that time control, as entered)
 *   standard   each player's last known classical rating (from their classical games' PGNs)
 *   blend      rapid/blitz: w · own list + (1 − w) · classical, w per speed fitted on 2024
 *   live       the own list plus every result since that list changed, Elo-style (K tuned):
 *              FIDE's rating "live", updated per round, as 2700chess shows it
 *   blend+live both
 *   kiming     a rating from the archive's games alone (Elo, K tuned, started at a player's
 *              first PGN rating, one number for all speeds plus an offset per speed)
 */
import { loadBroadcast, type ChessGame } from "./chess-load.ts";
import { rng } from "../metrics.ts";

const DAY0 = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 86400000);
const TUNE = [DAY0("2024-01-01"), DAY0("2025-01-01")] as const;
const TEST = [DAY0("2025-01-01"), DAY0("2026-12-01")] as const;
const SPEEDS = ["s", "r", "b"] as const;

export interface Row {
  i: number;
  d: number; // white − black, points
  L: number; // mean level
  speed: "s" | "r" | "b";
  s: number;
  ev: string;
  day: number;
}

/** Davidson 3-way probabilities; θ = [adv, scale, nu0, nu1, nuR, nuB]. */
export function probs(r: Row, t: number[]): [number, number, number] {
  const x = ((r.d + t[0]!) * Math.LN10) / t[1]!;
  const nu = Math.exp(
    t[2]! + (t[3]! * (r.L - 2000)) / 100 + (r.speed === "r" ? t[4]! : r.speed === "b" ? t[5]! : 0),
  );
  const pw = Math.exp(x / 2);
  const pb = Math.exp(-x / 2);
  const z = pw + pb + nu;
  return [pw / z, nu / z, pb / z];
}
export const lossOf = (r: Row, t: number[]) => {
  const [w, d, l] = probs(r, t);
  return -Math.log(Math.max(1e-12, r.s === 1 ? w : r.s === 0 ? l : d));
};
export const meanLoss = (rows: Row[], t: number[]) =>
  rows.reduce((s, r) => s + lossOf(r, t), 0) / rows.length;

/** Nelder–Mead, enough for six smooth parameters. */
export function minimize(
  f: (x: number[]) => number,
  x0: number[],
  steps: number[],
  iters = 600,
): number[] {
  const n = x0.length;
  let simplex = [x0, ...x0.map((_, i) => x0.map((v, j) => (i === j ? v + steps[i]! : v)))];
  let vals = simplex.map(f);
  for (let it = 0; it < iters; it++) {
    const order = vals
      .map((v, i) => [v, i] as const)
      .sort((a, b) => a[0] - b[0])
      .map(([, i]) => i);
    simplex = order.map((i) => simplex[i]!);
    vals = order.map((i) => vals[i]!);
    const c = Array.from(
      { length: n },
      (_, j) => simplex.slice(0, n).reduce((s, p) => s + p[j]!, 0) / n,
    );
    const worst = simplex[n]!;
    const at = (k: number) => c.map((v, j) => v + k * (v - worst[j]!));
    const xr = at(1);
    const fr = f(xr);
    if (fr < vals[0]!) {
      const xe = at(2);
      const fe = f(xe);
      if (fe < fr) [simplex[n], vals[n]] = [xe, fe];
      else [simplex[n], vals[n]] = [xr, fr];
    } else if (fr < vals[n - 1]!) [simplex[n], vals[n]] = [xr, fr];
    else {
      const xc = at(-0.5);
      const fc = f(xc);
      if (fc < vals[n]!) [simplex[n], vals[n]] = [xc, fc];
      else {
        simplex = simplex.map((p, i) =>
          i === 0 ? p : p.map((v, j) => simplex[0]![j]! + 0.5 * (v - simplex[0]![j]!)),
        );
        vals = simplex.map(f);
      }
    }
  }
  const best = vals.indexOf(Math.min(...vals));
  return simplex[best]!;
}

type Source = (g: ChessGame, i: number) => { rw: number; rb: number } | undefined;

/** Walks the games in order and gives each game's ratings as a model saw them before it. */
export function ratingsOf(
  games: ChessGame[],
  o: { blend?: Record<string, number>; k?: number; kiming?: { k: number; kOff: number } },
): ({ rw: number; rb: number } | undefined)[] {
  const last = new Map<string, number>(); // player|speed → last PGN rating
  const live = new Map<string, { base: number; delta: number }>(); // player|speed
  const kim = new Map<string, number>();
  const off = new Map<string, number>();
  const out: ({ rw: number; rb: number } | undefined)[] = [];
  const E = (d: number) => 1 / (1 + 10 ** (-d / 400));
  let i = 0;
  while (i < games.length) {
    // One round (day + round label) at a time: every game of it forecast before any is counted.
    let j = i;
    while (
      j < games.length &&
      games[j]!.day === games[i]!.day &&
      games[j]!.round === games[i]!.round
    )
      j++;
    const round = games.slice(i, j);
    const said: ({ rw: number; rb: number } | undefined)[] = [];
    for (const g of round) {
      const own = (p: string, e: number | undefined) => e ?? last.get(`${p}|${g.speed}`);
      let rw = own(g.w, g.we);
      let rb = own(g.b, g.be);
      if (o.kiming) {
        const kw = kim.get(g.w);
        const kb = kim.get(g.b);
        if (kw === undefined || kb === undefined) {
          said.push(undefined);
          continue;
        }
        said.push({
          rw: kw + (off.get(`${g.w}|${g.speed}`) ?? 0),
          rb: kb + (off.get(`${g.b}|${g.speed}`) ?? 0),
        });
        continue;
      }
      if (rw === undefined || rb === undefined) {
        said.push(undefined);
        continue;
      }
      if (o.blend && g.speed !== "s") {
        const w = o.blend[g.speed] ?? 1;
        const sw = last.get(`${g.w}|s`);
        const sb = last.get(`${g.b}|s`);
        if (sw !== undefined && sb !== undefined) {
          rw = w * rw + (1 - w) * sw;
          rb = w * rb + (1 - w) * sb;
        }
      }
      if (o.k) {
        const lw = live.get(`${g.w}|${g.speed}`);
        const lb = live.get(`${g.b}|${g.speed}`);
        if (lw && lw.base === g.we) rw += lw.delta;
        if (lb && lb.base === g.be) rb += lb.delta;
      }
      said.push({ rw, rb });
    }
    out.push(...said);
    // Then the round's results are learnt.
    for (const g of round) {
      if (o.k && g.we !== undefined && g.be !== undefined) {
        const kw = `${g.w}|${g.speed}`;
        const kb = `${g.b}|${g.speed}`;
        let lw = live.get(kw);
        let lb = live.get(kb);
        if (!lw || lw.base !== g.we) lw = { base: g.we, delta: 0 };
        if (!lb || lb.base !== g.be) lb = { base: g.be, delta: 0 };
        const e = E(g.we + lw.delta - (g.be + lb.delta));
        const kW = o.k * (g.we >= 2400 ? 0.5 : 1);
        const kB = o.k * (g.be >= 2400 ? 0.5 : 1);
        lw.delta += kW * (g.s - e);
        lb.delta -= kB * (g.s - e);
        live.set(kw, lw);
        live.set(kb, lb);
      }
      if (o.kiming) {
        for (const [p, e] of [
          [g.w, g.we],
          [g.b, g.be],
        ] as const)
          if (!kim.has(p)) {
            const start = e ?? 1500;
            kim.set(p, start);
          }
        const ow = `${g.w}|${g.speed}`;
        const ob = `${g.b}|${g.speed}`;
        const e = E(kim.get(g.w)! + (off.get(ow) ?? 0) - kim.get(g.b)! - (off.get(ob) ?? 0));
        const diff = g.s - e;
        kim.set(g.w, kim.get(g.w)! + o.kiming.k * diff);
        kim.set(g.b, kim.get(g.b)! - o.kiming.k * diff);
        off.set(ow, (off.get(ow) ?? 0) + o.kiming.kOff * diff);
        off.set(ob, (off.get(ob) ?? 0) - o.kiming.kOff * diff);
      }
      if (g.we !== undefined) last.set(`${g.w}|${g.speed}`, g.we);
      if (g.be !== undefined) last.set(`${g.b}|${g.speed}`, g.be);
    }
    i = j;
  }
  return out;
}

function rowsOf(
  games: ChessGame[],
  rs: ({ rw: number; rb: number } | undefined)[],
  keep: Set<number>,
): Row[] {
  const rows: Row[] = [];
  for (const i of keep) {
    const g = games[i]!;
    const r = rs[i];
    if (!r) continue;
    rows.push({
      i,
      d: r.rw - r.rb,
      L: (r.rw + r.rb) / 2,
      speed: g.speed,
      s: g.s,
      ev: g.event,
      day: g.day,
    });
  }
  return rows;
}

export function pairedEvents(a: Row[], ta: number[], b: Row[], tb: number[], seed = 5) {
  const evs = new Map<string, { s: number; n: number }>();
  let tot = 0;
  for (let k = 0; k < a.length; k++) {
    const d = lossOf(b[k]!, tb) - lossOf(a[k]!, ta);
    tot += d;
    const e = evs.get(a[k]!.ev) ?? { s: 0, n: 0 };
    e.s += d;
    e.n++;
    evs.set(a[k]!.ev, e);
  }
  const blocks = [...evs.values()];
  const rnd = rng(seed);
  const means: number[] = [];
  for (let r = 0; r < 1000; r++) {
    let s = 0;
    let n = 0;
    for (let k = 0; k < blocks.length; k++) {
      const bl = blocks[Math.floor(rnd() * blocks.length)]!;
      s += bl.s;
      n += bl.n;
    }
    means.push(s / n);
  }
  means.sort((x, y) => x - y);
  return { mean: tot / a.length, lo: means[25]!, hi: means[975]! };
}

const sg = (x: number) => (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(4);

if (import.meta.main) {
  const cmd = process.argv[2] ?? "run";
  const games = loadBroadcast();
  console.error(`${games.length} games with two FIDE ids`);
  if (cmd === "check") {
    // Does the PGN rating follow the time control? Same player, same month, classical and rapid.
    const seen = new Map<string, number>();
    let same = 0;
    let differ = 0;
    for (const g of games)
      for (const [p, e] of [
        [g.w, g.we],
        [g.b, g.be],
      ] as const) {
        if (!e) continue;
        const m = Math.floor(g.day / 30);
        if (g.speed === "s") seen.set(`${p}|${m}`, e);
        else if (seen.has(`${p}|${m}`)) seen.get(`${p}|${m}`) === e ? same++ : differ++;
      }
    console.log(
      `rapid/blitz PGN rating equal to the same month's classical one: ${same}; different: ${differ}`,
    );
    const by = new Map<string, number>();
    for (const g of games) {
      const y = new Date(g.day * 86400000).getUTCFullYear();
      by.set(`${y} ${g.speed}`, (by.get(`${y} ${g.speed}`) ?? 0) + 1);
    }
    console.log(
      [...by]
        .sort()
        .map(([k, v]) => `${k}: ${v}`)
        .join("\n"),
    );
    console.log(`online-looking events: ${games.filter((g) => g.online).length}`);
    process.exit(0);
  }

  // The common sample: games in the windows where both PGN ratings are known and every model
  // below has a rating for both players.
  const inW = (w: readonly [number, number]) => (g: ChessGame) => g.day >= w[0] && g.day < w[1];
  const header = ratingsOf(games, {});
  const kimTune: Record<string, { k: number; kOff: number }> = {};
  const candidates: Record<
    string,
    (p: Record<string, number>) => ({ rw: number; rb: number } | undefined)[]
  > = {
    header: () => header,
    standard: () => ratingsOf(games, { blend: { r: 0, b: 0 } }),
    blend: (p) => ratingsOf(games, { blend: { r: p.wr!, b: p.wb! } }),
    live: (p) => ratingsOf(games, { k: p.k }),
    "blend+live": (p) => ratingsOf(games, { blend: { r: p.wr!, b: p.wb! }, k: p.k }),
    kiming: (p) => ratingsOf(games, { kiming: { k: p.k!, kOff: p.ko! } }),
  };
  void kimTune;
  const grids: Record<string, Record<string, number>[]> = {
    header: [{}],
    standard: [{}],
    blend: [0.25, 0.5, 0.75].flatMap((wr) => [0.25, 0.5, 0.75].map((wb) => ({ wr, wb }))),
    live: [30, 45, 70, 100].map((k) => ({ k })),
    "blend+live": [],
    kiming: [30, 40, 60].flatMap((k) => [16, 30].map((ko) => ({ k, ko }))),
  };
  const all = games.map((_, i) => i);
  const ok = (rs: ({ rw: number; rb: number } | undefined)[]) => (i: number) => !!rs[i];
  const tuneIdx = all.filter(
    (i) => inW(TUNE)(games[i]!) && header[i] && games[i]!.we && games[i]!.be,
  );
  const testIdx = all.filter(
    (i) => inW(TEST)(games[i]!) && header[i] && games[i]!.we && games[i]!.be,
  );
  const T0 = [35, 400, Math.log(0.3), 0.15, -0.2, -0.4];
  const STEP = [20, 60, 0.3, 0.05, 0.2, 0.2];
  const chosen: Record<
    string,
    { p: Record<string, number>; t: number[]; rs: ReturnType<typeof ratingsOf> }
  > = {};
  for (const [name, grid] of Object.entries(grids)) {
    let g = grid;
    if (name === "blend+live") g = [{ ...chosen.blend!.p, ...chosen.live!.p }];
    let best: (typeof chosen)[string] | undefined;
    let bestLoss = Infinity;
    for (const p of g) {
      const rs = candidates[name]!(p);
      const rows = rowsOf(games, rs, new Set(tuneIdx.filter(ok(rs))));
      const t = minimize((x) => meanLoss(rows, x), T0, STEP, 400);
      const l = meanLoss(rows, t);
      console.error(`${name} ${JSON.stringify(p)}: tune ${l.toFixed(4)} on ${rows.length}`);
      if (l < bestLoss) {
        bestLoss = l;
        best = { p, t, rs };
      }
    }
    chosen[name] = best!;
  }
  // Test: the games every model has a rating for.
  const common = testIdx.filter((i) => Object.values(chosen).every((c) => !!c.rs[i]));
  const base = rowsOf(games, chosen.header!.rs, new Set(common));
  console.log(
    `\nTest window 2025-01 to 2026-11, ${common.length} games with both PGN ratings (all models rated both players).\n`,
  );
  console.log(
    "| Model | Settings (tuned on 2024) | 3-way log-loss | Δ vs header [95% CI] | Classical Δ | Rapid Δ | Blitz Δ |",
  );
  console.log("|---|---|--:|---|--:|--:|--:|");
  for (const [name, c] of Object.entries(chosen)) {
    const rows = rowsOf(games, c.rs, new Set(common));
    const l = meanLoss(rows, c.t);
    const d = name === "header" ? undefined : pairedEvents(base, chosen.header!.t, rows, c.t);
    const per = SPEEDS.map((sp) => {
      const a = base.filter((r) => r.speed === sp);
      const b = rows.filter((r) => r.speed === sp);
      if (name === "header") return `${a.length}`;
      const dd = pairedEvents(a, chosen.header!.t, b, c.t);
      return `${sg(dd.mean)} [${sg(dd.lo)}, ${sg(dd.hi)}]`;
    });
    console.log(
      `| ${name} | ${JSON.stringify(c.p)} θ=${c.t.map((x) => x.toFixed(2)).join("/")} | ${l.toFixed(4)} | ${d ? `${sg(d.mean)} [${sg(d.lo)}, ${sg(d.hi)}]` : "–"} | ${per.join(" | ")} |`,
    );
  }
}
