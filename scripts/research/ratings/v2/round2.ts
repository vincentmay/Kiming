/**
 * RATINGS-V2.md round 2 analyses over the cached walk rows (`core.ts run` first):
 *
 *   node round2.ts blend <smoother> <filter>        §4.6: shared w vs w per game; points vs chances
 *   node round2.ts stack <a> <b> <c>                 §4.6: a three-model pool, weights on tuning
 *   node round2.ts regions <base> <spec…>            §4.8: Δ on test, split by same/cross region
 *   node round2.ts stages <base> <spec…>             §4.9: Δ on test by stage and tier
 *   node round2.ts stagecal <spec>                   §4.9: are finals more/less predictable?
 *   node round2.ts final <smoother> <partner> [w]     §11: the proposed forecast vs shipped and M0
 *   node round2.ts versus <smoother> <b> <c>          §4.10: blend with b vs blend with c
 *   node round2.ts stagefit <spec>                   §4.9: does a stretch per stage help on test?
 *
 * Specs per game can differ: `lol=` prefixes are read as "League uses this spec instead", e.g.
 * `bt:h=180|lol=bt:h=180,lg=1.5`.
 */
import type { Game } from "../data.ts";
import { type Scored, pairedDiff, summarize } from "../metrics.ts";
import type { Row } from "../models.ts";
import { forecastOf } from "../../../../packages/domain/src/predict/forecast.ts";
import { SCALE } from "../../../../packages/domain/src/predict/forecast.ts";
import { ALL_GAMES, GAME_NAME, type Res2, ci, fmt, ofGame, stageOf } from "./common.ts";
import { rowsFor, testRows, tuneRows } from "./core.ts";
import { regionOf } from "./regions.ts";
import { platt, slopeCI } from "./scale.ts";

/** Games to run (env GAMES=cs2,lol; default all). */
const GAMES = process.env.GAMES ? (process.env.GAMES.split(",") as Game[]) : ALL_GAMES;

/** `a|lol=b`: spec a, or b for League. */
export const specFor = (spec: string, g: Game) => {
  const [base, ...over] = spec.split("|");
  for (const o of over) {
    const [k, v] = [o.slice(0, o.indexOf("=")), o.slice(o.indexOf("=") + 1)];
    if (k === g) return v;
  }
  return base!;
};
const rows = (g: Game, spec: string) => rowsFor(g, specFor(spec, g));
const lo = (p: number) => {
  const q = Math.min(1 - 1e-9, Math.max(1e-9, p));
  return Math.log(q / (1 - q));
};
const sig = (x: number) => 1 / (1 + Math.exp(-x));
const mixChances = (ra: Row[], rb: Row[], w: number): Row[] =>
  ra.map((r, i) => ({ ...r, p: sig(w * lo(r.p) + (1 - w) * lo(rb[i]!.p)) }));
/** Blend the points (map scale), keep the smoother's variance, then the series chance. */
const mixPoints = (ra: Row[], rb: Row[], w: number): Row[] =>
  ra.map((r, i) => {
    const d = w * r.d! + (1 - w) * rb[i]!.d!;
    const f = forecastOf(
      { rating: 1500 + SCALE * d, deviation: SCALE * Math.sqrt(r.v!) },
      { rating: 1500, deviation: 0 },
      r.bestOf,
    );
    return { ...r, p: f.draw ? f.win / (f.win + f.loss) : f.win };
  });
const ll = (r: Row[]) => summarize(r as Scored[]).logLoss;
const W = Array.from({ length: 21 }, (_, i) => i / 20);

function blend(a: string, b: string) {
  // Shared w: the one minimising the mean over games of each game's tuning log-loss.
  const per: Record<string, { A: Row[]; B: Row[] }> = {};
  for (const g of GAMES) per[g] = { A: rows(g, a), B: rows(g, b) };
  let shared = 1;
  let best = Infinity;
  for (const w of W) {
    const m = ALL_GAMES.reduce(
      (s, g) => s + ll(mixChances(tuneRows(per[g]!.A), tuneRows(per[g]!.B), w)),
      0,
    );
    if (m < best) [shared, best] = [w, m];
  }
  console.log(`Shared w chosen on 2022–2024 (mean of the games' log-loss): ${shared}\n`);
  console.log(
    "| Game | w per game (tuning) | Test: shared w vs smoother alone | Test: per-game w vs shared w | Test: points blend vs chances blend (shared w) | Max |Δp| points vs chances |",
  );
  console.log("|---|--:|---|---|---|--:|");
  for (const g of GAMES) {
    const { A, B } = per[g]!;
    let wg = 1;
    let bg = Infinity;
    for (const w of W) {
      const l = ll(mixChances(tuneRows(A), tuneRows(B), w));
      if (l < bg) [wg, bg] = [w, l];
    }
    const [ta, tb] = [testRows(A), testRows(B)];
    const sh = mixChances(ta, tb, shared);
    const pg = mixChances(ta, tb, wg);
    const pts = mixPoints(ta, tb, shared);
    let maxd = 0;
    for (let i = 0; i < sh.length; i++) maxd = Math.max(maxd, Math.abs(sh[i]!.p - pts[i]!.p));
    console.log(
      `| ${GAME_NAME[g]} | ${wg} | ${ci(pairedDiff(ta as Scored[], sh as Scored[]))} | ${ci(pairedDiff(sh as Scored[], pg as Scored[]))} | ${ci(pairedDiff(sh as Scored[], pts as Scored[]))} | ${(100 * maxd).toFixed(1)} pts |`,
    );
  }
}

function stack(specs: string[]) {
  // Weights on the simplex (step 0.1), chosen on tuning per game and shared; log-odds pool.
  const grid: number[][] = [];
  const st = 10;
  for (let i = 0; i <= st; i++)
    for (let j = 0; j <= st - i; j++) grid.push([i / st, j / st, (st - i - j) / st]);
  const mix = (rs: Row[][], w: number[]) =>
    rs[0]!.map((r, k) => ({ ...r, p: sig(w.reduce((s, wi, m) => s + wi * lo(rs[m]![k]!.p), 0)) }));
  const per = Object.fromEntries(ALL_GAMES.map((g) => [g, specs.map((s) => rows(g, s))]));
  let shared = grid[0]!;
  let best = Infinity;
  for (const w of grid) {
    const m = ALL_GAMES.reduce((s, g) => s + ll(mix(per[g]!.map(tuneRows), w)), 0);
    if (m < best) [shared, best] = [w, m];
  }
  console.log(`Shared weights (${specs.join(", ")}) chosen on tuning: ${shared.join(" / ")}\n`);
  console.log(
    "| Game | Weights per game (tuning) | Test Δ shared 3-pool vs first alone | Test Δ per-game vs shared |",
  );
  console.log("|---|---|---|---|");
  for (const g of GAMES) {
    const rs = per[g]!;
    let wg = grid[0]!;
    let bg = Infinity;
    for (const w of grid) {
      const l = ll(mix(rs.map(tuneRows), w));
      if (l < bg) [wg, bg] = [w, l];
    }
    const te = rs.map(testRows);
    const sh = mix(te, shared);
    console.log(
      `| ${GAME_NAME[g]} | ${wg.join(" / ")} | ${ci(pairedDiff(te[0] as Scored[], sh as Scored[]))} | ${ci(pairedDiff(sh as Scored[], mix(te, wg) as Scored[]))} |`,
    );
  }
}

/** Each team's region as of a day: the region of most of its tagged series in the year before. */
function regionIndex(g: Game) {
  const res = ofGame(g);
  const byKey = new Map(res.map((r) => [r.key, r]));
  const hist = new Map<string, { day: number; reg: string }[]>();
  for (const r of res) {
    const reg = regionOf(r.label, g);
    if (!reg) continue;
    for (const t of [r.a, r.b]) {
      const l = hist.get(t) ?? [];
      l.push({ day: r.day, reg });
      hist.set(t, l);
    }
  }
  const at = (t: string, day: number) => {
    const c: Record<string, number> = {};
    for (const h of hist.get(t) ?? [])
      if (h.day < day && h.day >= day - 365) c[h.reg] = (c[h.reg] ?? 0) + 1;
    const e = Object.entries(c).sort((x, y) => y[1] - x[1]);
    return e[0]?.[0];
  };
  return { byKey, at };
}

function regions(base: string, specs: string[]) {
  console.log(
    `| Game | Model | Test Δ vs ${base}: all | same region | different regions | a side's region unknown | n same / cross / unknown |`,
  );
  console.log("|---|---|---|---|---|---|---|");
  for (const g of GAMES) {
    const { at } = regionIndex(g);
    let B: Row[];
    try {
      B = testRows(rows(g, base));
    } catch {
      continue;
    }
    const kind = B.map((r) => {
      const ra = at(r.a, r.day);
      const rb = at(r.b, r.day);
      return !ra || !rb ? "u" : ra === rb ? "s" : "x";
    });
    for (const s of specs) {
      let S: Row[];
      try {
        S = testRows(rows(g, s));
      } catch {
        continue;
      }
      const part = (k: string) => {
        const idx = kind.map((x, i) => (x === k ? i : -1)).filter((i) => i >= 0);
        if (idx.length < 30) return "–";
        return ci(pairedDiff(idx.map((i) => B[i]!) as Scored[], idx.map((i) => S[i]!) as Scored[]));
      };
      const n = ["s", "x", "u"].map((k) => kind.filter((x) => x === k).length).join(" / ");
      console.log(
        `| ${GAME_NAME[g]} | ${specFor(s, g)} | ${ci(pairedDiff(B as Scored[], S as Scored[]))} | ${part("s")} | ${part("x")} | ${part("u")} | ${n} |`,
      );
    }
  }
}

function stages(base: string, specs: string[]) {
  console.log(
    `| Game | Model | Test Δ vs ${base}: all | tier S–A | finals | playoffs (last stage) | groups / regular |`,
  );
  console.log("|---|---|---|---|---|---|---|");
  for (const g of GAMES) {
    const byKey = new Map(ofGame(g).map((r) => [r.key, r]));
    let B: Row[];
    try {
      B = testRows(rows(g, base));
    } catch {
      continue;
    }
    const stage = B.map((r) => stageOf(byKey.get(r.key)! as Res2));
    for (const s of specs) {
      let S: Row[];
      try {
        S = testRows(rows(g, s));
      } catch {
        continue;
      }
      const part = (keep: (i: number) => boolean) => {
        const idx = B.map((_, i) => i).filter(keep);
        if (idx.length < 30) return "–";
        return ci(pairedDiff(idx.map((i) => B[i]!) as Scored[], idx.map((i) => S[i]!) as Scored[]));
      };
      console.log(
        `| ${GAME_NAME[g]} | ${specFor(s, g)} | ${ci(pairedDiff(B as Scored[], S as Scored[]))} | ${part((i) => B[i]!.tier === "s" || B[i]!.tier === "a")} | ${part((i) => stage[i] === "final")} | ${part((i) => stage[i] === "playoff")} | ${part((i) => stage[i] === "group")} |`,
      );
    }
  }
}

/** Are big matches different? Calibration slope and favourite's bias by stage, 2022–2026. */
function stagecal(spec: string) {
  console.log(
    "| Game | Stage | n | Slope b [95% CI] | Favourite's wins − chance (pts) [95% CI] | Log-loss |",
  );
  console.log("|---|---|--:|---|---|--:|");
  for (const g of GAMES) {
    const byKey = new Map(ofGame(g).map((r) => [r.key, r]));
    const R = rows(g, spec).filter((r) => r.day >= 0);
    for (const st of ["final", "playoff", "group"] as const) {
      const part = R.filter((r) => stageOf(byKey.get(r.key)! as Res2) === st);
      if (part.length < 50) continue;
      const s = slopeCI(part);
      // Favourite's excess: mean over series of (fav won − fav's chance), bootstrap by row.
      const ex = part.map((r) => (r.p >= 0.5 ? r.y - r.p : 1 - r.y - (1 - r.p)));
      const m = ex.reduce((a, b) => a + b, 0) / ex.length;
      const sd = Math.sqrt(ex.reduce((a, b) => a + (b - m) ** 2, 0) / (ex.length - 1) / ex.length);
      console.log(
        `| ${GAME_NAME[g]} | ${st} | ${part.length} | ${s.b.toFixed(2)} [${s.lo.toFixed(2)}, ${s.hi.toFixed(2)}] | ${(100 * m).toFixed(1)} [${(100 * (m - 1.96 * sd)).toFixed(1)}, ${(100 * (m + 1.96 * sd)).toFixed(1)}] | ${fmt(ll(part))} |`,
      );
    }
  }
  void platt;
}

/**
 * `stagefit <spec>`: §4.9's remedy test. A Platt stretch of the series log-odds per stage
 * (final / playoff / group), fitted on 2022–2024, scored on 2025–2026 against one stretch for
 * all and against none. Negative Δ: knowing the stage helps the forecast.
 */
function stagefit(spec: string) {
  console.log(
    "| Game | Stretch per stage, tuning (a, b) | Test n (finals) | Δ vs none [95% CI] | Δ vs one stretch [95% CI] |",
  );
  console.log("|---|---|--:|---|---|");
  for (const g of GAMES) {
    let R: Row[];
    try {
      R = rows(g, spec);
    } catch {
      continue;
    }
    const byKey = new Map(ofGame(g).map((r) => [r.key, r]));
    const st = (r: Row) => stageOf(byKey.get(r.key)! as Res2);
    const tune = tuneRows(R);
    const test = testRows(R);
    const fit = new Map<string, [number, number]>();
    for (const k of ["final", "playoff", "group"]) {
      const part = tune.filter((r) => st(r) === k);
      fit.set(k, part.length >= 50 ? platt(part) : [0, 1]);
    }
    const one = platt(tune);
    const apply = (r: Row, [a, b]: [number, number]) => ({
      ...r,
      p: 1 / (1 + Math.exp(-(a + b * lo(r.p)))),
    });
    const per = test.map((r) => apply(r, fit.get(st(r))!));
    const all = test.map((r) => apply(r, one));
    const cells = ["final", "playoff", "group"]
      .map((k) => `${k[0]} ${fit.get(k)![0].toFixed(2)}, ${fit.get(k)![1].toFixed(2)}`)
      .join("; ");
    console.log(
      `| ${GAME_NAME[g]} | ${cells} | ${test.length} (${test.filter((r) => st(r) === "final").length}) | ${ci(pairedDiff(test as Scored[], per as Scored[]))} | ${ci(pairedDiff(all as Scored[], per as Scored[]))} |`,
    );
  }
}

/**
 * `versus <smoother> <b> <c>`: §4.10's head-to-head of two partners for the smoother: the blend
 * smoother+b against smoother+c, each with its own shared w chosen on 2022–2024; paired test Δ
 * (negative: the blend with c is better).
 */
function versus(a: string, b: string, c: string) {
  const sharedW = (x: string) => {
    let best = 1;
    let bl = Infinity;
    for (const w of W) {
      const m = GAMES.reduce(
        (s, g) => s + ll(mixChances(tuneRows(rows(g, a)), tuneRows(rows(g, x)), w)),
        0,
      );
      if (m < bl) [best, bl] = [w, m];
    }
    return best;
  };
  const wb = sharedW(b);
  const wc = sharedW(c);
  console.log(`Shared w: with ${b} ${wb}; with ${c} ${wc}
`);
  console.log(
    `| Game | Test log-loss, smoother + first | smoother + second | Δ second vs first [95% CI] |`,
  );
  console.log("|---|--:|--:|---|");
  for (const g of GAMES) {
    const A = testRows(rows(g, a));
    const B = mixChances(A, testRows(rows(g, b)), wb);
    const C = mixChances(A, testRows(rows(g, c)), wc);
    console.log(
      `| ${GAME_NAME[g]} | ${fmt(ll(B))} | ${fmt(ll(C))} | ${ci(pairedDiff(B as Scored[], C as Scored[]))} |`,
    );
  }
}

/**
 * `final <smoother> <partner> <w>`: §11's proposed forecast (w · smoother + (1 − w) · partner on
 * the log-odds) on the test window, against the shipped model and the site before 2026-12 (M0).
 */
function final(a: string, b: string, w: number) {
  console.log(
    `| Game | Test log-loss | Δ vs shipped [95% CI] | Δ vs M0 [95% CI] | Calibration slope [95% CI] |`,
  );
  console.log("|---|--:|---|---|---|");
  for (const g of GAMES) {
    const F = mixChances(testRows(rows(g, a)), testRows(rows(g, b)), w);
    const S = testRows(rowsFor(g, "ship"));
    const M = testRows(rowsFor(g, "M0"));
    const sl = slopeCI(F);
    console.log(
      `| ${GAME_NAME[g]} | ${fmt(ll(F))} | ${ci(pairedDiff(S as Scored[], F as Scored[]))} | ${ci(pairedDiff(M as Scored[], F as Scored[]))} | ${sl.b.toFixed(2)} [${sl.lo.toFixed(2)}, ${sl.hi.toFixed(2)}] |`,
    );
  }
}

if (import.meta.main) {
  const [cmd, ...a] = process.argv.slice(2);
  if (cmd === "blend") blend(a[0]!, a[1]!);
  else if (cmd === "stack") stack(a);
  else if (cmd === "regions") regions(a[0]!, a.slice(1));
  else if (cmd === "stages") stages(a[0]!, a.slice(1));
  else if (cmd === "stagecal") stagecal(a[0]!);
  else if (cmd === "stagefit") stagefit(a[0]!);
  else if (cmd === "final") final(a[0]!, a[1]!, Number(a[2] ?? 0.7));
  else if (cmd === "versus") versus(a[0]!, a[1]!, a[2]!);
  else console.error("usage: round2.ts blend|stack|regions|stages|stagecal …");
}
