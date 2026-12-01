/**
 * The data the ratings study runs on, read from local copies (docs/research/RATINGS.md, §3).
 *
 * - `results.jsonl`: Kiming's `results` table, every finished series of the six team games that
 *   PandaScore lists (two years back until 2026-12-01; every year since `backfill.ts`), one JSON
 *   document per line (`pull.mjs` makes it).
 * - `lineups.jsonl`: Kiming's `lineups` table, who played for which team at which event.
 * - `world.json`: the shared snapshot the site serves at /data/world.json (chess games).
 *
 * How to make the copies is in RATINGS.md, §3.1. The folder defaults to `.local/ux/ratings`;
 * `RATINGS_DATA` points elsewhere.
 */

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { bestOfScore } from "../../../packages/domain/src/predict/series.ts";

export const DATA = resolve(process.env.RATINGS_DATA ?? ".local/ux/ratings");
export const DAY = 24 * 60 * 60 * 1000;

export type Game = "cs2" | "lol" | "rocket-league" | "valorant" | "dota2" | "r6siege";
/**
 * The games a run reads: the study's three, or those `RATINGS_GAMES` names
 * ("valorant,dota2,r6siege" for the backtest of the games added later, `gate.ts`).
 */
export const GAMES: Game[] = process.env.RATINGS_GAMES
  ? (process.env.RATINGS_GAMES.split(",") as Game[])
  : ["cs2", "lol", "rocket-league"];

export interface Res {
  key: string;
  game: Game;
  at: number;
  /** Days since 1970-01-01, UTC. */
  day: number;
  a: string;
  b: string;
  winner?: 0 | 1;
  score: [number, number];
  tier: string;
  bestOf: number;
}

function lines<T>(file: string): T[] {
  return readFileSync(join(DATA, file), "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as T);
}

interface StoredResult {
  key: string;
  game: string;
  at: number;
  teams: string[];
  winner?: number;
  score: number[];
  tier?: string;
}

/** Every result, oldest first; ties in time broken by key so that runs repeat exactly. */
export function loadResults(): Res[] {
  const out: Res[] = [];
  for (const r of lines<StoredResult>("results.jsonl")) {
    if (!GAMES.includes(r.game as Game)) continue;
    const [a, b] = r.teams;
    if (!a || !b || a === b) continue;
    const score: [number, number] = [r.score[0] ?? 0, r.score[1] ?? 0];
    out.push({
      key: r.key,
      game: r.game as Game,
      at: r.at,
      day: Math.floor(r.at / DAY),
      a,
      b,
      winner: r.winner === 0 || r.winner === 1 ? r.winner : undefined,
      score,
      tier: (r.tier ?? "").toLowerCase(),
      bestOf: bestOfScore(score),
    });
  }
  return out.sort((x, y) => x.at - y.at || x.key.localeCompare(y.key));
}

export interface LineupRow {
  team: string;
  game: string;
  src: string;
  played?: { from: string; to: string; who: string[] }[];
}

/** Each team's event line-ups, as day spans with the players' ids. */
export function loadLineups(): Map<string, { from: number; to: number; who: string[] }[]> {
  const out = new Map<string, { from: number; to: number; who: string[] }[]>();
  for (const row of lines<LineupRow>("lineups.jsonl")) {
    // Valve's files name players by handle, not by id; only PandaScore's event line-ups are used.
    if (row.src !== "events") continue;
    for (const p of row.played ?? []) {
      const from = Math.floor(Date.parse(`${p.from}T00:00:00Z`) / DAY);
      const to = Math.floor(Date.parse(`${p.to}T00:00:00Z`) / DAY);
      if (!Number.isFinite(from) || !Number.isFinite(to) || p.who.length < 2) continue;
      const list = out.get(row.team) ?? [];
      list.push({ from, to, who: [...p.who].sort() });
      out.set(row.team, list);
    }
  }
  return out;
}

export function loadWorld(): {
  frame: {
    tournaments: {
      id: string;
      discipline: string;
      name: string;
      tier: string;
      timeControl?: { speed?: string };
    }[];
    competitors: {
      id: string;
      kind: string;
      discipline: string;
      rating?: { system: string; value: number };
      title?: string;
    }[];
  };
  settled: {
    id: string;
    tournamentId: string;
    scheduledAt: string;
    status: string;
    sides: { competitorId: string | null }[];
    games: { winner?: number | "draw"; firstSide?: number; status: string; label: string }[];
  }[];
} {
  return JSON.parse(readFileSync(join(DATA, "world.json"), "utf8"));
}
