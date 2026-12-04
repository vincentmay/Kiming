/**
 * Kiming's ratings and chances, as the ratings study settled them (docs/research/RATINGS.md).
 *
 * - `strength.ts`: team (and player) strengths for CS2, League and Rocket League (§4.5–4.7, §7).
 * - `forecast.ts` and `series.ts`: the chance before a series, from two strengths (§4.2, §5).
 * - `chess.ts`: a game of chess from FIDE ratings, draws included (§8).
 * - `chess-live.ts`: Kiming's live chess rating per time control, and the overall view
 *   (RATINGS-V2.md §8).
 * - `season.ts`: strength of schedule and results against expectation (§9).
 * - `shown.ts`: the chance a match's page shows, as it is also kept for scoring (§5, §8).
 * - `score.ts`: those kept chances scored once the results are in (§2.7, §3.3).
 * - `table.ts`: who the table places: active windows, roster core, successor ids (RATINGS-V2.md
 *   §11.3).
 *
 * `rateByStrength` gives the same rows as `rating.ts`'s `rateGame`, so the store and the pages
 * can switch from the one to the other without changing shape (§10).
 */

import type { DisciplineId } from "../model.ts";
import { type Rated as StoredRating, rounded } from "../rating.ts";
import type { PlayerElo } from "./elo.ts";
import type { Tier } from "./forecast.ts";
import { blendedRating } from "./shown.ts";
import { playerEloOf } from "./elo.ts";
import {
  SETTLED,
  type SeriesPlayed,
  type StrengthOptions,
  type Strengths,
  strengthsOf,
} from "./strength.ts";
import {
  type RosterMark,
  type TeamRename,
  joinSuccessors,
  rosterMarksOf,
  successorRows,
  successorsOf,
  withTable,
} from "./table.ts";

export * from "./chess.ts";
export * from "./chess-live.ts";
export * from "./elo.ts";
export * from "./forecast.ts";
export * from "./history.ts";
export * from "./regions.ts";
export * from "./score.ts";
export * from "./season.ts";
export * from "./series.ts";
export * from "./shown.ts";
export * from "./strength.ts";
export * from "./table.ts";

/** §11.7: the spread of a league's middle around its tier's, for the one game it helps. */
export const LEAGUE_SD = 1.5;

/**
 * The settings for one game: the study's, with league middles for League alone (RATINGS.md
 * §11.7). CS2's "leagues" are organisers' circuits and Rocket League's regions are lopsided, so
 * both keep the tier middles.
 *
 * Valorant and Rainbow Six Siege (2026-11-30) take CS2's settings unchanged: five against five,
 * a series of maps, a circuit of organisers' events. So does Dota 2: since 2024 it has no
 * closed regional leagues either, only organisers' events and their qualifiers, so its
 * "leagues" are no level to measure a team against. Its best-of-two group series end 1–1 often;
 * those count as a map won by each side, as League's and Rocket League's drawn series do
 * (`strength.ts`), and a forecast of an even length gives the draw its own share
 * (`seriesOutcome`). All three passed the gate with Kiming Rating v2 (`PREDICTED` in `rating.ts`).
 *
 * Every game also takes the v2 defaults of `STRENGTH_MODEL` (RATINGS-V2.md §4.4, §4.8): one
 * half-life (180 days) and one region spread (0.5) for all, since per-game tuning gained nothing
 * out of sample; League alone keeps its league part, which the study found it alone gains from.
 */
export function strengthOptionsFor(game: string): Partial<StrengthOptions> {
  return game === "lol" ? { leagueSd: LEAGUE_SD } : {};
}

/**
 * The key of the group a team's strength is measured against, as the store keeps it: its usual
 * usual league where the fit has leagues (`ps-league-<id>`, League only), else its usual tier
 * (`tier:a`).
 */
export const groupOf = (tier: Tier | undefined): string | undefined =>
  tier ? `tier:${tier}` : undefined;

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
  renames: readonly TeamRename[] = [],
): StoredRating[] {
  const names = new Map<string, string>();
  const latest = new Map<string, number>();
  const played: (SeriesPlayed & { names?: readonly string[] })[] = [];
  for (const r of results) {
    played.push(r);
    r.teams.forEach((team, i) => {
      const name = r.names?.[i];
      if (name && r.at >= (latest.get(team) ?? -Infinity)) {
        names.set(team, name);
        latest.set(team, r.at);
      }
    });
  }
  // RATINGS-V2.md §5.5: a team that carries on under a new id is rated as one with it.
  const successors = successorsOf(game, played, renames);
  const list = joinSuccessors(played, successors);
  const rows = ratedOf(
    game,
    strengthsOf(list, now, { ...strengthOptionsFor(game), ...options }),
    names,
    now,
    {
      elo: playerEloOf(list.filter((r) => r.at < now)),
      marks: rosterMarksOf(game, list, now),
    },
  );
  return [...rows, ...successorRows(rows, successors, names)];
}

/**
 * The store's rows from strengths already fitted: for a caller that also wants something else
 * of the same fit (the tier middles, a forecast), without fitting twice. `names` are the names
 * the teams last played under. Only the teams `placeable` allows are given places: a side known
 * only from start.gg is rated, so that its results count, but never placed (RATINGS.md §15).
 */
export function ratedOf(
  game: DisciplineId,
  model: Strengths,
  names: ReadonlyMap<string, string>,
  now: number,
  {
    placeable = () => true,
    elo,
    marks,
  }: {
    placeable?: (team: string) => boolean;
    /** RATINGS-V2.md §11.1: the player Elo run over the same results, blended into the rows. */
    elo?: PlayerElo;
    /** RATINGS-V2.md §5.7: the roster marks of the same results (`rosterMarksOf`). */
    marks?: ReadonlyMap<string, RosterMark>;
  } = {},
): StoredRating[] {
  // Each team's shown rating: the strengths' blended with its player Elo (§11.1).
  const strengths = model.strengths().map((s) => {
    const e = elo?.teamRating(s.team);
    return { ...s, smoother: s.rating, elo: e, rating: blendedRating(s.rating, e) };
  });
  const rows = strengths.map((s): StoredRating => ({
    team: s.team,
    game,
    name: names.get(s.team) ?? "",
    rating: s.rating,
    deviation: s.deviation,
    volatility: 0,
    series: s.series,
    lastPlayed: s.lastPlayed,
    league: model.homeLeagueOf(s.team) ?? groupOf(model.homeTier(s.team)),
    ...(s.elo !== undefined && { smoother: s.smoother, elo: s.elo }),
  }));
  // RATINGS-V2.md §11.3: placed by the table's rules, on the shown (blended) rating.
  return withTable(rows, now, { game, settled: SETTLED, marks, placeable, names }).map(rounded);
}
