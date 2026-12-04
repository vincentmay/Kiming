/**
 * RATINGS-V2.md §9: how big a rating history is, kept three ways, for every year of the six
 * games: a point per team per week while it is rated (from its first series to 26 weeks after
 * its last), a point per team per day it played (the update a match day makes), and a point per
 * series and side. And how long a full rebuild of the weekly history takes (from `monthly.ts`'s
 * timing, scaled).
 *
 *   node scripts/research/ratings/v2/history-size.ts
 */
import { ALL_GAMES, GAME_NAME, ofGame } from "./common.ts";

console.log(
  "\n| Game | Teams | Series | Team-weeks (rated span + 26 weeks) | Team match-days | Series × 2 sides |",
);
console.log("|---|--:|--:|--:|--:|--:|");
let tw = 0;
let td = 0;
let ss = 0;
for (const g of ALL_GAMES) {
  const rs = ofGame(g);
  const first = new Map<string, number>();
  const last = new Map<string, number>();
  const days = new Set<string>();
  for (const r of rs)
    for (const t of [r.a, r.b]) {
      if (!first.has(t)) first.set(t, r.day);
      last.set(t, r.day);
      days.add(`${t}|${r.day}`);
    }
  let weeks = 0;
  for (const [t, f] of first) weeks += Math.floor((last.get(t)! - f) / 7) + 1 + 26;
  tw += weeks;
  td += days.size;
  ss += rs.length * 2;
  console.log(
    `| ${GAME_NAME[g]} | ${first.size} | ${rs.length} | ${weeks} | ${days.size} | ${rs.length * 2} |`,
  );
}
console.log(`| All | | | ${tw} | ${td} | ${ss} |`);
