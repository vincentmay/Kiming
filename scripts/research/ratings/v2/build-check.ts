/**
 * RATINGS-V2.md §12, phase 1's gate: `round2.ts final` reproduced from the app's own code. The
 * forecast is walked with the domain's `Strengths` (settings from `strengthOptionsFor`, region
 * tags from the domain's `regionOf`) and the domain's `PlayerElo`, blended with `blendOutcome`,
 * and compared row by row with the research's cached rows (`bx:ra=0.5`, League
 * `bx:lg=1.5,ra=0.5`, and `pelo:k=24`); then scored against the shipped model and M0.
 *
 * Production's daily job reads only the last two years of results (`REACH`), so its player Elo
 * is replayed from the start of that window every day, not carried from the first result ever.
 * `elo730` walks that too and shows what it costs against the Elo over all of history.
 *
 *   RATINGS_DATA=… node build-check.ts [cs2,lol,…]
 */
import { blendOutcome } from "../../../../packages/domain/src/predict/shown.ts";
import { PlayerElo, eloMap } from "../../../../packages/domain/src/predict/elo.ts";
import { regionOf } from "../../../../packages/domain/src/predict/regions.ts";
import { seriesOutcome } from "../../../../packages/domain/src/predict/series.ts";
import { Strengths } from "../../../../packages/domain/src/predict/strength.ts";
import { strengthOptionsFor } from "../../../../packages/domain/src/predict/index.ts";
import type { Game } from "../data.ts";
import { type Scored, pairedDiff, summarize } from "../metrics.ts";
import { type Model, type Row, walk } from "../models.ts";
import {
  ALL_GAMES,
  GAME_NAME,
  type Res2,
  TEST_FROM,
  TEST_TO,
  TUNE_FROM,
  ci,
  fmt,
  lineupAt,
  ofGame,
  strengthWalker,
} from "./common.ts";
import { rowsFor, testRows } from "./core.ts";

const DAY = 24 * 60 * 60 * 1000;
const GAMES = (process.argv[2]?.split(",") as Game[] | undefined) ?? ALL_GAMES;

const series = (r: Res2) => ({
  at: r.at,
  teams: [r.a, r.b] as const,
  score: r.score,
  winner: r.winner,
  tier: r.tier,
  lineups: [lineupAt(r.a, r.day), lineupAt(r.b, r.day)] as const,
});

/** The domain's player Elo as a walk model; `reach` days: replayed afresh each day from then. */
function eloModel(results: readonly Res2[], reach?: number): Model {
  let elo = new PlayerElo();
  let built = -1;
  return {
    name: reach ? `elo${reach}` : "elo",
    predict(r) {
      if (reach && built !== r.day) {
        elo = new PlayerElo();
        const from = r.day - reach;
        for (const x of results) {
          if (x.day >= r.day) break;
          if (x.day >= from) elo.add(series(x));
        }
        built = r.day;
      }
      // As the study did: the side's line-up that day, or else its team's own Elo.
      const s = series(r as Res2);
      const gap =
        elo.sideOf(r.a, s.lineups[0] ?? [`team:${r.a}`]) -
        elo.sideOf(r.b, s.lineups[1] ?? [`team:${r.b}`]);
      const out = seriesOutcome(eloMap(gap), r.bestOf);
      return { p: out.draw ? out.win / (out.win + out.loss) : out.win, firm: true };
    },
    add(day) {
      if (!reach) for (const r of day as Res2[]) elo.add(series(r));
    },
  };
}

const ll = (r: Row[]) => summarize(r as Scored[]).logLoss;
const blend = (a: Row[], b: Row[]) =>
  a.map((r, i) => {
    const o = blendOutcome(
      { win: r.p, draw: 0, loss: 1 - r.p },
      { win: b[i]!.p, draw: 0, loss: 1 - b[i]!.p },
    );
    return { ...r, p: o.win };
  });
const maxGap = (a: Row[], b: Row[]) => {
  if (a.length !== b.length) return `rows ${a.length} vs ${b.length}`;
  let m = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i]!.key !== b[i]!.key) return `row ${i}: ${a[i]!.key} vs ${b[i]!.key}`;
    m = Math.max(m, Math.abs(a[i]!.p - b[i]!.p));
  }
  return m.toExponential(1);
};

console.log(
  "| Game | max Δp smoother vs research | max Δp Elo vs research | Test log-loss (app blend) | Δ vs shipped [95% CI] | Δ vs M0 [95% CI] | Δ Elo 730-day replay vs all history [95% CI] |",
);
console.log("|---|--:|--:|--:|---|---|---|");
for (const g of GAMES) {
  const all = ofGame(g);
  const from = all.findIndex((r) => r.day >= TUNE_FROM - 800);
  const S = strengthWalker(
    "app",
    {},
    {
      players: true,
      reach: 730,
      make: () => new Strengths(strengthOptionsFor(g)),
      leagueKey: g === "lol" ? (r) => r.league : undefined,
      region: (r) => regionOf(r.label),
    },
  );
  const app = walk(S, all.slice(Math.max(0, from)), TUNE_FROM).filter((r) => r.day < TEST_TO);
  const elo = walk(eloModel(all), all, TUNE_FROM).filter((r) => r.day < TEST_TO);
  const testFrom = all.findIndex((r) => r.day >= TEST_FROM - 1);
  const elo730 = walk(eloModel(all, 730), all.slice(Math.max(0, testFrom)), TEST_FROM).filter(
    (r) => r.day < TEST_TO,
  );
  const research = rowsFor(g, g === "lol" ? "bx:lg=1.5,ra=0.5" : "bx:ra=0.5");
  const pelo = rowsFor(g, "pelo:k=24");
  const F = blend(testRows(app), testRows(elo));
  const F730 = blend(testRows(app), elo730);
  const S0 = testRows(rowsFor(g, "ship"));
  const M0 = testRows(rowsFor(g, "M0"));
  console.log(
    `| ${GAME_NAME[g]} | ${maxGap(app, research)} | ${maxGap(elo, pelo)} | ${fmt(ll(F))} | ${ci(pairedDiff(S0 as Scored[], F as Scored[]))} | ${ci(pairedDiff(M0 as Scored[], F as Scored[]))} | ${ci(pairedDiff(F as Scored[], F730 as Scored[]))} |`,
  );
}
void DAY;
