/**
 * RATINGS-V2.md §4: which core model is best per game. Every model is walked forward over every
 * year of a game; each day's series are forecast from the days before. Rows are kept per game
 * and model, so later steps pair them.
 *
 *   node scripts/research/ratings/v2/core.ts run <game> <spec> [<spec> …]
 *   node scripts/research/ratings/v2/core.ts report <tune|test> <game|all> <base> <spec> [<spec> …]
 *
 * Specs:
 *   M0                         the site before 2026-12 (Glicko-2 on series, weekly)
 *   elo:k=16                   Elo on maps
 *   elomov:k=48                Elo on series with FiveThirtyEight's margin multiplier
 *   g2:d=1                     Glicko-2 on maps, rating periods of d days, tier starts
 *   ts:b=4.17,t=0.05,p=0       TrueSkill (β, τ² per day, players on/off), μ0 25, σ0 25/3
 *   wl:b=4.17,t=0.05,p=0       Weng–Lin Bradley–Terry (OpenSkill), same units
 *   kf:e=0.002,s0=1            simplified Kalman filter: ε per day (logits²), σ0 (logits)
 *   bt:h=120,sd=1,p=2,lg=0     the shipped strengths: half-life, team sd, player sd, league sd
 *   ship                       the shipped strengths with production's per-game options
 *   pelo:k=16                  round 2: Elo per player, a side = mean of its line-up (PLAYER-RATINGS.md)
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA, type Game } from "../data.ts";
import { type Scored, intervalOf, pairedDiff, summarize } from "../metrics.ts";
import { type Model, type Row, elo, ladderModel, production, walk } from "../models.ts";
import { STRENGTH_MODEL } from "../../../../packages/domain/src/predict/strength.ts";
import {
  ALL_GAMES,
  GAME_NAME,
  TEST_FROM,
  TEST_TO,
  TUNE_FROM,
  ci,
  fmt,
  ofGame,
  stageOf,
  strengthWalker,
} from "./common.ts";
import { filterModel } from "./filters.ts";
import { regionOf } from "./regions.ts";
import { elo2 } from "./elo2.ts";
import { playerElo } from "./pelo.ts";
import { Strengths as StrengthsX } from "./strength-x.ts";
import type { Strengths } from "../../../../packages/domain/src/predict/strength.ts";

const OUT = join(DATA, "v2rows");

function kv(spec: string): Record<string, string> {
  const i = spec.indexOf(":");
  if (i < 0) return {};
  return Object.fromEntries(
    spec
      .slice(i + 1)
      .split(",")
      .map((x) => x.split("=") as [string, string]),
  );
}

export function modelOf(spec: string, game: Game): Model {
  const o = kv(spec);
  const n = (k: string, d: number) => (o[k] === undefined ? d : Number(o[k]));
  const kind = spec.split(":")[0];
  switch (kind) {
    case "M0":
      return production();
    case "elo":
      return elo({ name: spec, k: n("k", 16), unit: "map" });
    case "elomov":
      return elo({ name: spec, k: n("k", 48), unit: "series", mov: true });
    case "g2":
      return ladderModel(spec, {
        unit: "map",
        periodDays: n("d", 1),
        prior: "tier",
        startDeviation: n("sd0", 350),
      });
    case "ts":
      return filterModel({
        name: spec,
        kind: "trueskill",
        mu0: 25,
        sigma0: n("s0", 25 / 3),
        beta: n("b", 25 / 6),
        tau2PerDay: n("t", 0.05),
        players: o.p === "1",
      });
    case "wl":
      return filterModel({
        name: spec,
        kind: "wenglin",
        mu0: 25,
        sigma0: n("s0", 25 / 3),
        beta: n("b", 25 / 6),
        tau2PerDay: n("t", 0.05),
        players: o.p === "1",
      });
    case "kf":
      return filterModel({
        name: spec,
        kind: "kalman",
        sigma0: n("s0", 1),
        beta: 0,
        tau2PerDay: n("e", 0.002),
        players: o.p === "1",
      });
    case "bt":
      return strengthWalker(
        spec,
        {
          halfLife: n("h", STRENGTH_MODEL.halfLife),
          teamSd: n("sd", STRENGTH_MODEL.teamSd),
          playerSd: n("p", STRENGTH_MODEL.playerSd),
          tierPrior: o.tier !== "0",
          leagueSd: n("lg", 0) || undefined,
        },
        { players: n("p", 2) > 0, league: n("lg", 0) > 0, reach: n("reach", 730) },
      );
    case "pelo":
      return playerElo({ name: spec, k: n("k", 16) });
    case "elok":
      return elo2({
        name: spec,
        k0: n("k0", 40),
        k1: n("k1", 20),
        n: n("n", 30),
        tierStart: o.ts === "1",
        cap: n("cap", 0) || undefined,
        imp: { s: n("is", 1), a: n("ia", 1), final: n("if", 1), playoff: n("ip", 1) },
      });
    case "bx": {
      // Round 2: the research copy with region, state-space and importance options.
      const tierW: Record<string, number> = {
        s: n("ws", 1),
        a: n("wa", 1),
        b: n("wb", 1),
        c: n("wc", 1),
        d: n("wd", 1),
      };
      const stageW = { final: n("wf", 1), playoff: n("wp", 1), group: 1 };
      const weighted = ["ws", "wa", "wb", "wc", "wd", "wf", "wp"].some((k) => o[k] !== undefined);
      const rgt = n("rgt", 0);
      const lg = n("lg", 0) || rgt;
      return strengthWalker(
        spec,
        {},
        {
          players: n("p", 2) > 0,
          reach: n("reach", 730),
          make: () =>
            new StrengthsX({
              halfLife: n("h", 180),
              teamSd: n("sd", STRENGTH_MODEL.teamSd),
              playerSd: n("p", STRENGTH_MODEL.playerSd),
              leagueSd: lg || undefined,
              regionSd: n("ra", 0) || undefined,
              periodDays: n("pd", 0) || undefined,
              rwSd: n("rw", 0.1),
            }) as unknown as Strengths,
          leagueKey: rgt
            ? (r) => {
                const g = regionOf(r.label, game);
                return g ? `${g}|${r.tier || "d"}` : undefined;
              }
            : lg
              ? (r) => r.league
              : undefined,
          region: n("ra", 0) ? (r) => regionOf(r.label, game) : undefined,
          weight: weighted ? (r) => (tierW[r.tier] ?? 1) * stageW[stageOf(r)] : undefined,
        },
      );
    }
    case "ship":
      return strengthWalker(spec, game === "lol" ? { leagueSd: 1.5 } : {}, {
        players: true,
        league: game === "lol",
      });
    default:
      throw new Error(`unknown spec ${spec}`);
  }
}

const file = (game: string, spec: string) =>
  join(OUT, game, `${spec.replace(/[^a-zA-Z0-9=.,_-]/g, "_")}.jsonl`);

export function rowsFor(game: Game, spec: string, recompute = false): Row[] {
  const f = file(game, spec);
  if (!recompute && existsSync(f))
    return readFileSync(f, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Row);
  if (process.env.CACHED_ONLY) throw new Error(`${game} ${spec}: not computed yet`);
  const t0 = Date.now();
  const results = ofGame(game);
  const isBt = spec.startsWith("bt") || spec.startsWith("bx") || spec === "ship";
  // A strengths fit reads only the 730 days before it; nothing older needs feeding.
  const from = isBt ? results.findIndex((r) => r.day >= TUNE_FROM - 800) : 0;
  const rows = walk(modelOf(spec, game), results.slice(Math.max(0, from)), TUNE_FROM).filter(
    (r) => r.day < TEST_TO,
  );
  mkdirSync(join(OUT, game), { recursive: true });
  writeFileSync(f, rows.map((r) => JSON.stringify(r)).join("\n"));
  console.error(
    `${game} ${spec}: ${rows.length} rows in ${((Date.now() - t0) / 1000).toFixed(0)} s`,
  );
  return rows;
}

export const tuneRows = (rows: Row[]) =>
  rows.filter((r) => r.day >= TUNE_FROM && r.day < TEST_FROM);
export const testRows = (rows: Row[]) => rows.filter((r) => r.day >= TEST_FROM && r.day < TEST_TO);

function report(window: "tune" | "test", games: Game[], base: string, specs: string[]) {
  const pick = window === "tune" ? tuneRows : testRows;
  console.log(
    `\n### ${window === "tune" ? "Tuning window (2022–2024)" : "Test window (2025-01 to 2026-11)"}\n`,
  );
  console.log(
    "| Game | Model | n | Log-loss [95% CI] | Δ vs " +
      base +
      " [95% CI] | Brier | Accuracy | ECE |",
  );
  console.log("|---|---|--:|---|---|--:|--:|--:|");
  for (const g of games) {
    const b = pick(rowsFor(g, base));
    for (const spec of [base, ...specs]) {
      const r = pick(rowsFor(g, spec));
      if (r.length !== b.length)
        throw new Error(`${g} ${spec}: ${r.length} rows against ${b.length}`);
      const s = summarize(r as Scored[]);
      const iv = intervalOf(r as Scored[]);
      const d = spec === base ? "–" : ci(pairedDiff(b as Scored[], r as Scored[]));
      console.log(
        `| ${GAME_NAME[g]} | ${spec} | ${s.n} | ${fmt(s.logLoss)} [${fmt(iv.lo)}, ${fmt(iv.hi)}] | ${d} | ${fmt(s.brier)} | ${(100 * s.accuracy).toFixed(1)}% | ${fmt(s.ece, 3)} |`,
      );
    }
  }
}

if (import.meta.main) {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === "run") {
    const [game, ...specs] = args;
    const games = game === "all" ? ALL_GAMES : [game as Game];
    for (const g of games) for (const s of specs) rowsFor(g, s, process.env.FORCE === "1");
  } else if (cmd === "report") {
    const [window, game, base, ...specs] = args;
    report(window as "tune" | "test", game === "all" ? ALL_GAMES : [game as Game], base!, specs);
  } else {
    console.error("usage: core.ts run|report …");
  }
}
