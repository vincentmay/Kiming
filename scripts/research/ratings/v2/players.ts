/**
 * RATINGS-V2.md §6: how much an individual rating from team results and line-ups can say.
 * Fits each game as production does on 2025-12-01 and 2026-12-01 and reports, for the players'
 * parts (§4.7 of RATINGS.md): how many players there are, how sure their parts are, how that
 * depends on having played for more than one team, and whether a part holds from one year to
 * the next.
 *
 *   node scripts/research/ratings/v2/players.ts
 */
import { ALL_GAMES, DAY, GAME_NAME, REACH_DAYS, lineupAt, ofGame } from "./common.ts";
import { fitAt } from "./scale.ts";

const day = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY);

function teamsOfPlayers(game: (typeof ALL_GAMES)[number], to: number) {
  const out = new Map<string, Set<string>>();
  for (const r of ofGame(game)) {
    if (r.day >= to || r.day < to - REACH_DAYS) continue;
    for (const t of [r.a, r.b])
      for (const p of lineupAt(t, r.day) ?? []) {
        const s = out.get(p) ?? new Set();
        s.add(t);
        out.set(p, s);
      }
  }
  return out;
}

const corr = (xs: number[], ys: number[]) => {
  const n = xs.length;
  const mx = xs.reduce((s, x) => s + x, 0) / n;
  const my = ys.reduce((s, x) => s + x, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    sxx += (xs[i]! - mx) ** 2;
    syy += (ys[i]! - my) ** 2;
  }
  return sxy / Math.sqrt(sxx * syy);
};

console.log(
  "\nPlayers' parts (win impact, points on the team scale), fit of 2026-12-01 over 730 days.\n",
);
console.log(
  "| Game | Players with maps | …played for 2+ teams | Deviation < 100: 1 team / 2+ teams | Median deviation: 1 team / 2+ teams | SD of parts (dev < 100) | Year-to-year r (both years dev < 100) [n] |",
);
console.log("|---|--:|--:|---|---|--:|---|");
for (const g of ALL_GAMES) {
  const now = day("2026-12-01");
  const before = day("2025-12-01");
  const m1 = fitAt(g, now);
  const m0 = fitAt(g, before);
  const teams = teamsOfPlayers(g, now);
  const ps = m1.playerStrengths().filter((p) => p.weight > 0);
  const one = ps.filter((p) => (teams.get(p.player)?.size ?? 0) <= 1);
  const many = ps.filter((p) => (teams.get(p.player)?.size ?? 0) >= 2);
  const sure = (xs: typeof ps) => xs.filter((p) => p.deviation < 100).length;
  const med = (xs: typeof ps) => {
    const d = xs.map((p) => p.deviation).sort((a, b) => a - b);
    return d.length ? d[Math.floor(d.length / 2)]!.toFixed(0) : "–";
  };
  const firm = ps.filter((p) => p.deviation < 100).map((p) => p.rating);
  const mean = firm.reduce((s, x) => s + x, 0) / Math.max(1, firm.length);
  const sd = Math.sqrt(firm.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, firm.length));
  const prev = new Map(
    m0
      .playerStrengths()
      .filter((p) => p.weight > 0 && p.deviation < 100)
      .map((p) => [p.player, p.rating]),
  );
  const pairs = ps.filter((p) => p.deviation < 100 && prev.has(p.player));
  const r =
    pairs.length > 5
      ? corr(
          pairs.map((p) => prev.get(p.player)!),
          pairs.map((p) => p.rating),
        )
      : NaN;
  console.log(
    `| ${GAME_NAME[g]} | ${ps.length} | ${many.length} | ${sure(one)} / ${sure(many)} | ${med(one)} / ${med(many)} | ${sd.toFixed(0)} | ${r.toFixed(2)} [${pairs.length}] |`,
  );
}
