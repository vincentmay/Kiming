/**
 * The shipped model's table at every month's end, every game, every year (RATINGS-V2.md §5,
 * §7, §9): what the Rankings tab would have shown then. Kept in `<data>/v2-monthly.json` for the
 * inactivity audit and the peak / all-time views.
 *
 *   node scripts/research/ratings/v2/monthly.ts
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA } from "../data.ts";
import { Strengths } from "../../../../packages/domain/src/predict/strength.ts";
import { ALL_GAMES, DAY, REACH_DAYS, lineupAt, ofGame } from "./common.ts";

export interface MonthRow {
  team: string;
  name: string;
  rating: number;
  deviation: number;
  lastPlayed: number;
  series: number;
}
export interface Month {
  game: string;
  day: number;
  iso: string;
  rows: MonthRow[];
}

if (import.meta.main) {
  const out: Month[] = [];
  for (const g of ALL_GAMES) {
    const rs = ofGame(g);
    const names = new Map<string, string>();
    const m = new Strengths(g === "lol" ? { leagueSd: 1.5 } : {});
    let i = 0;
    const first = new Date(rs[0]!.at);
    let y = first.getUTCFullYear();
    let mo = first.getUTCMonth() + 1;
    const t0 = Date.now();
    for (;;) {
      if (mo === 12) {
        y++;
        mo = 0;
      } else mo++;
      const day = Math.floor(Date.UTC(y, mo, 1) / DAY);
      if (day > Math.floor(Date.parse("2026-12-02") / DAY)) break;
      while (i < rs.length && rs[i]!.day < day) {
        const r = rs[i]!;
        names.set(r.a, r.names[0]);
        names.set(r.b, r.names[1]);
        m.add({
          at: r.at,
          teams: [r.a, r.b],
          score: r.score,
          winner: r.winner,
          tier: r.tier,
          league: g === "lol" ? r.league : undefined,
          lineups: [lineupAt(r.a, r.day), lineupAt(r.b, r.day)],
        });
        i++;
      }
      const mm = m as unknown as { recs: { at: number }[] };
      mm.recs = mm.recs.filter((x) => x.at >= (day - REACH_DAYS) * DAY);
      if (!mm.recs.length) continue;
      m.fit(day * DAY);
      const rows = m
        .strengths()
        .filter((s) => s.deviation < 120 && day * DAY - s.lastPlayed <= 365 * DAY)
        .sort((a, b) => b.rating - a.rating)
        .slice(0, 60)
        .map((s) => ({
          team: s.team,
          name: names.get(s.team) ?? s.team,
          rating: Math.round(s.rating * 10) / 10,
          deviation: Math.round(s.deviation * 10) / 10,
          lastPlayed: Math.floor(s.lastPlayed / DAY),
          series: s.series,
        }));
      out.push({ game: g, day, iso: new Date(day * DAY).toISOString().slice(0, 10), rows });
    }
    console.error(
      `${g}: ${out.filter((x) => x.game === g).length} months in ${((Date.now() - t0) / 1000).toFixed(0)} s`,
    );
  }
  writeFileSync(join(DATA, "v2-monthly.json"), JSON.stringify(out));
}
