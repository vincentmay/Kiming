/**
 * Kiming's ratings and chances, as the ratings study settled them (docs/research/RATINGS.md).
 *
 * - `strength.ts`: team (and player) strengths for CS2, League and Rocket League (§4.5–4.7, §7).
 * - `forecast.ts` and `series.ts`: the chance before a series, from two strengths (§4.2, §5).
 * - `chess.ts`: a game of chess from FIDE ratings, draws included (§8).
 * - `season.ts`: strength of schedule and results against expectation (§9).
 *
 * `rateByStrength` gives the same rows as `rating.ts`'s `rateGame`, so the store and the pages
 * can switch from the one to the other without changing shape (§10).
 */

import type { DisciplineId } from "../model.ts";
import { type Rated as StoredRating, rounded } from "../rating.ts";
import { type SeriesPlayed, type StrengthOptions, placesOf, strengthsOf } from "./strength.ts";

export * from "./chess.ts";
export * from "./forecast.ts";
export * from "./season.ts";
export * from "./series.ts";
export * from "./strength.ts";

/**
 * Every team of one game, by strength, as the store keeps ratings (`rating.ts`'s `Rated`):
 * rating and deviation on the familiar scale, a volatility of 0 (the strengths keep none), and a
 * place for the teams that are settled. Results may come in any order.
 */
export function rateByStrength(
  game: DisciplineId,
  results: Iterable<SeriesPlayed & { names?: readonly string[] }>,
  now: number,
  options?: Partial<StrengthOptions>,
): StoredRating[] {
  const names = new Map<string, string>();
  const latest = new Map<string, number>();
  const list: SeriesPlayed[] = [];
  for (const r of results) {
    list.push(r);
    r.teams.forEach((team, i) => {
      const name = r.names?.[i];
      if (name && r.at >= (latest.get(team) ?? -Infinity)) {
        names.set(team, name);
        latest.set(team, r.at);
      }
    });
  }
  const strengths = strengthsOf(list, now, options).strengths();
  const places = placesOf(strengths, now);
  return strengths.map((s) =>
    rounded({
      team: s.team,
      game,
      name: names.get(s.team) ?? "",
      rating: s.rating,
      deviation: s.deviation,
      volatility: 0,
      series: s.series,
      lastPlayed: s.lastPlayed,
      rank: places.get(s.team),
    }),
  );
}
