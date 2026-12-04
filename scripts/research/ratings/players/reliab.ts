/**
 * PLAYER-RATINGS.md §5.3: is a per-map performance score, or a win impact from results, a
 * stable property of the player? The criteria are those of §3 (Franks et al. 2016; Hvattum &
 * Gelade 2021):
 *
 * - reliability: within a calendar year, the correlation of a player's mean over odd and over
 *   even maps (split half), lifted to the whole year by Spearman–Brown; from it the reliability
 *   of a single map and the maps needed for 0.7 ("stabilisation");
 * - stability: the correlation of a player's yearly means from one year to the next, for those
 *   who stayed in the same team and for those who moved (the transfer test: a score that only
 *   carries its team's level holds for stayers but not for movers);
 * - result dependence: the mean score in won maps minus lost maps (in SDs of map scores), and the
 *   correlation of a player's yearly mean with the team's yearly win rate;
 * - role balance: mean and spread of yearly means by role, and the roles of the top 50;
 * - honest uncertainty: how often next year's mean falls in the 80% interval an empirical-Bayes
 *   model (Efron & Morris 1975) gives from this year's.
 *
 * `rapm` is the comparison from results alone: a ridge logistic regression of each map's result
 * on who played (+1/−1 per side; Gramacy, Jensen & Taddy 2013), fitted per year. `hybrid` is the
 * same regression shrunk toward a prior mean from the player's own `box` scores on the same maps
 * (a · mean box, a fitted across players): the box-score prior of basketball's RPM and of
 * Matano et al. (2023).
 *
 *   RATINGS_DATA=~/kiming-ratings-data node --max-old-space-size=8000 scripts/research/ratings/players/reliab.ts [dota2|lol]
 */
import { type PGame, type PMap, loadGame, settleRoles, yearOf } from "./load.ts";
import { type Kind, WIN_WEIGHTS, kindsOf, scoreAll } from "./perf.ts";
import { corr, median, sigmoid, spearmanBrown } from "./stats.ts";

const MIN = 20;

/** Ridge logistic regression of results on players, by cyclic coordinate Newton steps. */
export function rapm(
  maps: PMap[],
  lambda: number,
  sweeps = 40,
  prior?: Map<string, number>,
): Map<string, number> {
  const ids = new Map<string, number>();
  const rows = maps.map((m) =>
    m.lines.map((l) => {
      let j = ids.get(l.player);
      if (j === undefined) ids.set(l.player, (j = ids.size));
      return [j, l.side === 0 ? 1 : -1] as const;
    }),
  );
  const y = maps.map((m) => (m.winner === 0 ? 1 : 0));
  const byPlayer: [number, number][][] = Array.from({ length: ids.size }, () => []);
  rows.forEach((r, i) => {
    for (const [j, x] of r) byPlayer[j]!.push([i, x]);
  });
  const beta = new Float64Array(ids.size);
  const m0 = new Float64Array(ids.size);
  if (prior) for (const [p, j] of ids) m0[j] = prior.get(p) ?? 0;
  const eta = new Float64Array(maps.length);
  for (let s = 0; s < sweeps; s++)
    for (let j = 0; j < ids.size; j++) {
      let g = -lambda * (beta[j]! - m0[j]!);
      let h = lambda;
      for (const [i, x] of byPlayer[j]!) {
        const mu = sigmoid(eta[i]!);
        g += x * (y[i]! - mu);
        h += mu * (1 - mu);
      }
      const step = g / h;
      beta[j] += step;
      for (const [i, x] of byPlayer[j]!) eta[i] += x * step;
    }
  const out = new Map<string, number>();
  for (const [p, j] of ids) out.set(p, beta[j]!);
  return out;
}

interface PY {
  sum: number;
  sq: number;
  n: number;
  odd: number;
  nOdd: number;
  even: number;
  nEven: number;
  role: number[];
  teams: Map<string, number>;
  wins: number;
}

function run(game: PGame) {
  const maps = loadGame(game);
  settleRoles(maps);
  const scored = scoreAll(maps);
  console.log(`\n## ${game}: ${maps.length} maps\n`);
  console.log("`win` weights per role (intercept, then the box statistics in order):");
  WIN_WEIGHTS.forEach((w, r) =>
    console.log(`  role ${r}: ${w.map((x) => x.toFixed(2)).join(" ")}`),
  );

  const years = [...new Set(maps.map((m) => yearOf(m.day)))].filter((y) => y <= 2025).sort();
  // Player-years per kind.
  const table: Record<string, string[]> = {};
  for (const kind of [...kindsOf(game), "rapm", "hybrid"] as (Kind | "rapm" | "hybrid")[]) {
    const per = new Map<string, PY>();
    let wonSum = 0;
    let wonN = 0;
    let lostSum = 0;
    let lostN = 0;
    const all: number[] = [];
    const rapmOf = new Map<
      number,
      { odd: Map<string, number>; even: Map<string, number>; full: Map<string, number> }
    >();
    const boxIndex = new Map(scored.map((s) => [s.map.id, s] as const));
    /** Each player's mean `box` over some maps, times a slope a fitted against plain RAPM. */
    const priorOf = (ms: PMap[], plain: Map<string, number>) => {
      const sum = new Map<string, [number, number]>();
      for (const m of ms) {
        const sc = boxIndex.get(m.id)!;
        m.lines.forEach((l, j) => {
          const t = sum.get(l.player) ?? [0, 0];
          t[0] += sc.score[j]!.box;
          t[1]++;
          sum.set(l.player, t);
        });
      }
      const xs: number[] = [];
      const ys: number[] = [];
      for (const [p, [a, n]] of sum)
        if (n >= 5) {
          xs.push(a / n);
          ys.push(plain.get(p) ?? 0);
        }
      const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
      const my = ys.reduce((a, b) => a + b, 0) / ys.length;
      let sxy = 0;
      let sxx = 0;
      xs.forEach((x, i) => {
        sxy += (x - mx) * (ys[i]! - my);
        sxx += (x - mx) ** 2;
      });
      const slope = sxy / sxx;
      return new Map([...sum].map(([p, [a, n]]) => [p, slope * (a / n)] as const));
    };
    if (kind === "rapm" || kind === "hybrid")
      for (const y of years) {
        const ms = maps.filter((m) => yearOf(m.day) === y);
        const parts = [ms.filter((_, i) => i % 2 === 1), ms.filter((_, i) => i % 2 === 0), ms];
        const fits = parts.map((p) => {
          const plain = rapm(p, 3);
          return kind === "rapm" ? plain : rapm(p, 3, 40, priorOf(p, plain));
        });
        rapmOf.set(y, { odd: fits[0]!, even: fits[1]!, full: fits[2]! });
      }
    const counter = new Map<string, number>();
    for (const s of scored) {
      const y = yearOf(s.map.day);
      if (y > 2025) continue;
      s.map.lines.forEach((l, j) => {
        const v = kind === "rapm" || kind === "hybrid" ? 0 : s.score[j]![kind];
        const k = `${l.player}|${y}`;
        const c = counter.get(k) ?? 0;
        counter.set(k, c + 1);
        const p = per.get(k) ?? {
          sum: 0,
          sq: 0,
          n: 0,
          odd: 0,
          nOdd: 0,
          even: 0,
          nEven: 0,
          role: [0, 0, 0, 0, 0],
          teams: new Map(),
          wins: 0,
        };
        p.sum += v;
        p.sq += v * v;
        p.n++;
        if (c % 2) {
          p.odd += v;
          p.nOdd++;
        } else {
          p.even += v;
          p.nEven++;
        }
        p.role[l.role]!++;
        p.teams.set(s.map.teams[l.side], (p.teams.get(s.map.teams[l.side]) ?? 0) + 1);
        const won = l.side === s.map.winner;
        if (won) p.wins++;
        if (kind !== "rapm" && kind !== "hybrid") {
          all.push(v);
          if (won) {
            wonSum += v;
            wonN++;
          } else {
            lostSum += v;
            lostN++;
          }
        }
        per.set(k, p);
      });
    }
    // Map-level SD, for scaling the won/lost gap.
    const mAll = all.reduce((s, x) => s + x, 0) / Math.max(1, all.length);
    const sdAll = Math.sqrt(all.reduce((s, x) => s + (x - mAll) ** 2, 0) / Math.max(1, all.length));
    const halves: { r: number; n: number }[] = [];
    const yty = { stay: [[], []] as number[][], move: [[], []] as number[][] };
    const teamCorr: number[] = [];
    const roleMeans: number[][] = [[], [], [], [], []];
    const valueOf = (key: string, p: PY, part: "all" | "odd" | "even") => {
      if (kind === "rapm" || kind === "hybrid") {
        const [pl, ys] = key.split("|");
        const r = rapmOf.get(Number(ys))!;
        return (part === "all" ? r.full : part === "odd" ? r.odd : r.even).get(pl!) ?? 0;
      }
      return part === "all" ? p.sum / p.n : part === "odd" ? p.odd / p.nOdd : p.even / p.nEven;
    };
    for (const y of years) {
      const xs: number[] = [];
      const ys: number[] = [];
      const ns: number[] = [];
      const means: number[] = [];
      const winr: number[] = [];
      for (const [key, p] of per) {
        if (!key.endsWith(`|${y}`) || p.n < MIN) continue;
        xs.push(valueOf(key, p, "odd"));
        ys.push(valueOf(key, p, "even"));
        ns.push(p.n);
        const v = valueOf(key, p, "all");
        means.push(v);
        winr.push(p.wins / p.n);
        roleMeans[p.role.indexOf(Math.max(...p.role))]!.push(v);
        const next = per.get(`${key.split("|")[0]}|${y + 1}`);
        if (next && next.n >= MIN) {
          const team = (q: PY) => [...q.teams].sort((a, b) => b[1] - a[1])[0]![0];
          const bucket = team(p) === team(next) ? yty.stay : yty.move;
          bucket[0]!.push(v);
          bucket[1]!.push(valueOf(`${key.split("|")[0]}|${y + 1}`, next, "all"));
        }
      }
      halves.push({ r: corr(xs, ys), n: median(ns) });
      teamCorr.push(corr(means, winr));
    }
    // P6: empirical Bayes per year (true spread τ² = spread of means − mean noise), an 80%
    // interval for next year's mean from this year's; P4: roles in the top 50 of the shrunk means.
    let covered = 0;
    let coverN = 0;
    const top: number[] = [0, 0, 0, 0, 0];
    if (kind !== "rapm" && kind !== "hybrid")
      for (const y of years) {
        const ps = [...per].filter(([key, p]) => key.endsWith(`|${y}`) && p.n >= MIN);
        if (ps.length < 30) continue;
        const means = ps.map(([, p]) => p.sum / p.n);
        const mu = means.reduce((a, b) => a + b, 0) / means.length;
        const varM = means.reduce((a, b) => a + (b - mu) ** 2, 0) / means.length;
        const s2 =
          ps.reduce((a, [, p]) => a + (p.sq - (p.sum * p.sum) / p.n) / (p.n - 1), 0) / ps.length;
        const noise = ps.reduce((a, [, p]) => a + s2 / p.n, 0) / ps.length;
        const tau2 = Math.max(1e-9, varM - noise);
        const shrunk = ps.map(([key, p]) => {
          const b = tau2 / (tau2 + s2 / p.n);
          return { key, p, b, est: mu + b * (p.sum / p.n - mu) };
        });
        for (const { key, b, est } of shrunk) {
          const next = per.get(`${key.split("|")[0]}|${y + 1}`);
          if (!next || next.n < MIN) continue;
          const sd = Math.sqrt(tau2 * (1 - b) + s2 / next.n);
          if (Math.abs(next.sum / next.n - est) <= 1.2816 * sd) covered++;
          coverN++;
        }
        if (y === years.at(-1))
          for (const { p } of shrunk
            .filter((x) => x.p.n >= 40)
            .sort((a, b) => b.est - a.est)
            .slice(0, 50))
            top[p.role.indexOf(Math.max(...p.role))]!++;
      }
    const rHalf = median(halves.map((h) => h.r));
    const nMed = median(halves.map((h) => h.n));
    const rYear = spearmanBrown(rHalf);
    // Reliability of one map: invert Spearman–Brown at k = nMed/2 maps per half.
    const k = nMed / 2;
    const r1 = rHalf / (k - (k - 1) * rHalf);
    const n70 = (0.7 * (1 - r1)) / (r1 * 0.3);
    const sdRole = roleMeans.map((xs) => {
      const m = xs.reduce((s, x) => s + x, 0) / xs.length;
      return {
        m,
        sd: Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / xs.length),
        n: xs.length,
      };
    });
    table[kind] = [
      kind,
      rHalf.toFixed(2),
      rYear.toFixed(2),
      String(nMed),
      r1.toFixed(3),
      Number.isFinite(n70) && n70 > 0 ? n70.toFixed(0) : "–",
      `${corr(yty.stay[0]!, yty.stay[1]!).toFixed(2)} [${yty.stay[0]!.length}]`,
      `${corr(yty.move[0]!, yty.move[1]!).toFixed(2)} [${yty.move[0]!.length}]`,
      kind === "rapm" || kind === "hybrid"
        ? "–"
        : ((wonSum / wonN - lostSum / lostN) / sdAll).toFixed(2),
      median(teamCorr).toFixed(2),
      sdRole.map((r) => `${r.m >= 0 ? "+" : ""}${r.m.toFixed(2)}`).join(" "),
      sdRole.map((r) => r.sd.toFixed(2)).join(" "),
      kind === "rapm" || kind === "hybrid" ? "–" : top.join(" "),
      kind === "rapm" || kind === "hybrid"
        ? "–"
        : `${((100 * covered) / coverN).toFixed(0)}% [${coverN}]`,
    ];
  }
  console.log(
    `\nPlayers with ${MIN}+ maps in a calendar year, ${years[0]}–${years.at(-1)} (medians over years).\n`,
  );
  console.log(
    "| Score | Split-half r | Year reliability (Spearman–Brown) | Median maps/year | One map | Maps for 0.7 | Year→next r, same team [n] | Year→next r, moved [n] | Won − lost (map SDs) | r with team's win rate | Mean by role 1–5 | SD by role 1–5 | Top 50 by role (last year, 40+ maps) | 80% interval holds next year [n] |",
  );
  console.log("|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|---|---|---|--:|");
  for (const row of Object.values(table)) console.log(`| ${row.join(" | ")} |`);
}

for (const g of (process.argv[2] ? [process.argv[2]] : ["dota2", "lol"]) as PGame[]) run(g);
