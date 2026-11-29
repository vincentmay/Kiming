/**
 * Checks that the study's stand-in for the site's ratings (M0) gives the same numbers as the
 * site's own code, `rating.ts`, on real data: ratings worked out from scratch on a given day
 * against the ladder fed day by day. Run: node scripts/research/ratings/check.ts
 */

import { rate } from "../../../packages/domain/src/rating.ts";
import { MapLadder } from "./ladder.ts";
import { DAY, loadResults } from "./data.ts";

const all = loadResults().filter((r) => r.game === "lol");
const checkDays = [all[2000]!.day, all[5000]!.day, all.at(-1)!.day + 1];
const ladder = new MapLadder({
  unit: "series",
  prior: "flat",
  tierWeight: {},
  startDeviation: 350,
});
let i = 0;
let worst = 0;
for (const day of checkDays) {
  while (i < all.length && all[i]!.day < day) {
    const r = all[i++]!;
    ladder.add({ at: r.at, teams: [r.a, r.b], winner: r.winner, score: r.score, tier: r.tier });
  }
  const now = day * DAY;
  const site = rate(
    all
      .filter((r) => r.day < day)
      .map((r) => ({ at: r.at, teams: [r.a, r.b] as const, winner: r.winner })),
    now,
  );
  for (const s of site) {
    const m = ladder.rating(s.team, now)!;
    worst = Math.max(worst, Math.abs(m.rating - s.rating), Math.abs(m.deviation - s.deviation));
  }
  console.log(
    `day ${new Date(now).toISOString().slice(0, 10)}: ${site.length} teams, worst gap so far ${worst.toExponential(2)}`,
  );
}
if (worst > 1e-6) {
  console.error("The stand-in differs from rating.ts.");
  process.exit(1);
}
