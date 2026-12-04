/**
 * Shared ground for the Ratings v2 study (docs/research/RATINGS-V2.md): every year of all six
 * team games, the fixed windows, a fast line-up index, and the shipped strengths model walked
 * forward the way production runs it (a fit as of each day over the last 730 days, REACH in
 * `apps/web/convex/ratingsWalk.ts`).
 *
 * Data: `.local/ux/ratings/results.jsonl` (`pull.mjs --prod`) and `lineups.jsonl`
 * (`pull-lineups.mjs --prod`). Nothing here reads the network.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DATA, DAY, type Game, type Res } from "../data.ts";
import { bestOfScore } from "../../../../packages/domain/src/predict/series.ts";
import {
  type StrengthOptions,
  Strengths,
} from "../../../../packages/domain/src/predict/strength.ts";
import type { Model, Row } from "../models.ts";

export { DAY };
/** The six games; `V2_GAMES=valorant,dota2` narrows a run. */
export const ALL_GAMES: Game[] = process.env.V2_GAMES
  ? (process.env.V2_GAMES.split(",") as Game[])
  : ["cs2", "lol", "dota2", "valorant", "r6siege", "rocket-league"];
export const GAME_NAME: Record<Game, string> = {
  cs2: "CS2",
  lol: "League",
  dota2: "Dota 2",
  valorant: "Valorant",
  r6siege: "Siege",
  "rocket-league": "Rocket League",
};

/** Windows, fixed before any v2 model was run (RATINGS-V2.md §2.2). Days since 1970. */
const dayOf = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY);
export const TUNE_FROM = dayOf("2022-01-01");
export const TEST_FROM = dayOf("2025-01-01");
export const TEST_TO = dayOf("2026-12-01");

export interface Res2 extends Res {
  league?: string;
  event?: string;
  stage?: string;
  lan?: boolean;
  names: [string, string];
  label?: string;
}

interface Stored {
  key: string;
  game: string;
  at: number;
  teams: string[];
  names?: string[];
  winner?: number;
  score: number[];
  tier?: string;
  league?: string;
  event?: string;
  stage?: string;
  lan?: boolean;
  source?: string;
  label?: string;
}

let cache: Res2[] | undefined;
/** Every PandaScore result of the six games, oldest first (start.gg's sets are left out, §15). */
export function loadAll(): Res2[] {
  if (cache) return cache;
  const out: Res2[] = [];
  const text = readFileSync(join(DATA, "results.jsonl"), "utf8");
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const r = JSON.parse(line) as Stored;
    if (r.source) continue;
    if (!ALL_GAMES.includes(r.game as Game)) continue;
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
      league: r.league,
      event: r.event,
      stage: r.stage,
      lan: r.lan,
      names: [r.names?.[0] ?? a, r.names?.[1] ?? b],
      label: r.label,
    });
  }
  out.sort((x, y) => x.at - y.at || x.key.localeCompare(y.key));
  cache = out;
  return out;
}

export const ofGame = (game: Game) => loadAll().filter((r) => r.game === game);

type Span = { from: number; to: number; who: string[] };
let spans: Map<string, Span[]> | undefined;
function loadSpans(): Map<string, Span[]> {
  if (spans) return spans;
  spans = new Map();
  const text = readFileSync(join(DATA, "lineups.jsonl"), "utf8");
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const row = JSON.parse(line) as {
      team: string;
      src?: string;
      played?: { from: string; to: string; who: string[] }[];
    };
    if (row.src && row.src !== "events") continue;
    for (const p of row.played ?? []) {
      const from = dayOf(p.from);
      const to = dayOf(p.to);
      if (!Number.isFinite(from) || !Number.isFinite(to) || p.who.length < 2) continue;
      const list = spans.get(row.team) ?? [];
      list.push({ from, to, who: [...p.who].sort() });
      spans.set(row.team, list);
    }
  }
  return spans;
}

/** The line-up a team fielded on a day: the shortest event span that holds it (as `roster.ts`). */
export function lineupAt(team: string, day: number): string[] | undefined {
  let best: Span | undefined;
  for (const s of loadSpans().get(team) ?? [])
    if (s.from <= day && day <= s.to && (!best || s.to - s.from < best.to - best.from)) best = s;
  return best?.who;
}

/**
 * Round 2: the line-up a team fielded last on or before a day (its latest event span that began
 * by then), or null if none is known: for reading a fit over all years "as of" a past day.
 */
export function lineupAsOf(team: string, day: number): string[] | null {
  let best: Span | undefined;
  for (const s of loadSpans().get(team) ?? [])
    if (s.from <= day && (!best || s.from > best.from)) best = s;
  return best?.who ?? null;
}

/** Production's reach: a fit reads the last 730 days only. */
export const REACH_DAYS = 730;

/**
 * The shipped strengths (`strength.ts`) walked forward day by day, as production runs them: a
 * fit as of each day, over the results of the 730 days before (older records are dropped from
 * the model as the walk passes them, which is what production's window read does).
 */
export function strengthWalker(
  name: string,
  options: Partial<StrengthOptions>,
  opts: {
    players?: boolean;
    league?: boolean;
    reach?: number;
    /** Round 2: the research copy (`strength-x.ts`) and what it reads of each series. */
    make?: () => Strengths;
    leagueKey?: (r: Res2) => string | undefined;
    region?: (r: Res2) => string | undefined;
    weight?: (r: Res2) => number;
  } = {},
): Model & { model: Strengths } {
  const model = opts.make ? opts.make() : new Strengths(options);
  const reach = (opts.reach ?? REACH_DAYS) * DAY;
  let fitted = -1;
  let pruned = -Infinity;
  const lu = (t: string, d: number) => (opts.players ? lineupAt(t, d) : undefined);
  return {
    name,
    model,
    predict(r) {
      if (fitted !== r.day) {
        const now = r.day * DAY;
        if (now - pruned > 30 * DAY) {
          // biome-ignore lint: the research harness trims the private record list
          const m = model as unknown as { recs: { at: number }[] };
          m.recs = m.recs.filter((x) => x.at >= now - reach);
          pruned = now;
        }
        model.fit(now);
        fitted = r.day;
      }
      const lus = opts.players ? ([lu(r.a, r.day), lu(r.b, r.day)] as const) : undefined;
      const f = model.forecast(r.a, r.b, {
        bestOf: r.bestOf,
        now: r.day * DAY,
        tier: r.tier,
        lineups: lus,
      });
      const p = f.draw ? f.win / (f.win + f.loss) : f.win;
      // The two sides' means and variances on the logistic scale, for blending points (§4.6).
      // biome-ignore lint: the research harness reads the private side()
      const side = (model as any).side.bind(model);
      const sa = side(r.a, lus?.[0], r.tier);
      const sb = side(r.b, lus?.[1], r.tier);
      return {
        p,
        firm: f.firm,
        spread: f.spread,
        d: sa.mean - sb.mean,
        v: sa.variance + sb.variance,
      };
    },
    add(day) {
      for (const r of day as Res2[])
        model.add({
          at: r.at,
          teams: [r.a, r.b],
          score: r.score,
          winner: r.winner,
          tier: r.tier,
          league: opts.leagueKey ? opts.leagueKey(r) : opts.league ? r.league : undefined,
          lineups: opts.players ? [lu(r.a, r.day), lu(r.b, r.day)] : undefined,
          ...(opts.region ? { region: opts.region(r) } : {}),
          ...(opts.weight ? { weight: opts.weight(r) } : {}),
        } as Parameters<Strengths["add"]>[0]);
    },
  };
}

export const inWindow = (rows: readonly Row[], from: number, to: number) =>
  rows.filter((r) => r.day >= from && r.day < to);

export const fmt = (x: number, d = 4) => (Number.isFinite(x) ? x.toFixed(d) : "–");
export const signed = (x: number, d = 4) => (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(d);
export const ci = (m: { mean: number; lo: number; hi: number }, d = 4) =>
  `${signed(m.mean, d)} [${signed(m.lo, d)}, ${signed(m.hi, d)}]`;

/**
 * Round 2, §6 (event importance): each series' place in its event, from the order of its
 * stages, since stage names are not in the copy. "final": the event's last decided series (an
 * event of 4+ series); "playoff": the event's last stage, where it has 2+ stages; else "group".
 */
let stageCache: Map<string, "final" | "playoff" | "group"> | undefined;
export function stageOf(r: Res2): "final" | "playoff" | "group" {
  if (!stageCache) {
    stageCache = new Map();
    const byEvent = new Map<string, Res2[]>();
    for (const x of loadAll()) {
      if (!x.event) continue;
      const k = `${x.game}|${x.event}`;
      const l = byEvent.get(k) ?? [];
      l.push(x);
      byEvent.set(k, l);
    }
    for (const list of byEvent.values()) {
      const firstOf = new Map<string, number>();
      for (const x of list) if (x.stage && !firstOf.has(x.stage)) firstOf.set(x.stage, x.at);
      let last: string | undefined;
      let lastAt = -Infinity;
      for (const [st, at] of firstOf) if (at > lastAt) [last, lastAt] = [st, at];
      const decided = list.filter((x) => x.winner !== undefined);
      const fin = decided.length >= 4 ? decided[decided.length - 1]!.key : undefined;
      for (const x of list)
        stageCache.set(
          x.key,
          x.key === fin ? "final" : firstOf.size >= 2 && x.stage === last ? "playoff" : "group",
        );
    }
  }
  return stageCache.get(r.key) ?? "group";
}
