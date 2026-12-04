/**
 * RATINGS-V2.md round 2, §3.4: an organisation across games, descriptively. In each game, a
 * team's "elite chance" = its mean chance to win a map against that game's top 8 placed teams
 * (itself left out), from the shipped fit of 2026-12-01: a probability, so the same footing in
 * every game. An organisation = teams whose names match after dropping common words.
 *
 *   node scripts/research/ratings/v2/orgs.ts [field=8]
 */
import type { Game } from "../data.ts";
import { SCALE } from "../../../../packages/domain/src/predict/forecast.ts";
import { SETTLED } from "../../../../packages/domain/src/predict/strength.ts";
import { ALL_GAMES, DAY, GAME_NAME, ofGame } from "./common.ts";
import { fitAt } from "./scale.ts";

const sig = (x: number) => 1 / (1 + Math.exp(-x));
export const orgKey = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\b(team|esports?|e sports|gaming|club|academy|fe|female|gc|the|org)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

if (import.meta.main) {
  const fields = [8, 16];
  const day = Math.floor(Date.parse("2026-12-01T00:00:00Z") / DAY);
  const perGame: Record<
    string,
    Map<string, { name: string; e: number[]; rank: number; rating: number }>
  > = {};
  for (const g of ALL_GAMES) {
    const names = new Map<string, string>();
    const lastDay = new Map<string, number>();
    for (const r of ofGame(g)) {
      names.set(r.a, r.names[0]);
      names.set(r.b, r.names[1]);
      lastDay.set(r.a, r.day);
      lastDay.set(r.b, r.day);
    }
    const m = fitAt(g as Game, day);
    const placed = m
      .strengths()
      .filter((s) => s.deviation < SETTLED && day - (lastDay.get(s.team) ?? -1e9) <= 180)
      .sort((a, b) => b.rating - a.rating);
    const out = new Map<string, { name: string; e: number[]; rank: number; rating: number }>();
    placed.forEach((s, i) => {
      const e = fields.map((f) => {
        const ref = placed
          .slice(0, f + 1)
          .filter((x) => x.team !== s.team)
          .slice(0, f);
        return ref.reduce((acc, x) => acc + sig((s.rating - x.rating) / SCALE), 0) / ref.length;
      });
      const key = orgKey(names.get(s.team) ?? s.team);
      if (!key || out.has(key)) return; // an org's best team in the game
      out.set(key, {
        name: names.get(s.team) ?? s.team,
        e,
        rank: i + 1,
        rating: Math.round(s.rating),
      });
    });
    perGame[g] = out;
    console.error(`${g}: ${placed.length} placed`);
  }
  const orgs = new Map<string, { games: string[]; e8: number[]; e16: number[]; cells: string[] }>();
  for (const g of ALL_GAMES)
    for (const [k, v] of perGame[g]!) {
      const o = orgs.get(k) ?? { games: [], e8: [], e16: [], cells: [] };
      o.games.push(g);
      o.e8.push(v.e[0]!);
      o.e16.push(v.e[1]!);
      o.cells.push(`${GAME_NAME[g as Game]} #${v.rank} (${(100 * v.e[0]!).toFixed(0)}%)`);
      orgs.set(k, o);
    }
  const multi = [...orgs].filter(([, o]) => o.games.length >= 3);
  const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
  multi.sort((a, b) => mean(b[1].e8) - mean(a[1].e8));
  console.log(
    `\nOrganisations placed in 3+ games on 2026-12-01: ${multi.length}. Elite chance = mean chance per map against the game's top 8.\n`,
  );
  console.log(
    "| Organisation | Games | Mean elite chance (top 8 / top 16) | Per game: place (elite chance vs top 8) |",
  );
  console.log("|---|--:|---|---|");
  for (const [k, o] of multi.slice(0, 20))
    console.log(
      `| ${k} | ${o.games.length} | ${(100 * mean(o.e8)).toFixed(0)}% / ${(100 * mean(o.e16)).toFixed(0)}% | ${o.cells.join(", ")} |`,
    );
  // How much the order depends on the reference field: rank correlation of the two means.
  const r8 = multi.map(([, o]) => mean(o.e8));
  const r16 = multi.map(([, o]) => mean(o.e16));
  const rank = (a: number[]) => {
    const idx = a.map((v, i) => [v, i] as const).sort((x, y) => y[0] - x[0]);
    const r = new Array(a.length);
    idx.forEach(([, i], k) => (r[i] = k));
    return r as number[];
  };
  const ra = rank(r8);
  const rb = rank(r16);
  const n = ra.length;
  const rho = 1 - (6 * ra.reduce((s, x, i) => s + (x - rb[i]!) ** 2, 0)) / (n * (n * n - 1));
  // And how unsure: the spread of one org's per-game values.
  const sds = multi.map(([, o]) =>
    Math.sqrt(o.e8.reduce((s, x) => s + (x - mean(o.e8)) ** 2, 0) / (o.e8.length - 1)),
  );
  console.log(
    `\nSpearman ρ between the top-8 and top-16 orders: ${rho.toFixed(2)} (n = ${n}). Median SD of an organisation's per-game elite chances: ${(100 * sds.sort((a, b) => a - b)[Math.floor(sds.length / 2)]!).toFixed(0)} points.`,
  );
}
