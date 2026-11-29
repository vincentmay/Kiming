/**
 * Face validity and connectivity (docs/research/RATINGS.md, §6.3 and §4.9).
 *
 * The owner's failure case: the site's League table put T1 Academy first. This prints, for each
 * game, the top of the table as the site works it out today (M0, `rating.ts`) and as the
 * chosen model does, and measures how the teams fall into pools that rarely meet: pools are
 * found by label propagation (Raghavan et al. 2007) on the graph of who played whom in the last
 * year, weighted by series.
 *
 *   node scripts/research/ratings/faces.ts [game] [model settings, as run.ts names them]
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ranks, rate } from "../../../packages/domain/src/rating.ts";
import { Strengths } from "../../../packages/domain/src/predict/strength.ts";
import { DATA, DAY, GAMES, type Game, loadResults, loadWorld } from "./data.ts";
import { rng } from "./metrics.ts";
import { lineupAt } from "./roster.ts";

const names = new Map<string, string>();
for (const line of readFileSync(join(DATA, "results.jsonl"), "utf8").split("\n")) {
  if (!line.trim()) continue;
  const r = JSON.parse(line) as { teams: string[]; names: string[] };
  r.teams.forEach((t, i) => r.names[i] && names.set(t, r.names[i]!));
}
const nameOf = (t: string) => names.get(t) ?? t;

const all = loadResults();
/** The table's gate (§5.2): a strength is placed only once it is this sure, in points. */
const SETTLED = Number(process.env.SETTLED ?? 75);

/** Spearman's rank correlation between two orders of the same items. */
function spearman(x: number[], y: number[]) {
  const rank = (v: number[]) => {
    const order = v.map((value, i) => ({ value, i })).sort((a, b) => a.value - b.value);
    const r = Array.from({ length: v.length }, () => 0);
    order.forEach(({ i }, k) => (r[i] = k + 1));
    return r;
  };
  const rx = rank(x);
  const ry = rank(y);
  const n = x.length;
  const d2 = rx.reduce((s, r, i) => s + (r - ry[i]!) ** 2, 0);
  return 1 - (6 * d2) / (n * (n * n - 1));
}
const now = (all.at(-1)!.day + 1) * DAY;
const [onlyGame, settings] = process.argv.slice(2);

/** Pools: label propagation on last year's graph, the heaviest neighbour label winning. */
function pools(game: Game) {
  const since = now - 365 * DAY;
  const edges = new Map<string, Map<string, number>>();
  for (const r of all) {
    if (r.game !== game || r.at < since) continue;
    for (const [x, y] of [
      [r.a, r.b],
      [r.b, r.a],
    ] as const) {
      const m = edges.get(x) ?? new Map<string, number>();
      m.set(y, (m.get(y) ?? 0) + 1);
      edges.set(x, m);
    }
  }
  const label = new Map([...edges.keys()].map((t) => [t, t]));
  const order = [...edges.keys()];
  const random = rng(3);
  for (let round = 0; round < 30; round++) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    let changed = 0;
    for (const t of order) {
      const votes = new Map<string, number>();
      for (const [u, w] of edges.get(t)!)
        votes.set(label.get(u)!, (votes.get(label.get(u)!) ?? 0) + w);
      let best = label.get(t)!;
      let top = -1;
      for (const [l, w] of votes) if (w > top || (w === top && l < best)) [best, top] = [l, w];
      if (best !== label.get(t)) {
        label.set(t, best);
        changed++;
      }
    }
    if (!changed) break;
  }
  // How much of each pool's play is against other pools.
  const stats = new Map<string, { teams: number; inside: number; outside: number }>();
  for (const [t, m] of edges) {
    const l = label.get(t)!;
    const s = stats.get(l) ?? { teams: 0, inside: 0, outside: 0 };
    s.teams++;
    for (const [u, w] of m) {
      if (label.get(u) === l) s.inside += w;
      else s.outside += w;
    }
    stats.set(l, s);
  }
  return { label, stats };
}

function strengthsNow(game: Game, opts: string | undefined) {
  const kv = Object.fromEntries(
    (opts ?? "h=120,sd=1,tier=1,p=2").split(",").map((x) => x.split("=")),
  );
  const players = Number(kv.p ?? 0);
  const s = new Strengths({
    halfLife: Number(kv.h ?? 120),
    teamSd: Number(kv.sd ?? 1.5),
    tierPrior: kv.tier === "1",
    playerSd: players,
  });
  for (const r of all)
    if (r.game === game)
      s.add({
        at: r.at,
        teams: [r.a, r.b],
        score: r.score,
        winner: r.winner,
        tier: r.tier,
        lineups: players > 0 ? [lineupAt(r.a, r.day), lineupAt(r.b, r.day)] : undefined,
      });
  s.fit(now);
  return s;
}

for (const game of onlyGame ? [onlyGame as Game] : GAMES) {
  const results = all.filter((r) => r.game === game);
  const site = rate(
    results.map((r) => ({ at: r.at, teams: [r.a, r.b] as const, winner: r.winner })),
    now,
  );
  const place = ranks(site, now);
  const { label, stats } = pools(game);
  const poolName = (t: string) => {
    const l = label.get(t);
    if (!l) return "–";
    const s = stats.get(l)!;
    return `${nameOf(l)} pool (${s.teams} teams, ${((100 * s.outside) / (s.inside + s.outside)).toFixed(0)}% outside)`;
  };
  console.log(`\n## ${game}: the site's table today (M0)\n`);
  console.log("| # | Team | Rating ± dev | Series | Pool |\n|---:|---|---:|---:|---|");
  for (const r of site
    .filter((r) => place.has(r.team))
    .sort((x, y) => place.get(x.team)! - place.get(y.team)!)
    .slice(0, 12))
    console.log(
      `| ${place.get(r.team)} | ${nameOf(r.team)} | ${r.rating.toFixed(0)} ± ${r.deviation.toFixed(0)} | ${r.series} | ${poolName(r.team)} |`,
    );

  const s = strengthsNow(game, settings);
  const recent = 180 * DAY;
  const table = s
    .strengths()
    .filter((x) => now - x.lastPlayed <= recent && x.deviation < SETTLED)
    .sort((x, y) => y.rating - x.rating)
    .slice(0, 12);
  console.log(`\n## ${game}: the strengths model today (${settings ?? "h=120,sd=1,tier=1,p=2"})\n`);
  console.log(
    "| # | Team | Strength ± dev | Usual tier | Series | Pool |\n|---:|---|---:|---|---:|---|",
  );
  table.forEach((x, i) =>
    console.log(
      `| ${i + 1} | ${nameOf(x.team)} | ${x.rating.toFixed(0)} ± ${x.deviation.toFixed(0)} | ${s.homeTier(x.team)} | ${x.series} | ${poolName(x.team)} |`,
    ),
  );

  const big = [...stats.entries()]
    .filter(([, v]) => v.teams >= 5)
    .sort((x, y) => y[1].teams - x[1].teams);
  console.log(
    `\nPools of five teams or more in the last year: ${big.length}; their play against other pools: ${big
      .slice(0, 12)
      .map(
        ([l, v]) =>
          `${nameOf(l)} ${v.teams}t ${((100 * v.outside) / (v.inside + v.outside)).toFixed(0)}%`,
      )
      .join(", ")}`,
  );

  // References (§6.3): Valve's ranking for CS2; for every game, who won most at tier S lately.
  if (game === "cs2") {
    const valve = loadWorld().frame as unknown as {
      rankings: { discipline: string; entries: { competitorId: string; rank?: number }[] }[];
    };
    const entries = valve.rankings.find((r) => r.discipline === "cs2")?.entries.slice(0, 30) ?? [];
    const placeOld = new Map(place.entries());
    const strength = new Map(s.strengths().map((x) => [x.team, x.rating]));
    const siteRating = new Map(site.map((x) => [x.team, x.rating]));
    const both = entries.filter(
      (e) => strength.has(e.competitorId) && siteRating.has(e.competitorId),
    );
    const valveRank = both.map((e, i) => -(e.rank ?? i + 1));
    console.log(`
Against Valve's top 30 (${both.length} matched): Spearman ρ, M0 ${spearman(
      valveRank,
      both.map((e) => siteRating.get(e.competitorId)!),
    ).toFixed(3)}, strengths ${spearman(
      valveRank,
      both.map((e) => strength.get(e.competitorId)!),
    ).toFixed(3)}`);
    const top10 = new Set(entries.slice(0, 10).map((e) => e.competitorId));
    const ours = table.slice(0, 10).filter((x) => top10.has(x.team)).length;
    const theirs = [...placeOld.entries()].filter(([t, r]) => r <= 10 && top10.has(t)).length;
    console.log(`Valve's top 10 in the top 10: M0 ${theirs}, strengths ${ours}`);
  }
  const since = now - 120 * DAY;
  const wins = new Map<string, [number, number]>();
  for (const r of results)
    if (r.at >= since && r.tier === "s" && r.winner !== undefined)
      for (const [t, won] of [
        [r.a, r.winner === 0],
        [r.b, r.winner === 1],
      ] as const) {
        const w = wins.get(t) ?? [0, 0];
        w[won ? 0 : 1]++;
        wins.set(t, w);
      }
  const best = [...wins.entries()]
    .sort((x, y) => y[1][0] - x[1][0] || x[1][1] - y[1][1])
    .slice(0, 10);
  console.log(
    `Most series won at tier S in the last 120 days: ${best.map(([t, [w, l]]) => `${nameOf(t)} ${w}–${l}`).join(", ")}`,
  );
}
