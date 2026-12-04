/**
 * PLAYER-RATINGS.md §5.4: do player ratings make team forecasts better? (The test TrueSkill 2,
 * Hvattum & Gelade 2021 and PandaSkill use: a rating that knows something real about players
 * must improve the forecast of games not yet played.)
 *
 * Walked forward day by day over the maps (each day's maps are forecast from the days before):
 *
 * - `team`  Elo per team id on maps (K tuned on the tuning window);
 * - `pelo`  an Elo per player from results only: a side is the mean of its five, each player
 *           moves by K·(result − forecast) (the online form of win impact, TrueSkill's mean);
 * - `<kind>` a performance rating per player: the exponentially weighted mean of past map scores
 *           (half-life `HALF` days), shrunk toward 0 by `PRIOR` maps of weight (empirical Bayes);
 *           a side is the mean of its five; the feature is side 0 minus side 1.
 *
 * The combinations are logistic regressions on these differences, fitted on the tuning window
 * (2022–2024) and scored once on the test window (2025-01 to 2026-11), as RATINGS-V2.md §2.2.
 * Rows are also split by whether a side fielded a player new to the team (fewer than 3 maps for
 * it in the 60 days before): where rosters change, players should matter most.
 *
 *   RATINGS_DATA=~/kiming-ratings-data node --max-old-space-size=8000 scripts/research/ratings/players/forecast.ts [dota2|lol]
 *   HALF=180 PRIOR=15 KT=24 KP=16 … to vary the settings; BASE=team,pelo to measure against another base.
 */
import { existsSync, readFileSync } from "node:fs";
import {
  DAY,
  type PGame,
  type PMap,
  TEST_FROM,
  TEST_TO,
  TUNE_FROM,
  loadGame,
  settleRoles,
} from "./load.ts";
import { KINDS, type Kind, type Scored, kindsOf, scoreAll } from "./perf.ts";
import { shipFile } from "./ship.ts";
import { type Row, ci, logisticFit, meanLogLoss, pairedDiff } from "./stats.ts";

const HALF = Number(process.env.HALF ?? 180);
const PRIOR = Number(process.env.PRIOR ?? 15);
const KT = Number(process.env.KT ?? 24);
const KP = Number(process.env.KP ?? 16);

export interface FRow {
  day: number;
  y: number;
  week: number;
  changed: boolean;
  f: Record<string, number>;
}

/** The walk: one row per map from TUNE_FROM on, with every feature as known the day before. */
export function walk(scored: Scored[], extra?: (m: PMap) => Record<string, number>): FRow[] {
  const teamElo = new Map<string, number>();
  const pElo = new Map<string, number>();
  const perf = new Map<string, { s: Record<string, number>; w: number; at: number }>();
  const tenure = new Map<string, number[]>(); // player|team -> days played
  const rows: FRow[] = [];
  const decay = Math.LN2 / HALF;
  const ratingOf = (p: string, day: number, kind: string) => {
    const r = perf.get(p);
    if (!r) return 0;
    const f = Math.exp(-decay * (day - r.at));
    return (r.s[kind]! * f) / (r.w * f + PRIOR);
  };
  let i = 0;
  while (i < scored.length) {
    const day = scored[i]!.map.day;
    let j = i;
    while (j < scored.length && scored[j]!.map.day === day) j++;
    const batch = scored.slice(i, j);
    // Forecast features from the state before this day.
    if (day >= TUNE_FROM && day < TEST_TO)
      for (const s of batch) {
        const m = s.map;
        const side = (k: 0 | 1) => m.lines.filter((l) => l.side === k).map((l) => l.player);
        const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
        const f: Record<string, number> = {
          team:
            (((teamElo.get(m.teams[0]) ?? 1500) - (teamElo.get(m.teams[1]) ?? 1500)) / 400) *
            Math.LN10,
          pelo:
            ((mean(side(0).map((p) => pElo.get(p) ?? 1500)) -
              mean(side(1).map((p) => pElo.get(p) ?? 1500))) /
              400) *
            Math.LN10,
        };
        for (const kind of KINDS)
          f[kind] =
            mean(side(0).map((p) => ratingOf(p, day, kind))) -
            mean(side(1).map((p) => ratingOf(p, day, kind)));
        if (extra) Object.assign(f, extra(m));
        const isNew = (p: string, t: string) =>
          (tenure.get(`${p}|${t}`) ?? []).filter((d) => d >= day - 60).length < 3;
        const changed = ([0, 1] as const).some((k) => side(k).some((p) => isNew(p, m.teams[k])));
        rows.push({ day, y: m.winner === 0 ? 1 : 0, week: Math.floor(day / 7), changed, f });
      }
    // Learn from the day.
    for (const s of batch) {
      const m = s.map;
      const y = m.winner === 0 ? 1 : 0;
      const ta = teamElo.get(m.teams[0]) ?? 1500;
      const tb = teamElo.get(m.teams[1]) ?? 1500;
      const pt = 1 / (1 + 10 ** ((tb - ta) / 400));
      teamElo.set(m.teams[0], ta + KT * (y - pt));
      teamElo.set(m.teams[1], tb - KT * (y - pt));
      const side = (k: 0 | 1) => m.lines.filter((l) => l.side === k).map((l) => l.player);
      const ra = side(0).reduce((a, p) => a + (pElo.get(p) ?? 1500), 0) / 5;
      const rb = side(1).reduce((a, p) => a + (pElo.get(p) ?? 1500), 0) / 5;
      const pp = 1 / (1 + 10 ** ((rb - ra) / 400));
      for (const p of side(0)) pElo.set(p, (pElo.get(p) ?? 1500) + KP * (y - pp));
      for (const p of side(1)) pElo.set(p, (pElo.get(p) ?? 1500) - KP * (y - pp));
      m.lines.forEach((l, k) => {
        const r = perf.get(l.player) ?? {
          s: Object.fromEntries(KINDS.map((x) => [x, 0])),
          w: 0,
          at: day,
        };
        const f = Math.exp(-decay * (day - r.at));
        for (const kind of KINDS) r.s[kind] = r.s[kind]! * f + s.score[k]![kind];
        r.w = r.w * f + 1;
        r.at = day;
        perf.set(l.player, r);
        const key = `${l.player}|${m.teams[l.side]}`;
        const t = tenure.get(key) ?? [];
        t.push(day);
        if (t.length > 40) t.shift();
        tenure.set(key, t);
      });
    }
    i = j;
  }
  return rows;
}

export function evaluate(rows: FRow[], specs: string[][], base: string[]) {
  const tune = rows.filter((r) => r.day < TEST_FROM);
  const test = rows.filter((r) => r.day >= TEST_FROM);
  const fitOf = (feats: string[]) => {
    const fit = logisticFit(
      tune.map((r) => feats.map((k) => r.f[k]!)),
      tune.map((r) => r.y),
    );
    const pred = (rs: FRow[]): Row[] =>
      rs.map((r) => ({ p: fit.predict(feats.map((k) => r.f[k]!)), y: r.y, week: r.week }));
    return { fit, pred };
  };
  const b = fitOf(base);
  console.log(
    `\nTuning ${tune.length} maps, test ${test.length} (${test.filter((r) => r.changed).length} with a side new to its team).\n`,
  );
  console.log(
    "| Model | Coefficients (tuning) | Test log-loss | Δ vs base, all [95%] | Δ vs base, roster changed [95%] | Δ vs base, settled |",
  );
  console.log("|---|---|--:|---|---|---|");
  for (const feats of [base, ...specs]) {
    const m = fitOf(feats);
    const all = m.pred(test);
    const ball = b.pred(test);
    const ch = test.map((r, k) => (r.changed ? k : -1)).filter((k) => k >= 0);
    const st = test.map((r, k) => (!r.changed ? k : -1)).filter((k) => k >= 0);
    const pick = (xs: Row[], ix: number[]) => ix.map((k) => xs[k]!);
    console.log(
      `| ${feats.join(" + ")} | ${m.fit.beta
        .slice(1)
        .map((x) => x.toFixed(2))
        .join(
          ", ",
        )} | ${meanLogLoss(all).toFixed(4)} | ${ci(pairedDiff(ball, all))} | ${ci(pairedDiff(pick(ball, ch), pick(all, ch)))} | ${ci(pairedDiff(pick(ball, st), pick(all, st)))} |`,
    );
  }
}

if (import.meta.main) {
  for (const g of (process.argv[2] ? [process.argv[2]] : ["dota2", "lol"]) as PGame[]) {
    const maps = loadGame(g);
    settleRoles(maps);
    // Kiming's shipped team model (`ship.ts`), as the logit of its chance per map, where cached.
    const ship: Record<string, number> = existsSync(shipFile(g))
      ? JSON.parse(readFileSync(shipFile(g), "utf8"))
      : {};
    const logit = (p: number) =>
      Math.log(Math.min(1 - 1e-6, Math.max(1e-6, p)) / (1 - Math.min(1 - 1e-6, Math.max(1e-6, p))));
    const rows = walk(scoreAll(maps), (m) => ({
      ship: m.id in ship ? logit(ship[m.id]!) : Number.NaN,
    }));
    console.log(`\n## ${g} (HALF=${HALF} PRIOR=${PRIOR} KT=${KT} KP=${KP})`);
    const kinds = kindsOf(g) as readonly Kind[];
    const base = (process.env.BASE ?? "team").split(",");
    evaluate(
      rows,
      [
        ["pelo"],
        ["team", "pelo"],
        ...kinds.map((k) => [k]),
        ...kinds.map((k) => ["team", k]),
        ...kinds.map((k) => ["team", "pelo", k]),
        ["team", "pelo", "box", "share", "opp"],
        ...(Object.keys(ship).length
          ? [
              ["ship"],
              ["ship", "pelo"],
              ...kinds.map((k) => ["ship", k]),
              ...kinds.map((k) => ["ship", "pelo", k]),
            ]
          : []),
      ].filter((f) => f.join() !== base.join()),
      base,
    );
  }
}
