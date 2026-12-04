/**
 * RATINGS-V2.md round 2, §7.5: all-time and era dominance for every team game, from the first
 * result Kiming holds. "As known now": at every month's end, a two-sided smoother (the shipped
 * strengths with players, half-life 180 days, results before AND after the date weighted by
 * their distance, ±730 days; `strength-x.ts` `twoSided`). Placed: deviation < 75 and a series in
 * the 90 days up to the date. Each team is read with its line-up as of the date (its own part
 * only before line-ups are known), never its latest one.
 *
 * Per team-month in the top 10: dominance = the mean chance to win a map against the other nine
 * of that month's top 10 (a probability, comparable across months and games). Peak = the best
 * 12-month mean of a team's dominance (at least 9 of the 12 months in the top 10; a month
 * outside it counts as 0.5).
 *
 *   node scripts/research/ratings/v2/eras.ts [game|all]     # writes eras-<game>.json, prints tables
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA, type Game } from "../data.ts";
import { SCALE } from "../../../../packages/domain/src/predict/forecast.ts";
import { ALL_GAMES, DAY, GAME_NAME, lineupAsOf, lineupAt, ofGame } from "./common.ts";
import { regionOf } from "./regions.ts";
import { Strengths } from "./strength-x.ts";

const sig = (x: number) => 1 / (1 + Math.exp(-x));
const iso = (d: number) => new Date(d * DAY).toISOString().slice(0, 7);

export interface Month {
  day: number;
  top: { team: string; rating: number; deviation: number }[];
}

export function erasOf(game: Game): { months: Month[]; names: Map<string, string> } {
  const res = ofGame(game);
  const names = new Map<string, string>();
  const played = new Map<string, number[]>();
  // ERA_RA=<sd>: with the region parts of §4.8 (a region-adjusted era view).
  const ra = Number(process.env.ERA_RA ?? 0);
  const m = new Strengths({
    halfLife: 180,
    twoSided: true,
    ...(game === "lol" ? { leagueSd: 1.5 } : {}),
    ...(ra ? { regionSd: ra } : {}),
  });
  for (const r of res) {
    names.set(r.a, r.names[0]);
    names.set(r.b, r.names[1]);
    for (const t of [r.a, r.b]) {
      const l = played.get(t) ?? [];
      l.push(r.day);
      played.set(t, l);
    }
    m.add({
      at: r.at,
      teams: [r.a, r.b],
      score: r.score,
      winner: r.winner,
      tier: r.tier,
      league: game === "lol" ? r.league : undefined,
      ...(ra ? { region: regionOf(r.label, game) } : {}),
      lineups: [lineupAt(r.a, r.day), lineupAt(r.b, r.day)],
    });
  }
  const first = res[0]!.day + 180;
  const last = Math.floor(Date.parse("2026-12-01T00:00:00Z") / DAY);
  const months: Month[] = [];
  for (let y = 2014; y <= 2026; y++)
    for (let mo = 0; mo < 12; mo++) {
      const day = Math.floor(Date.UTC(y, mo + 1, 1) / DAY) - 1; // month's last day
      if (day < first || day >= last) continue;
      m.fit(day * DAY);
      const active = (t: string) => (played.get(t) ?? []).some((d) => d <= day && d > day - 90);
      const top = m
        .strengths((t) => lineupAsOf(t, day))
        .filter((s) => s.deviation < 75 && active(s.team))
        .sort((a, b) => b.rating - a.rating)
        .slice(0, 20)
        .map((s) => ({
          team: s.team,
          rating: Math.round(s.rating),
          deviation: Math.round(s.deviation),
        }));
      months.push({ day, top });
    }
  return { months, names };
}

function report(game: Game, months: Month[], names: Map<string, string>) {
  const nm = (t: string) => names.get(t) ?? t;
  // Dominance per team-month (top 10).
  const dom = new Map<string, { day: number; d: number; rating: number }[]>();
  for (const mo of months) {
    const t10 = mo.top.slice(0, 10);
    if (t10.length < 10) continue;
    for (const a of t10) {
      const d =
        t10.filter((b) => b !== a).reduce((s, b) => s + sig((a.rating - b.rating) / SCALE), 0) / 9;
      const l = dom.get(a.team) ?? [];
      l.push({ day: mo.day, d, rating: a.rating });
      dom.set(a.team, l);
    }
  }
  const peaks: { team: string; from: number; to: number; d: number; rating: number }[] = [];
  for (const [team, l] of dom) {
    let best: (typeof peaks)[number] | undefined;
    for (let i = 0; i < l.length; i++) {
      const win = l.filter((x) => x.day >= l[i]!.day && x.day < l[i]!.day + 365);
      if (win.length < 9) continue;
      // A month of the 12 outside the top 10 counts as 0.5 (an average top-10 team).
      const filled = (win.reduce((s, x) => s + x.d, 0) + (12 - win.length) * 0.5) / 12;
      if (!best || filled > best.d)
        best = {
          team,
          from: win[0]!.day,
          to: win.at(-1)!.day,
          d: filled,
          rating: Math.max(...win.map((x) => x.rating)),
        };
    }
    if (best) peaks.push(best);
  }
  peaks.sort((a, b) => b.d - a.d);
  console.log(
    `\n### ${GAME_NAME[game]}: best 12 months by dominance over the rest of the top 10\n`,
  );
  console.log(
    "| # | Team | Months | Mean chance per map vs the rest of the top 10 | Highest rating then |",
  );
  console.log("|--:|---|---|--:|--:|");
  peaks
    .slice(0, 10)
    .forEach((p, i) =>
      console.log(
        `| ${i + 1} | ${nm(p.team)} | ${iso(p.from)} to ${iso(p.to)} | ${(100 * p.d).toFixed(1)}% | ${p.rating} |`,
      ),
    );
  // Longest run at #1, and the largest lead over #2.
  const runs = new Map<string, number>();
  let cur = "";
  let len = 0;
  let bestLead = { lead: 0, day: 0, a: "", b: "" };
  for (const mo of months) {
    const t = mo.top[0]?.team ?? "";
    len = t === cur ? len + 1 : 1;
    cur = t;
    runs.set(t, Math.max(runs.get(t) ?? 0, len));
    if (mo.top.length >= 2) {
      const lead = mo.top[0]!.rating - mo.top[1]!.rating;
      if (lead > bestLead.lead)
        bestLead = { lead, day: mo.day, a: mo.top[0]!.team, b: mo.top[1]!.team };
    }
  }
  const longest = [...runs].sort((a, b) => b[1] - a[1]).slice(0, 3);
  console.log(
    `\nLongest unbroken runs at #1 (month-ends): ${longest.map(([t, n]) => `${nm(t)} ${n}`).join(", ")}. Largest lead over #2: ${bestLead.lead} points (${iso(bestLead.day)}, ${nm(bestLead.a)} over ${nm(bestLead.b)}, ${(100 * sig(bestLead.lead / SCALE)).toFixed(0)}% per map).`,
  );
}

if (import.meta.main) {
  const arg = process.argv[2] ?? "all";
  const games = arg === "all" ? ALL_GAMES : [arg as Game];
  for (const g of games) {
    const t0 = Date.now();
    const { months, names } = erasOf(g);
    writeFileSync(
      join(DATA, `eras-${g}${process.env.ERA_RA ? "-ra" : ""}.json`),
      JSON.stringify({ months, names: Object.fromEntries(names) }),
    );
    console.error(`${g}: ${months.length} months in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    report(g, months, names);
  }
}
