/**
 * RATINGS-V2.md §4.4: LAN against online, and the event's tier. Neither has a "home" side, so
 * neither can shift a chance one way; what they can change is how far strength shows in results
 * (a LAN or a big final may be played closer to form). That is tested as a stretch of the
 * forecast's log-odds per group (Platt 1999), fitted on the tuning window and scored on the
 * test window, against one stretch for all.
 *
 *   node scripts/research/ratings/v2/stretch.ts [spec]
 */
import { type Scored, pairedDiff, summarize } from "../metrics.ts";
import type { Row } from "../models.ts";
import { ALL_GAMES, GAME_NAME, ci, ofGame } from "./common.ts";
import { rowsFor, testRows, tuneRows } from "./core.ts";
import { platt } from "./scale.ts";

const apply = (r: Row, ab: [number, number]) => {
  const p = Math.min(1 - 1e-9, Math.max(1e-9, r.p));
  return { ...r, p: 1 / (1 + Math.exp(-(ab[0] + ab[1] * Math.log(p / (1 - p))))) };
};

const spec = process.argv[2] ?? "ship";
console.log(
  `\nStretch of ${spec}'s log-odds by group, fitted on 2022–2024, Δ log-loss on 2025-01 to 2026-11 against one stretch for all (negative: the groups differ usefully).\n`,
);
console.log(
  "| Game | Grouping | Stretch per group (tuning) | Test n | Δ vs one stretch [95% CI] |",
);
console.log("|---|---|---|--:|---|");
for (const g of ALL_GAMES) {
  const res = new Map(ofGame(g).map((r) => [r.key, r] as const));
  const all = rowsFor(g, spec);
  const groupings: [string, (r: Row) => string | undefined][] = [
    [
      "LAN / online",
      (r) =>
        res.get(r.key)?.lan === undefined ? undefined : res.get(r.key)!.lan ? "LAN" : "online",
    ],
    [
      "tier S–A / B–D",
      (r) =>
        ["s", "a"].includes(r.tier) ? "S–A" : ["b", "c", "d"].includes(r.tier) ? "B–D" : undefined,
    ],
    ["best of 1 / 3+", (r) => (r.bestOf === 1 ? "Bo1" : "Bo3+")],
  ];
  for (const [label, key] of groupings) {
    const tune = tuneRows(all).filter((r) => key(r) !== undefined);
    const test = testRows(all).filter((r) => key(r) !== undefined);
    if (test.length < 200) continue;
    const one = platt(tune);
    const groups = [...new Set(tune.map(key))] as string[];
    const per = new Map(groups.map((k) => [k, platt(tune.filter((r) => key(r) === k))] as const));
    const base = test.map((r) => apply(r, one));
    const grouped = test.map((r) => apply(r, per.get(key(r)!) ?? one));
    const d = pairedDiff(base as Scored[], grouped as Scored[]);
    void summarize;
    console.log(
      `| ${GAME_NAME[g]} | ${label} | ${groups.map((k) => `${k} ${per.get(k)![1].toFixed(2)}`).join(", ")} (all ${one[1].toFixed(2)}) | ${test.length} | ${ci(d)} |`,
    );
  }
}

console.log(
  `\nOne stretch per game (fitted on 2022–2024) against none, on 2025-01 to 2026-11 (negative: the stretch helps).\n`,
);
console.log("| Game | Stretch a, b (tuning) | Test n | Log-loss without → with | Δ [95% CI] |");
console.log("|---|---|--:|---|---|");
for (const g of ALL_GAMES) {
  const all = rowsFor(g, spec);
  const ab = platt(tuneRows(all));
  const test = testRows(all) as Scored[];
  const st = test.map((r) => apply(r as Row, ab)) as Scored[];
  console.log(
    `| ${GAME_NAME[g]} | ${ab[0].toFixed(3)}, ${ab[1].toFixed(3)} | ${test.length} | ${summarize(test).logLoss.toFixed(4)} → ${summarize(st).logLoss.toFixed(4)} | ${ci(pairedDiff(test, st))} |`,
  );
}
