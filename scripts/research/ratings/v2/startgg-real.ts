/**
 * RATINGS.md §15.6's switch, on start.gg's own sets: would counting them (`STARTGG_RATINGS=on`)
 * make Kiming's Rocket League chances better or worse? v1's `startgg.ts real` with the model
 * production runs today: the domain's strengths (production's options, region tags, players'
 * parts, two years' reach) blended with the player Elo, both fed start.gg's sets as the daily
 * job would (`seriesOf`: a matched PandaScore team with its line-up, a `sgg-roster-` side by
 * itself). Two walks on the same days, one without start.gg's sets and one with; only
 * PandaScore's series are scored, paired, with the block bootstrap over weeks (§2.3).
 *
 *   RATINGS_DATA=<a copy with start.gg's rows> node startgg-real.ts
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PlayerElo, eloMap } from "../../../../packages/domain/src/predict/elo.ts";
import { strengthOptionsFor } from "../../../../packages/domain/src/predict/index.ts";
import { regionOf } from "../../../../packages/domain/src/predict/regions.ts";
import { bestOfScore, seriesOutcome } from "../../../../packages/domain/src/predict/series.ts";
import { blendOutcome } from "../../../../packages/domain/src/predict/shown.ts";
import { Strengths } from "../../../../packages/domain/src/predict/strength.ts";
import { DATA } from "../data.ts";
import { type Scored, pairedDiff, summarize } from "../metrics.ts";
import { DAY, REACH_DAYS, ci, fmt, lineupAt } from "./common.ts";
import { slopeCI } from "./scale.ts";

const dayOf = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY);
/** Scored from here (start.gg's history is read from 2024-12); v1's test window from TEST. */
const BURN = dayOf("2025-06-01");
const TEST = dayOf("2026-03-01");

interface R {
  key: string;
  at: number;
  day: number;
  a: string;
  b: string;
  winner?: 0 | 1;
  score: [number, number];
  tier: string;
  bestOf: number;
  label?: string;
  sgg: boolean;
}

const all: R[] = readFileSync(join(DATA, "results.jsonl"), "utf8")
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l))
  .filter((r) => r.game === "rocket-league" && r.teams?.[0] && r.teams[0] !== r.teams[1])
  .map((r) => {
    const score: [number, number] = [r.score[0] ?? 0, r.score[1] ?? 0];
    return {
      key: r.key,
      at: r.at,
      day: Math.floor(r.at / DAY),
      a: r.teams[0],
      b: r.teams[1],
      winner: r.winner === 0 || r.winner === 1 ? r.winner : undefined,
      score,
      tier: (r.tier ?? "").toLowerCase(),
      bestOf: bestOfScore(score),
      label: r.label,
      sgg: r.source === "start.gg",
    };
  })
  .sort((x, y) => x.at - y.at || x.key.localeCompare(y.key));

interface Row extends Scored {
  key: string;
  day: number;
}

function walk(list: readonly R[]): Row[] {
  const model = new Strengths(strengthOptionsFor("rocket-league"));
  const m = model as unknown as { recs: { at: number }[] };
  const elo = new PlayerElo();
  const rows: Row[] = [];
  const lus = (r: R) => [lineupAt(r.a, r.day), lineupAt(r.b, r.day)] as const;
  let pruned = -Infinity;
  let i = 0;
  while (i < list.length) {
    const day = list[i]!.day;
    let j = i;
    while (j < list.length && list[j]!.day === day) j++;
    const today = list.slice(i, j);
    if (day >= BURN) {
      const now = day * DAY;
      if (now - pruned > 30 * DAY) {
        m.recs = m.recs.filter((x) => x.at >= now - REACH_DAYS * DAY);
        pruned = now;
      }
      model.fit(now);
      for (const r of today) {
        if (r.sgg || r.winner === undefined) continue;
        const l = lus(r);
        const f = model.forecast(r.a, r.b, { bestOf: r.bestOf, now, tier: r.tier, lineups: l });
        const gap =
          elo.sideOf(r.a, l[0] ?? [`team:${r.a}`]) - elo.sideOf(r.b, l[1] ?? [`team:${r.b}`]);
        const e = seriesOutcome(eloMap(gap), r.bestOf);
        const share = (x: { win: number; draw: number; loss: number }) =>
          x.draw ? x.win / (x.win + x.loss) : x.win;
        const p = share(f);
        const q = share(e);
        rows.push({
          key: r.key,
          day,
          week: Math.floor((day + 3) / 7),
          y: r.winner === 0 ? 1 : 0,
          p: blendOutcome({ win: p, draw: 0, loss: 1 - p }, { win: q, draw: 0, loss: 1 - q }).win,
        });
      }
    }
    for (const r of today) {
      const series = {
        at: r.at,
        teams: [r.a, r.b] as const,
        score: r.score,
        winner: r.winner,
        tier: r.tier,
        lineups: lus(r),
      };
      model.add({ ...series, ...(regionOf(r.label) ? { region: regionOf(r.label) } : {}) });
      elo.add(series);
    }
    i = j;
  }
  return rows;
}

const sgg = all.filter((r) => r.sgg);
const linked = sgg.filter((r) => !r.a.startsWith("sgg-") || !r.b.startsWith("sgg-"));
const teams = new Set(sgg.flatMap((r) => [r.a, r.b]).filter((t) => !t.startsWith("sgg-")));
console.log(
  `Rocket League: ${all.length - sgg.length} series from PandaScore, ${sgg.length} sets from start.gg (${linked.length} with a PandaScore team on a side; ${teams.size} PandaScore teams), from ${new Date(sgg[0]?.at ?? 0).toISOString().slice(0, 10)}.\n`,
);
const without = walk(all.filter((r) => !r.sgg));
const withSgg = walk(all);
console.log(
  "| Window | Series | Log-loss without | with | Δ [95% CI] | Brier without → with | Slope without → with |",
);
console.log("|---|--:|--:|--:|---|---|---|");
for (const [name, keep] of [
  ["2025-06 to 2026-02", (r: Row) => r.day < TEST],
  ["test, 2026-03 on", (r: Row) => r.day >= TEST],
] as const) {
  const x = without.filter(keep);
  const y = withSgg.filter(keep);
  const sx = summarize(x);
  const sy = summarize(y);
  const s = (rows: Row[]) => slopeCI(rows as never).b.toFixed(2);
  console.log(
    `| ${name} | ${x.length} | ${fmt(sx.logLoss)} | ${fmt(sy.logLoss)} | ${ci(pairedDiff(x, y))} | ${fmt(sx.brier)} → ${fmt(sy.brier)} | ${s(x)} → ${s(y)} |`,
  );
}
