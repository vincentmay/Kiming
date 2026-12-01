/**
 * The backtest that decides whether a game added later shows Kiming's chances (RATINGS.md §5.4):
 * the shipped model (`strengthOptionsFor`, the study's settings) walked forward day by day over
 * the game's own results, and its chances scored on a test window against a coin and against
 * the old ratings (M0, Glicko-2). The gate: on the test window, the log-loss of the chances it
 * would show (`firm`) below a coin's 0.693 and below M0's on the same series, and their ECE no
 * worse than the games already shown (at most 0.10).
 *
 *   RATINGS_GAMES=valorant,dota2,r6siege node scripts/research/ratings/gate.ts [--test 2025-03-01] [--from 2023-01-01]
 *
 * Needs `results.jsonl` with every year (`pull.mjs`, after `backfill.ts` is done) and
 * `lineups.jsonl` (RATINGS.md §3.5). `--test` is the first day scored for the gate (default: the
 * last 21 months, as long as the study's tuning and test windows together); `--from` the first
 * day any chance is worked out (default: two years before `--test`; everything before it only
 * teaches the model). Nothing here changes `PREDICTED`: it prints what the switch would rest on.
 */

import { STRENGTH_MODEL, strengthOptionsFor } from "../../../packages/domain/src/predict/index.ts";
import { DAY, GAMES, type Res, loadResults } from "./data.ts";
import { intervalOf, pairedDiff, summarize } from "./metrics.ts";
import { type Row, production, strengthModel, walk } from "./models.ts";
import { lineupAt } from "./roster.ts";

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const dayOf = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY);
const all = loadResults();
const last = Math.max(...all.map((r) => r.day));
const TEST = arg("--test") ? dayOf(arg("--test")!) : last - 640;
const FROM = arg("--from") ? dayOf(arg("--from")!) : TEST - 730;
const ECE_MOST = 0.1;
const COIN = Math.log(2);

const fmt = (x: number, d = 4) => (Number.isFinite(x) ? x.toFixed(d) : "–");
const pct = (x: number) => `${(100 * x).toFixed(1)}%`;
const iso = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);

console.log(`Test window ${iso(TEST)} to ${iso(last)}; chances worked out from ${iso(FROM)}.\n`);
console.log(
  "| Game | Series (all years) | First | Test n | Shown | Log-loss shown [95% CI] | M0 same series | Δ vs M0 [95% CI] | ECE shown | Gate |",
);
console.log("|---|---:|---|---:|---:|---:|---:|---:|---:|---|");
for (const game of GAMES) {
  const results: Res[] = all.filter((r) => r.game === game);
  if (!results.length) {
    console.log(`| ${game} | 0 | – | – | – | – | – | – | – | no results in the copy |`);
    continue;
  }
  const t0 = Date.now();
  const shipped = strengthModel(
    "shipped",
    { ...STRENGTH_MODEL, ...strengthOptionsFor(game) },
    lineupAt,
  );
  const rows = walk(shipped, results, FROM).filter((r) => r.day >= TEST);
  const old = walk(production(), results, FROM).filter((r) => r.day >= TEST);
  const byKey = new Map(old.map((r) => [r.key, r]));
  const shown = rows.filter((r) => r.firm);
  const paired = shown.flatMap((r): [Row, Row][] => {
    const o = byKey.get(r.key);
    return o ? [[o, r]] : [];
  });
  const s = summarize(shown);
  const ci = intervalOf(shown);
  const m0 = summarize(paired.map(([o]) => o));
  const d = pairedDiff(
    paired.map(([o]) => o),
    paired.map(([, r]) => r),
  );
  const pass = ci.hi < COIN && d.hi < 0 && s.ece <= ECE_MOST;
  console.log(
    `| ${game} | ${results.length} | ${iso(results[0]!.day)} | ${rows.length} | ${pct(shown.length / Math.max(1, rows.length))} | ${fmt(s.logLoss)} [${fmt(ci.lo)}, ${fmt(ci.hi)}] | ${fmt(m0.logLoss)} | ${fmt(d.mean)} [${fmt(d.lo)}, ${fmt(d.hi)}] | ${fmt(s.ece, 3)} | ${pass ? "passes" : "does not pass"} (${((Date.now() - t0) / 1000).toFixed(0)} s) |`,
  );
}
console.log(
  "\nThe gate passes where the whole interval of the shown chances' log-loss is under a coin's, the whole interval of the difference to M0 is under 0, and the ECE is at most 0.10.",
);
