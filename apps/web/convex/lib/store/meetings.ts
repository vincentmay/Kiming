import { v } from "convex/values";
import { type Match, seriesScore, winnerOf } from "@bearing/domain";
import type { QueryCtx } from "../../_generated/server";
import { rowOf } from "../rows";
import type { TeamSeries } from "./results";

export const past = v.object({
  id: v.string(),
  at: v.string(),
  event: v.string(),
  opponentId: v.string(),
  opponent: v.string(),
  image: v.optional(v.string()),
  score: v.array(v.number()),
  won: v.optional(v.boolean()),
});

type Past = typeof past.type;

/** Series a team's latest history holds at most. */
export const LATEST = 100;

/**
 * A team's looked-up history and its series from `results` as one list, the newest first: one
 * entry per match, the looked-up one where both have it (it carries the opponent's mark).
 */
export function mergeHistory(looked: Past[], kept: TeamSeries[]): Past[] {
  const out = new Map<string, Past>();
  for (const g of looked) out.set(g.id, g);
  for (const s of kept) {
    if (out.has(s.id)) continue;
    out.set(s.id, {
      id: s.id,
      at: s.at,
      event: s.event,
      opponentId: s.opponentId,
      opponent: s.opponent,
      score: s.score,
      won: s.won,
    });
  }
  return [...out.values()].sort((x, y) => y.at.localeCompare(x.at));
}

/** Rows read from each layer for one pair, at most. */
const LAYER = 200;

export const meeting = v.object({
  /** The match as the store would name it, so that one it has can be linked. */
  id: v.string(),
  at: v.string(),
  /** The event's name where it is known, else empty. */
  event: v.string(),
  /** The event's id in the store, where the match is one the store has. */
  eventId: v.optional(v.string()),
  /** Series score, in the order of the pair's two ids. */
  score: v.array(v.number()),
  /** Which of the two won: 0 or 1; absent for a draw or an unknown end. */
  winner: v.optional(v.number()),
});

export type Meeting = typeof meeting.type;

/** The two ids in a fixed order, so that a pair has one name whoever is named first. */
export function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * Meetings from several layers as one list, the latest first: one entry per match, taken from
 * the first layer that has it (the layers go from the most to the least detailed), with the
 * event's name filled in from a later layer where the first lacks it.
 */
export function mergeMeetings(...layers: Meeting[][]): Meeting[] {
  const out = new Map<string, Meeting>();
  for (const layer of layers)
    for (const m of layer) {
      const had = out.get(m.id);
      if (!had) out.set(m.id, m);
      else if (!had.event && m.event) out.set(m.id, { ...had, event: m.event });
    }
  return [...out.values()].sort((x, y) => y.at.localeCompare(x.at));
}

/** A stored match between `a` and another as a meeting, told from `a`'s side; null if not over. */
export function meetingOfMatch(m: Match, a: string): Meeting | null {
  if (m.status !== "finished" || m.sides.length !== 2 || m.withdrawn) return null;
  const first = m.sides[0]?.competitorId === a ? 0 : 1;
  const score = seriesScore(m);
  const won = winnerOf(m);
  return {
    id: m.id,
    at: m.scheduledAt,
    event: "",
    eventId: m.tournamentId,
    score: first === 0 ? score : [...score].reverse(),
    winner: typeof won === "number" ? (won === first ? 0 : 1) : undefined,
  };
}

/** Everything the store holds on the pair, told from `a`'s side. */
export async function stored(
  ctx: QueryCtx,
  a: string,
  b: string,
  /** How many matches of each layer are read at most. */
  most = LAYER,
): Promise<Meeting[]> {
  const played: Meeting[] = [];
  for (const sides of [
    [{ competitorId: a }, { competitorId: b }],
    [{ competitorId: b }, { competitorId: a }],
  ]) {
    const rows = await ctx.db
      .query("matches")
      .withIndex("by_doc_sides_and_at", (q) => q.eq("doc.sides", sides))
      .order("desc")
      .take(most);
    for (const row of rows) {
      const m = meetingOfMatch(row.doc, a);
      if (m) played.push(m);
    }
  }
  const row = await rowOf(ctx, "meetings", pairKey(a, b));
  const turned = a > b;
  const cached: Meeting[] = (row?.games ?? []).map((g) =>
    turned
      ? {
          ...g,
          score: [...g.score].reverse(),
          winner: g.winner === undefined ? undefined : 1 - g.winner,
        }
      : g,
  );
  const own: Meeting[] = [];
  for (const [team, other, flip] of [
    [a, b, false],
    [b, a, true],
  ] as const) {
    const history = await rowOf(ctx, "histories", team);
    for (const g of history?.games ?? []) {
      if (g.opponentId !== other) continue;
      const won = g.won === undefined ? undefined : g.won !== flip;
      own.push({
        id: g.id,
        at: g.at,
        event: g.event,
        score: flip ? [...g.score].reverse() : g.score,
        winner: won === undefined ? undefined : won ? 0 : 1,
      });
    }
  }
  // The rated games' series, by the pair as PandaScore listed it, either way round.
  const results: Meeting[] = [];
  for (const [teams, flip] of [
    [[a, b], false],
    [[b, a], true],
  ] as const) {
    const rows = await ctx.db
      .query("results")
      .withIndex("by_teams_and_at", (q) => q.eq("teams", [...teams]))
      .order("desc")
      .take(most);
    for (const r of rows)
      results.push({
        id: r.key,
        at: new Date(r.at).toISOString(),
        event: r.label ?? "",
        score: flip ? [...r.score].reverse() : r.score,
        winner: r.winner === undefined ? undefined : flip ? 1 - r.winner : r.winner,
      });
  }
  return mergeMeetings(played, cached, own, results);
}
