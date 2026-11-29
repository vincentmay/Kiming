/**
 * Roster-aware ratings (docs/research/RATINGS.md, §4.7).
 *
 * A team's rating belongs to the players who earned it. When a line-up changes, the team's
 * rating becomes the average over its players of where each one comes from: a player who
 * stays brings the team's own rating, one who comes from another team brings that team's
 * rating, and one Kiming has never seen brings a newcomer's. The share of the line-up that
 * changed also makes the rating less sure (its deviation grows). A team the store has never seen
 * that fields players it knows (an organisation that signed a whole roster) starts from them
 * rather than from nothing.
 *
 * Line-ups are PandaScore's per event (Kiming's `lineups` table), announced before the event,
 * so using the line-up of the day a series is played does not peek at its result.
 */

import type { LadderOptions } from "./ladder.ts";
import { DAY, type Res, loadLineups } from "./data.ts";
import { type Model, ladderModel } from "./models.ts";

const lineups = loadLineups();

/** The line-up a team fielded on a day: the shortest event span that holds the day. */
export function lineupAt(team: string, day: number): string[] | undefined {
  let best: { from: number; to: number; who: string[] } | undefined;
  for (const span of lineups.get(team) ?? [])
    if (span.from <= day && day <= span.to && (!best || span.to - span.from < best.to - best.from))
      best = span;
  return best?.who;
}

export function rosterModel(
  name: string,
  options: Partial<LadderOptions>,
  {
    bump = 150,
    carryNew = true,
    carryChange = true,
  }: { bump?: number; carryNew?: boolean; carryChange?: boolean },
): Model & { moves: () => number } {
  const inner = ladderModel(name, options);
  const ladder = inner.ladder;
  const last = new Map<string, string[]>();
  const playerTeam = new Map<string, string>();
  let moves = 0;

  const adjust = (team: string, day: number, tier: string) => {
    const who = lineupAt(team, day);
    if (!who) return;
    const before = last.get(team);
    if (before && before.join() === who.join()) return;
    last.set(team, who);
    const now = day * DAY;
    const own = ladder.rating(team, now);
    if (!own && !carryNew) return;
    if (own && (!before || !carryChange)) return;
    const newcomer = ladder.newcomer(tier);
    let sum = 0;
    let sumDev = 0;
    let known = 0;
    let stay = 0;
    for (const p of who) {
      if (before?.includes(p) && own) {
        sum += own.rating;
        sumDev += own.deviation;
        stay++;
        known++;
        continue;
      }
      const from = playerTeam.get(p);
      const donor = from && from !== team ? ladder.rating(from, now) : undefined;
      if (donor) {
        sum += donor.rating;
        sumDev += donor.deviation;
        known++;
      } else {
        sum += newcomer.rating;
        sumDev += newcomer.deviation;
      }
    }
    // A new team is seated only where most of its players are known; otherwise it starts as any
    // newcomer does.
    if (!own && known * 2 < who.length) return;
    const changed = 1 - stay / who.length;
    const rating = sum / who.length;
    const deviation = own
      ? Math.min(ladder.options.startDeviation, Math.hypot(own.deviation, bump * changed))
      : Math.min(ladder.options.startDeviation, Math.hypot(sumDev / who.length, bump * changed));
    ladder.seat(
      team,
      { rating, deviation, volatility: own?.volatility ?? ladder.options.startVolatility },
      now,
    );
    moves++;
  };

  return {
    name,
    moves: () => moves,
    predict(r: Res) {
      adjust(r.a, r.day, r.tier);
      adjust(r.b, r.day, r.tier);
      return inner.predict(r);
    },
    add(day) {
      for (const r of day) {
        adjust(r.a, r.day, r.tier);
        adjust(r.b, r.day, r.tier);
      }
      inner.add(day);
      for (const r of day)
        for (const team of [r.a, r.b])
          for (const p of lineupAt(team, r.day) ?? []) playerTeam.set(p, team);
    },
  };
}
