/**
 * RATINGS-V2.md §4.2: for each game and model family, the setting with the lowest log-loss on
 * the tuning window (2022–2024), from the rows `core.ts run` cached. Prints the choice per game,
 * and the command that scores the choices once on the test window.
 *
 *   node scripts/research/ratings/v2/select.ts <spec> [<spec> …]    (the specs to choose among)
 */
import { existsSync } from "node:fs";
import type { Game } from "../data.ts";
import { summarize, type Scored } from "../metrics.ts";
import { ALL_GAMES, GAME_NAME, fmt } from "./common.ts";
import { rowsFor, tuneRows } from "./core.ts";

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

if (import.meta.main) {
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
