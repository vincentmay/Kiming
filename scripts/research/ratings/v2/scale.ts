/**
 * RATINGS-V2.md §3: one scale for every game? What a gap in points means in each game, whether
 * each game's chances are calibrated on the shared logistic scale, and how the top of each
 * table looks on it.
 *
 *   node scripts/research/ratings/v2/scale.ts slope [spec]   # calibration slope per game and window
 *   node scripts/research/ratings/v2/scale.ts top [iso-date] # each game's table as of a day
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DATA, type Game } from "../data.ts";
import type { Month } from "./monthly.ts";
import { rng } from "../metrics.ts";
import type { Row } from "../models.ts";
import { seriesOutcome } from "../../../../packages/domain/src/predict/series.ts";
import { SCALE } from "../../../../packages/domain/src/predict/forecast.ts";
import { SETTLED, Strengths } from "../../../../packages/domain/src/predict/strength.ts";
import { ALL_GAMES, DAY, GAME_NAME, REACH_DAYS, lineupAt, ofGame } from "./common.ts";
import { rowsFor, testRows, tuneRows } from "./core.ts";
import { Phi } from "./filters.ts";

/** Logistic recalibration y ~ σ(a + b · logit p) by Newton; returns [a, b]. */
export function platt(rows: readonly { p: number; y: number }[]): [number, number] {
  let a = 0;
  let b = 1;
  for (let it = 0; it < 30; it++) {
    let g0 = 0;
    let g1 = 0;
    let h00 = 0;
    let h01 = 0;
    let h11 = 0;
    for (const r of rows) {
      const p = Math.min(1 - 1e-9, Math.max(1e-9, r.p));
      const x = Math.log(p / (1 - p));
      const q = 1 / (1 + Math.exp(-(a + b * x)));
      const e = q - r.y;
      g0 += e;
      g1 += e * x;
      const w = q * (1 - q);
      h00 += w;
      h01 += w * x;
      h11 += w * x * x;
    }
    const det = h00 * h11 - h01 * h01;
    const da = (h11 * g0 - h01 * g1) / det;
    const db = (h00 * g1 - h01 * g0) / det;
    a -= da;
    b -= db;
    if (Math.abs(da) + Math.abs(db) < 1e-9) break;
  }
  return [a, b];
}

/** The slope with a 95% interval from a bootstrap over weeks. */
export function slopeCI(rows: readonly Row[], resamples = 300) {
  const weeks = new Map<number, Row[]>();
  for (const r of rows) weeks.set(r.week, [...(weeks.get(r.week) ?? []), r]);
  const blocks = [...weeks.values()];
  const rnd = rng(3);
  const bs: number[] = [];
  for (let k = 0; k < resamples; k++) {
    const sample: Row[] = [];
    for (let i = 0; i < blocks.length; i++)
      sample.push(...blocks[Math.floor(rnd() * blocks.length)]!);
    bs.push(platt(sample)[1]);
  }
  bs.sort((x, y) => x - y);
  return {
    b: platt(rows)[1],
    lo: bs[Math.floor(0.025 * resamples)]!,
    hi: bs[Math.floor(0.975 * resamples)]!,
  };
}

function slope(spec: string) {
  console.log(
    `\n| Game | Window | n | Calibration slope b [95% CI] (1 = calibrated; < 1 over-confident) |`,
  );
  console.log("|---|---|--:|---|");
  for (const g of ALL_GAMES) {
    const rows = rowsFor(g, spec);
    for (const [w, r] of [
      ["tuning", tuneRows(rows)],
      ["test", testRows(rows)],
    ] as const) {
      const s = slopeCI(r);
      console.log(
        `| ${GAME_NAME[g]} | ${w} | ${r.length} | ${s.b.toFixed(3)} [${s.lo.toFixed(3)}, ${s.hi.toFixed(3)}] |`,
      );
    }
  }
}

/** Fits a game as production does on `day` and returns the model. */
export function fitAt(game: Game, day: number): Strengths {
  const m = new Strengths(game === "lol" ? { leagueSd: 1.5 } : {});
  for (const r of ofGame(game)) {
    if (r.day >= day || r.day < day - REACH_DAYS) continue;
    m.add({
      at: r.at,
      teams: [r.a, r.b],
      score: r.score,
      winner: r.winner,
      tier: r.tier,
      league: game === "lol" ? r.league : undefined,
      lineups: [lineupAt(r.a, r.day), lineupAt(r.b, r.day)],
    });
  }
  m.fit(day * DAY);
  return m;
}

function top(iso: string) {
  const day = Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY);
  const now = day * DAY;
  const names = new Map<string, string>();
  for (const r of ofGame("cs2").concat(...ALL_GAMES.slice(1).map((g) => ofGame(g)))) {
    names.set(r.a, r.names[0]);
    names.set(r.b, r.names[1]);
  }
  console.log(
    `\nTables as of ${iso} (shipped model, placed teams: deviation < ${SETTLED}, played within 180 days).\n`,
  );
  console.log(
    "| Game | Placed | #1 | #2 | Gap #1–#2 | #1 wins a map / Bo3 vs #2 | P(#1 really ahead of #2) | Gap #1–#10 | #1 wins a map vs #10 | SD of placed | SD of top 20 |",
  );
  console.log("|---|--:|---|---|--:|---|--:|--:|--:|--:|--:|");
  const tops: Record<string, unknown> = {};
  for (const g of ALL_GAMES) {
    const m = fitAt(g, day);
    const placed = m
      .strengths()
      .filter((s) => s.deviation < SETTLED && now - s.lastPlayed <= 180 * DAY)
      .sort((x, y) => y.rating - x.rating);
    if (placed.length < 10) {
      console.log(`| ${GAME_NAME[g]} | ${placed.length} | – |`);
      continue;
    }
    const [a, b] = placed;
    const t10 = placed[9]!;
    const gap = a!.rating - b!.rating;
    const pm = 1 / (1 + Math.exp(-gap / SCALE));
    const p3 = seriesOutcome(pm, 3).win;
    const pAhead = Phi(gap / Math.hypot(a!.deviation, b!.deviation));
    const g10 = a!.rating - t10.rating;
    const sd = (xs: number[]) => {
      const m0 = xs.reduce((s, x) => s + x, 0) / xs.length;
      return Math.sqrt(xs.reduce((s, x) => s + (x - m0) ** 2, 0) / xs.length);
    };
    console.log(
      `| ${GAME_NAME[g]} | ${placed.length} | ${names.get(a!.team)} ${a!.rating.toFixed(0)} ± ${a!.deviation.toFixed(0)} | ${names.get(b!.team)} ${b!.rating.toFixed(0)} ± ${b!.deviation.toFixed(0)} | ${gap.toFixed(0)} | ${(100 * pm).toFixed(0)}% / ${(100 * p3).toFixed(0)}% | ${(100 * pAhead).toFixed(0)}% | ${g10.toFixed(0)} | ${(100 / (1 + Math.exp(-g10 / SCALE))).toFixed(0)}% | ${sd(placed.map((s) => s.rating)).toFixed(0)} | ${sd(placed.slice(0, 20).map((s) => s.rating)).toFixed(0)} |`,
    );
    tops[g] = placed.slice(0, 20).map((s) => ({
      name: names.get(s.team),
      rating: Math.round(s.rating),
      deviation: Math.round(s.deviation),
    }));
  }
  console.log(
    `\n<details><summary>Top 20 per game</summary>\n\n\`\`\`json\n${JSON.stringify(tops, null, 1)}\n\`\`\`\n</details>`,
  );
}

if (import.meta.main) {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === "slope") slope(arg ?? "ship");
  else if (cmd === "top") top(arg ?? "2026-12-01");
  else if (cmd !== "leads") console.error("usage: scale.ts slope|top|leads");
}

/**
 * `scale.ts leads`: from the monthly tables (`monthly.ts`), each game's lead of #1 over #2 at
 * every month's end since 2020 (placed teams: deviation < 75, played within 180 days): median,
 * largest, and what the largest means as a chance to win a map and a best of three.
 */
export function leads() {
  const months = JSON.parse(readFileSync(join(DATA, "v2-monthly.json"), "utf8")) as Month[];
  console.log(
    "\n| Game | Month-ends | Median lead #1–#2 | Largest lead (month, #1 over #2) | …as map / Bo3 chance | Median gap #1–#10 |",
  );
  console.log("|---|--:|--:|---|---|--:|");
  for (const g of ALL_GAMES) {
    const ms = months.filter((m) => m.game === g && m.iso >= "2020-01-01");
    const leadsOf: { lead: number; m: Month; a: string; b: string; g10: number }[] = [];
    for (const m of ms) {
      const placed = m.rows.filter((r) => r.deviation < SETTLED && m.day - r.lastPlayed <= 180);
      if (placed.length < 10) continue;
      leadsOf.push({
        lead: placed[0]!.rating - placed[1]!.rating,
        m,
        a: placed[0]!.name,
        b: placed[1]!.name,
        g10: placed[0]!.rating - placed[9]!.rating,
      });
    }
    if (!leadsOf.length) continue;
    const sorted = [...leadsOf].sort((x, y) => x.lead - y.lead);
    const med = sorted[Math.floor(sorted.length / 2)]!.lead;
    const max = sorted.at(-1)!;
    const g10 = [...leadsOf].sort((x, y) => x.g10 - y.g10)[Math.floor(leadsOf.length / 2)]!.g10;
    const pm = 1 / (1 + Math.exp(-max.lead / SCALE));
    console.log(
      `| ${GAME_NAME[g]} | ${leadsOf.length} | ${med.toFixed(0)} | ${max.lead.toFixed(0)} (${max.m.iso}, ${max.a} over ${max.b}) | ${(100 * pm).toFixed(0)}% / ${(100 * seriesOutcome(pm, 3).win).toFixed(0)}% | ${g10.toFixed(0)} |`,
    );
  }
}
if (import.meta.main && process.argv[2] === "leads") leads();
