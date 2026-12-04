/**
 * RATINGS-V2.md round 2, §3.5: how far does the top of each game's scale drift from year to year
 * on the 1500 anchor? From the month-end tables `eras.ts` wrote (two-sided smoother): per
 * calendar year, the mean rating of the top 10 placed teams over its month-ends; then the range
 * (max − min) of those yearly means. Large ranges mean an absolute level ("2000") does not mean
 * the same thing in different years.
 *
 *   node scripts/research/ratings/v2/anchor.ts
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DATA } from "../data.ts";
import { ALL_GAMES, DAY, GAME_NAME } from "./common.ts";

console.log(
  "| Game | Years | Yearly mean of the top 10 (first → last; lowest, highest) | Range (points) | #1 − #10, median month (points) |",
);
console.log("|---|--:|---|--:|--:|");
for (const g of ALL_GAMES) {
  const f = join(DATA, `eras-${g}.json`);
  if (!existsSync(f)) continue;
  const { months } = JSON.parse(readFileSync(f, "utf8")) as {
    months: { day: number; top: { rating: number }[] }[];
  };
  const byYear = new Map<number, number[]>();
  const gaps: number[] = [];
  for (const m of months) {
    if (m.top.length < 10) continue;
    const y = new Date(m.day * DAY).getUTCFullYear();
    const top = m.top.slice(0, 10).map((t) => t.rating);
    byYear.set(y, [...(byYear.get(y) ?? []), top.reduce((a, b) => a + b, 0) / 10]);
    gaps.push(top[0]! - top[9]!);
  }
  const ys = [...byYear]
    .filter(([, v]) => v.length >= 6)
    .map(([y, v]) => [y, v.reduce((a, b) => a + b, 0) / v.length] as const);
  const vals = ys.map(([, v]) => v);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  gaps.sort((a, b) => a - b);
  console.log(
    `| ${GAME_NAME[g]} | ${ys[0]![0]}–${ys[ys.length - 1]![0]} | ${Math.round(vals[0]!)} → ${Math.round(vals[vals.length - 1]!)}; ${Math.round(lo)}, ${Math.round(hi)} | ${Math.round(hi - lo)} | ${Math.round(gaps[Math.floor(gaps.length / 2)]!)} |`,
  );
}
