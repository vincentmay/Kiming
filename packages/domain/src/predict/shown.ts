/**
 * The chances a match's page shows before it begins, worked out in one place, so that the
 * chance Kiming records for scoring (`apps/web/convex/forecasts.ts`) is the one a viewer saw
 * (`Chance` and `ChessChance` in `apps/web/src/bearing/match.tsx`).
 *
 * Research: docs/research/RATINGS.md, §5 (when a chance is shown) and §8 (chess).
 */

import { type Rated, confident } from "../rating.ts";
import { type Speed, CHESS_MODEL, chessOutcome } from "./chess.ts";
import { FIRM, type Forecast, RECENT, SCALE, UNKNOWN, forecastOf } from "./forecast.ts";
import { type Outcome, seriesOutcome } from "./series.ts";
import { STRENGTH_MODEL, type StrengthOptions } from "./strength.ts";

/**
 * Whether a row is one of Kiming's strengths (of maps, with a group) rather than a Glicko-2
 * rating of whole series: the strengths keep no volatility.
 */
export function isStrength(r: Pick<Rated, "volatility">): boolean {
  return r.volatility === 0;
}

/**
 * The chance before a series of `bestOf` maps between two rated sides (RATINGS.md §5): from
 * strengths, per map and carried through the length; from old ratings, of the series whole.
 * `firm` false marks it rough; `shown` false means too little is known to say.
 */
export function chanceOf(a: Rated, b: Rated, bestOf: number, now: number): Forecast {
  if (isStrength(a) && isStrength(b))
    return forecastOf(a, b, bestOf, {}, { a: now - a.lastPlayed, b: now - b.lastPlayed });
  // The old ratings were never tested for chances beyond their own gate: shown only where both
  // are confident, as they always were, and then plainly.
  const f = forecastOf(a, b, bestOf, { unit: "series" });
  const sure = confident(a, now) && confident(b, now);
  return { ...f, shown: sure, firm: sure };
}

/**
 * A team Kiming has never rated, as a match's page stands it in: where the teams of the event's
 * tier stand (`middle`), as unsure as a newcomer is (RATINGS.md §4.6).
 */
export function newcomerOf(team: string, game: Rated["game"], middle: number, now: number): Rated {
  return {
    team,
    game,
    name: "",
    rating: middle,
    deviation: Math.round(SCALE * STRENGTH_MODEL.teamSd),
    volatility: 0,
    series: 0,
    lastPlayed: now,
  };
}

/** A team match's chance as its page works it out, with the two sides it was worked out from. */
export interface TeamChance {
  forecast: Forecast;
  sides: [Rated, Rated];
  /** Which sides were stood in for by their tier's middle. */
  newcomer: [boolean, boolean];
}

/**
 * The chance a team match's page shows before it begins. `a` and `b` are the two teams'
 * ratings where they have one; `middle` is where the teams of the event's tier stand, where
 * the store knows. A team without a rating is stood in for by its tier's middle, but only when
 * the other team has one: of two teams Kiming has never rated it says nothing. Undefined where
 * no chance can be worked out; a chance whose `shown` is false is "too little known".
 */
export function teamChance(
  a: Rated | undefined,
  b: Rated | undefined,
  ids: [string, string],
  game: Rated["game"],
  middle: number | undefined,
  bestOf: number,
  now: number,
): TeamChance | undefined {
  const stand = (team: string) =>
    (a || b) && middle !== undefined ? newcomerOf(team, game, middle, now) : undefined;
  const ra = a ?? stand(ids[0]);
  const rb = b ?? stand(ids[1]);
  if (!ra || !rb) return undefined;
  return { forecast: chanceOf(ra, rb, bestOf, now), sides: [ra, rb], newcomer: [!a, !b] };
}

/**
 * The chances of a game of chess for the first side, from both players' FIDE ratings: with
 * White's edge where it is known who has White (`white`, the side's index), and either way
 * round as likely where it is not.
 */
export function chessChance(
  first: number,
  second: number,
  speed: Speed,
  white: number | undefined,
): Outcome {
  const one = chessOutcome(first, second, speed);
  const other = chessOutcome(second, first, speed);
  if (white === 0) return { win: one.win, draw: one.draw, loss: one.loss };
  if (white === 1) return { win: other.loss, draw: other.draw, loss: other.win };
  const win = (one.win + other.loss) / 2;
  const draw = (one.draw + other.draw) / 2;
  return { win, draw, loss: 1 - win - draw };
}

// ---------------------------------------------------------------------------------------------
// What a chance is scored against (RATINGS.md §3.3 and §8.2).

/** A coin tossed for every map: what knowing nothing about two teams says of a series. */
export function coinChance(bestOf: number): Outcome {
  return seriesOutcome(0.5, bestOf);
}

/**
 * §8.2's C0: FIDE's own expected score from the rating gap, with one draw rate for every game
 * (that of the fitting half of the study's games). It knows nothing of White's edge, of the
 * players' level or of the clock, which is what Kiming's chess model adds.
 */
export const FIDE_DRAW_RATE = 0.329;

export function fideChance(first: number, second: number): Outcome {
  const e = 1 / (1 + 10 ** (-(first - second) / 400));
  const draw = Math.min(FIDE_DRAW_RATE, 2 * Math.min(e, 1 - e));
  return { win: e - draw / 2, draw, loss: 1 - e - draw / 2 };
}

// ---------------------------------------------------------------------------------------------
// Which model said it

/** A short fingerprint of the settings a model ran with: equal settings, equal fingerprints. */
function fingerprintOf(value: unknown): string {
  const text = JSON.stringify(value);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/**
 * The name of the model a chance came from, with a fingerprint of its settings: a chance kept
 * for scoring says which model said it, so that a change of settings shows in the record
 * instead of being mixed in unnoticed. `options` are the game's own (`strengthOptionsFor`).
 */
export function teamModelOf(strength: boolean, options: Partial<StrengthOptions> = {}): string {
  return strength
    ? `strengths-${fingerprintOf({ ...STRENGTH_MODEL, ...options, FIRM, UNKNOWN, RECENT })}`
    : "glicko2-series";
}

export const CHESS_MODEL_NAME = `fide-davidson-${fingerprintOf(CHESS_MODEL)}`;
