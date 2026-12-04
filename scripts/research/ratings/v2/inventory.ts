/**
 * RATINGS-V2.md §2.1: what the data holds, per game and year.
 *
 *   node scripts/research/ratings/v2/inventory.ts
 */
import { ALL_GAMES, GAME_NAME, TEST_FROM, TUNE_FROM, lineupAt, loadAll } from "./common.ts";

const all = loadAll();
console.log(`results: ${all.length}`);
console.log(
  "\n| Game | Series | Teams | First | Warm-up | Tuning | Test | Decided | LAN known | LAN share | League known | Both line-ups | Bo1/Bo3/Bo5 |",
);
console.log("|---|--:|--:|---|--:|--:|--:|--:|--:|--:|--:|--:|---|");
for (const g of ALL_GAMES) {
  const rs = all.filter((r) => r.game === g);
  const teams = new Set(rs.flatMap((r) => [r.a, r.b]));
  const first = new Date(rs[0]!.at).toISOString().slice(0, 10);
  const warm = rs.filter((r) => r.day < TUNE_FROM).length;
  const tune = rs.filter((r) => r.day >= TUNE_FROM && r.day < TEST_FROM).length;
  const test = rs.filter((r) => r.day >= TEST_FROM).length;
  const decided = rs.filter((r) => r.winner !== undefined).length;
  const lanKnown = rs.filter((r) => r.lan !== undefined);
  const lanShare = lanKnown.filter((r) => r.lan).length / Math.max(1, lanKnown.length);
  const league = rs.filter((r) => r.league).length;
  const recent = rs.filter((r) => r.day >= TUNE_FROM);
  const both = recent.filter((r) => lineupAt(r.a, r.day) && lineupAt(r.b, r.day)).length;
  const bo = [1, 3, 5].map((b) => rs.filter((r) => r.bestOf === b).length).join(" / ");
  console.log(
    `| ${GAME_NAME[g]} | ${rs.length} | ${teams.size} | ${first} | ${warm} | ${tune} | ${test} | ${((decided / rs.length) * 100).toFixed(1)}% | ${((lanKnown.length / rs.length) * 100).toFixed(0)}% | ${(lanShare * 100).toFixed(0)}% | ${((league / rs.length) * 100).toFixed(0)}% | ${((both / Math.max(1, recent.length)) * 100).toFixed(0)}% (2022+) | ${bo} |`,
  );
}
console.log("\nSeries per year:");
const years = [...new Set(all.map((r) => new Date(r.at).getUTCFullYear()))].sort();
console.log(`| Year | ${ALL_GAMES.map((g) => GAME_NAME[g]).join(" | ")} |`);
console.log(`|---|${ALL_GAMES.map(() => "--:").join("|")}|`);
for (const y of years)
  console.log(
    `| ${y} | ${ALL_GAMES.map((g) => all.filter((r) => r.game === g && new Date(r.at).getUTCFullYear() === y).length).join(" | ")} |`,
  );
console.log("\nTiers (all years):");
for (const g of ALL_GAMES) {
  const rs = all.filter((r) => r.game === g);
  const t = new Map<string, number>();
  for (const r of rs) t.set(r.tier || "?", (t.get(r.tier || "?") ?? 0) + 1);
  console.log(
    `${GAME_NAME[g]}: ${[...t]
      .sort()
      .map(([k, v]) => `${k} ${v}`)
      .join(", ")}`,
  );
}
