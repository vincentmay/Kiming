/**
 * PLAYER-RATINGS.md §4: what the per-map data holds, per game and year.
 *
 *   RATINGS_DATA=~/kiming-ratings-data node scripts/research/ratings/players/inventory.ts [dota2|lol]
 */
import { type PGame, loadGame, settleRoles, yearOf } from "./load.ts";

for (const g of (process.argv[2] ? [process.argv[2]] : ["dota2", "lol"]) as PGame[]) {
  const t0 = Date.now();
  const maps = loadGame(g);
  settleRoles(maps);
  console.log(
    `\n${g}: ${maps.length} maps, loaded in ${((Date.now() - t0) / 1000).toFixed(0)} s\n`,
  );
  console.log(
    "| Year | Maps | Teams | Players | Players with 20+ maps | Median maps per player | Roles distinct per side |",
  );
  console.log("|---|--:|--:|--:|--:|--:|--:|");
  const years = [...new Set(maps.map((m) => yearOf(m.day)))].sort();
  for (const y of years) {
    const ms = maps.filter((m) => yearOf(m.day) === y);
    const teams = new Set(ms.flatMap((m) => m.teams));
    const per = new Map<string, number>();
    let distinct = 0;
    for (const m of ms) {
      for (const l of m.lines) per.set(l.player, (per.get(l.player) ?? 0) + 1);
      for (const s of [0, 1])
        if (new Set(m.lines.filter((l) => l.side === s).map((l) => l.role)).size === 5) distinct++;
    }
    const counts = [...per.values()].sort((a, b) => a - b);
    console.log(
      `| ${y} | ${ms.length} | ${teams.size} | ${per.size} | ${counts.filter((c) => c >= 20).length} | ${counts[Math.floor(counts.length / 2)]} | ${((100 * distinct) / (2 * ms.length)).toFixed(0)}% |`,
    );
  }
}
