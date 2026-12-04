/**
 * RATINGS-V2.md §7: does anything on top of the predictive strength predict? Form (results
 * against expectation over the last five series), momentum within an event (the last series of
 * the same event won or lost), and streaks (wins or losses in a row). Each is added to the
 * model's log-odds in a logistic regression, y ~ σ(a · logit p + β · (x_A − x_B)); β > 0 means it
 * carries information the strength lacks. 95% intervals from a bootstrap over weeks.
 *
 *   node scripts/research/ratings/v2/power.ts [spec]
 */
import type { Game } from "../data.ts";
import { rng } from "../metrics.ts";
import type { Row } from "../models.ts";
import { ALL_GAMES, GAME_NAME, ofGame } from "./common.ts";
import { rowsFor, testRows, tuneRows } from "./core.ts";

interface X {
  z: number;
  x: number;
  y: number;
  week: number;
}

function fit2(xs: readonly X[]): [number, number] {
  let a = 1;
  let b = 0;
  for (let it = 0; it < 25; it++) {
    let g0 = 0;
    let g1 = 0;
    let h00 = 0;
    let h01 = 0;
    let h11 = 0;
    for (const r of xs) {
      const q = 1 / (1 + Math.exp(-(a * r.z + b * r.x)));
      const e = q - r.y;
      const w = q * (1 - q);
      g0 += e * r.z;
      g1 += e * r.x;
      h00 += w * r.z * r.z;
      h01 += w * r.z * r.x;
      h11 += w * r.x * r.x;
    }
    const det = h00 * h11 - h01 * h01;
    if (!(Math.abs(det) > 1e-12)) break;
    const da = (h11 * g0 - h01 * g1) / det;
    const db = (h00 * g1 - h01 * g0) / det;
    a -= da;
    b -= db;
    if (Math.abs(da) + Math.abs(db) < 1e-8) break;
  }
  return [a, b];
}

function betaCI(xs: X[], resamples = 200) {
  const weeks = new Map<number, X[]>();
  for (const x of xs) weeks.set(x.week, [...(weeks.get(x.week) ?? []), x]);
  const blocks = [...weeks.values()];
  const rnd = rng(13);
  const bs: number[] = [];
  for (let k = 0; k < resamples; k++) {
    const s: X[] = [];
    for (let i = 0; i < blocks.length; i++) s.push(...blocks[Math.floor(rnd() * blocks.length)]!);
    bs.push(fit2(s)[1]);
  }
  bs.sort((p, q) => p - q);
  return {
    b: fit2(xs)[1],
    lo: bs[Math.floor(0.025 * resamples)]!,
    hi: bs[Math.floor(0.975 * resamples)]!,
  };
}

function features(game: Game, rows: Row[]) {
  const ev = new Map(ofGame(game).map((r) => [r.key, r.event] as const));
  const form = new Map<string, number[]>();
  const streak = new Map<string, number>();
  const lastInEvent = new Map<string, number>(); // team|event → +1 / −1
  const out: { form: X[]; momentum: X[]; streak: X[] } = { form: [], momentum: [], streak: [] };
  let i = 0;
  while (i < rows.length) {
    let j = i;
    while (j < rows.length && rows[j]!.day === rows[i]!.day) j++;
    const day = rows.slice(i, j);
    for (const r of day) {
      const p = Math.min(1 - 1e-9, Math.max(1e-9, r.p));
      const z = Math.log(p / (1 - p));
      const f = (t: string) => (form.get(t) ?? []).slice(-5).reduce((s, x) => s + x, 0);
      out.form.push({ z, x: f(r.a) - f(r.b), y: r.y, week: r.week });
      const e = ev.get(r.key);
      const m = (t: string) => (e ? (lastInEvent.get(`${t}|${e}`) ?? 0) : 0);
      out.momentum.push({ z, x: m(r.a) - m(r.b), y: r.y, week: r.week });
      const s = (t: string) => Math.max(-5, Math.min(5, streak.get(t) ?? 0));
      out.streak.push({ z, x: s(r.a) - s(r.b), y: r.y, week: r.week });
    }
    for (const r of day) {
      for (const [t, won, p] of [
        [r.a, r.y, r.p],
        [r.b, 1 - r.y, 1 - r.p],
      ] as const) {
        form.set(t, [...(form.get(t) ?? []).slice(-9), won - p]);
        const st = streak.get(t) ?? 0;
        streak.set(t, won ? (st > 0 ? st + 1 : 1) : st < 0 ? st - 1 : -1);
        const e = ev.get(r.key);
        if (e) lastInEvent.set(`${t}|${e}`, won ? 1 : -1);
      }
    }
    i = j;
  }
  return out;
}

if (import.meta.main) {
  const spec = process.argv[2] ?? "ship";
  console.log(
    `\nβ on top of ${spec}'s log-odds, 2022-01 to 2026-11 (tuning and test windows). Units: form per series of surprise (won − chance) over the last five; momentum per series won (+1) or lost (−1) last in the same event; streak per win (or loss, −1) in a row, capped at 5.\n`,
  );
  console.log("| Game | n | Form β [95% CI] | Momentum β [95% CI] | Streak β [95% CI] |");
  console.log("|---|--:|---|---|---|");
  for (const g of ALL_GAMES) {
    const all = rowsFor(g, spec);
    const rows = [...tuneRows(all), ...testRows(all)];
    const f = features(g, rows);
    const c = (k: keyof typeof f) => {
      const r = betaCI(f[k]);
      const s = (x: number) => (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(3);
      return `${s(r.b)} [${s(r.lo)}, ${s(r.hi)}]`;
    };
    console.log(
      `| ${GAME_NAME[g]} | ${rows.length} | ${c("form")} | ${c("momentum")} | ${c("streak")} |`,
    );
  }
}
