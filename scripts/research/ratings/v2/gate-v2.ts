/**
 * RATINGS-V2.md §12 phase 1: `gate.ts`'s gate (RATINGS.md §5.4) for Kiming Rating v2's forecast in
 * the games whose chances are not shown yet (Valorant, Dota 2, Siege). The forecast is the blend
 * of the cached rows `bx:ra=0.5` and `pelo:k=24` (`build-check.ts` shows the app's own code gives
 * the same rows). On the test window, the chances the page would show plainly (`firm`): log-loss
 * below a coin's and below M0's on the same series, and ECE at most 0.10.
 *
 *   RATINGS_DATA=… CACHED_ONLY=1 node gate-v2.ts [valorant,dota2,r6siege]
 */
import { blendOutcome } from "../../../../packages/domain/src/predict/shown.ts";
import type { Game } from "../data.ts";
import { type Scored, pairedDiff, summarize } from "../metrics.ts";
import type { Row } from "../models.ts";
import { GAME_NAME, ci, fmt } from "./common.ts";
import { rowsFor, testRows } from "./core.ts";

const GAMES = (process.argv[2]?.split(",") ?? ["valorant", "dota2", "r6siege"]) as Game[];
const COIN = Math.log(2);
console.log(
  "| Game | Firm series (share) | Log-loss firm | Coin | M0 on the same | Δ vs M0 [95% CI] | ECE firm | Gate |",
);
console.log("|---|--:|--:|--:|--:|---|--:|---|");
for (const g of GAMES) {
  const S = testRows(rowsFor(g, "bx:ra=0.5"));
  const E = testRows(rowsFor(g, "pelo:k=24"));
  const M = new Map(testRows(rowsFor(g, "M0")).map((r) => [r.key, r]));
  const F: Row[] = S.map((r, i) => ({
    ...r,
    p: blendOutcome(
      { win: r.p, draw: 0, loss: 1 - r.p },
      { win: E[i]!.p, draw: 0, loss: 1 - E[i]!.p },
    ).win,
  }));
  const firm = F.filter((r) => r.firm && M.has(r.key));
  const m0 = firm.map((r) => M.get(r.key)!);
  const s = summarize(firm as Scored[]);
  const sm = summarize(m0 as Scored[]);
  const pass = s.logLoss < COIN && s.logLoss < sm.logLoss && s.ece <= 0.1;
  console.log(
    `| ${GAME_NAME[g]} | ${firm.length} (${((100 * firm.length) / F.length).toFixed(0)}%) | ${fmt(s.logLoss)} | ${fmt(COIN)} | ${fmt(sm.logLoss)} | ${ci(pairedDiff(m0 as Scored[], firm as Scored[]))} | ${fmt(s.ece, 3)} | ${pass ? "passes" : "fails"} |`,
  );
}
