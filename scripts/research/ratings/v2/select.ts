/**
 * RATINGS-V2.md §4.2: for each game and model family, the setting with the lowest log-loss on
 * the tuning window (2022–2024), from the rows `core.ts run` cached. Prints the choice per game,
 * and the command that scores the choices once on the test window.
 *
 *   node scripts/research/ratings/v2/select.ts <spec> [<spec> …]    (the specs to choose among)
 */
import { existsSync } from "node:fs";
import type { Game } from "../data.ts";
import { intervalOf, pairedDiff, summarize, type Scored } from "../metrics.ts";
import { ALL_GAMES, GAME_NAME, ci, fmt } from "./common.ts";
import { rowsFor, testRows, tuneRows } from "./core.ts";

const family = (spec: string) => {
  const kind = spec.split(":")[0]!;
  const players = /(^|,)p=1(,|$)/.test(spec) ? "+players" : "";
  return kind === "bt" || kind === "ship" ? "bt" : kind + players;
};

export function choose(specs: string[], games: Game[] = ALL_GAMES) {
  const out: Record<string, Record<string, { spec: string; ll: number }>> = {};
  for (const g of games) {
    out[g] = {};
    for (const s of specs) {
      let rows;
      try {
        rows = tuneRows(rowsFor(g, s));
      } catch {
        continue;
      }
      const ll = summarize(rows as Scored[]).logLoss;
      const f = family(s);
      if (!out[g]![f] || ll < out[g]![f]!.ll) out[g]![f] = { spec: s, ll };
    }
  }
  return out;
}

if (import.meta.main && !["test", "compact"].includes(process.argv[2]!)) {
  const specs = process.argv.slice(2);
  const best = choose(specs);
  const fams = [...new Set(specs.map(family))];
  console.log(`| Family | ${ALL_GAMES.map((g) => GAME_NAME[g]).join(" | ")} |`);
  console.log(`|---|${ALL_GAMES.map(() => "---").join("|")}|`);
  for (const f of fams)
    console.log(
      `| ${f} | ${ALL_GAMES.map((g) => (best[g]![f] ? `${best[g]![f]!.spec} (${fmt(best[g]![f]!.ll)})` : "–")).join(" | ")} |`,
    );
  void existsSync;
}

/**
 * `select.ts test <spec…>`: the setting each family chose on tuning, scored once on the test
 * window, with paired differences against M0 and against the shipped model.
 */
export function testChosen(specs: string[], games: Game[] = ALL_GAMES) {
  const best = choose(specs, games);
  console.log("\n| Game | Family | Chosen on 2022–2024 | Tuning log-loss | Test log-loss [95% CI] | Δ vs M0 [95% CI] | Δ vs shipped [95% CI] | Accuracy | ECE |");
  console.log("|---|---|---|--:|---|---|---|--:|--:|");
  for (const g of games) {
    const m0 = testRows(rowsFor(g, "M0")) as Scored[];
    const ship = testRows(rowsFor(g, "ship")) as Scored[];
    const fams = Object.entries(best[g]!).sort((a, b) => a[1].ll - b[1].ll);
    for (const [f, c] of fams) {
      const r = testRows(rowsFor(g, c.spec)) as Scored[];
      const s = summarize(r);
      const iv = intervalOf(r);
      console.log(
        `| ${GAME_NAME[g]} | ${f} | ${c.spec} | ${fmt(c.ll)} | ${fmt(s.logLoss)} [${fmt(iv.lo)}, ${fmt(iv.hi)}] | ${c.spec === "M0" ? "–" : ci(pairedDiff(m0, r))} | ${c.spec === "ship" ? "–" : ci(pairedDiff(ship, r))} | ${(100 * s.accuracy).toFixed(1)}% | ${fmt(s.ece, 3)} |`,
      );
    }
  }
}
if (import.meta.main && process.argv[2] === "test") testChosen(process.argv.slice(3));

/**
 * `select.ts compact <spec…>`: one row per game, one column per family (the setting chosen on
 * tuning), cells = test log-loss and the paired difference to the shipped model. §4.3's table.
 */
export function compact(specs: string[], games: Game[] = ALL_GAMES) {
  const best = choose(specs, games);
  const cols: [string, (f: string) => boolean][] = [
    ["M0 (Glicko-2, series)", (f) => f === "M0"],
    ["Elo (maps)", (f) => f === "elo"],
    ["Elo + margin", (f) => f === "elomov"],
    ["Glicko-2 (maps)", (f) => f === "g2"],
    ["TrueSkill", (f) => f === "ts"],
    ["Weng–Lin", (f) => f === "wl"],
    ["Kalman", (f) => f === "kf"],
    ["best filter + players", (f) => f.endsWith("+players")],
    ["BT smoother (chosen)", (f) => f === "bt"],
  ];
  console.log(`| Game | shipped | ${cols.map((c) => c[0]).join(" | ")} |`);
  console.log(`|---|--:|${cols.map(() => "---").join("|")}|`);
  for (const g of games) {
    const ship = testRows(rowsFor(g, "ship")) as Scored[];
    const cells = cols.map(([, pick]) => {
      const cands = Object.entries(best[g]!).filter(([f]) => pick(f));
      if (!cands.length) return "–";
      const [, c] = cands.sort((a, b) => a[1].ll - b[1].ll)[0]!;
      const r = testRows(rowsFor(g, c.spec)) as Scored[];
      const d = c.spec === "ship" ? "" : ` (${ci(pairedDiff(ship, r)).split(" [")[0]})`;
      const name = c.spec === "ship" ? "ship" : c.spec;
      return `${fmt(summarize(r).logLoss)}${d}<br><sub>${name}</sub>`;
    });
    console.log(`| ${GAME_NAME[g]} | ${fmt(summarize(ship).logLoss)} | ${cells.join(" | ")} |`);
  }
}
if (import.meta.main && process.argv[2] === "compact") compact(process.argv.slice(3));
