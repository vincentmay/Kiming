/**
 * The chances a match's page shows before it begins, worked out in one place, so that the
 * chance Kiming records for scoring (`apps/web/convex/forecasts.ts`) is the one a viewer saw
 * (`Chance` and `ChessChance` in `apps/web/src/screens/match/match.tsx`).
 *
 * Research: docs/research/RATINGS.md, §5 (when a chance is shown) and §8 (chess).
 */

import { type Rated, confident } from "../rating.ts";
import { type Speed, CHESS_MODEL, chessOutcome } from "./chess.ts";
import { CHESS_LIVE_MODEL, LIVE } from "./chess-live.ts";
import { PLAYER_ELO, eloMap } from "./elo.ts";
import { DRIFT, FIRM, type Forecast, RECENT, SCALE, UNKNOWN, forecastOf } from "./forecast.ts";
import { type Outcome, seriesOutcome } from "./series.ts";
import { STRENGTH_MODEL, type StrengthOptions } from "./strength.ts";

/**
 * RATINGS-V2.md §4.10–4.11: the strengths' weight in Kiming's forecast; the player Elo has the
 * rest. Chosen on 2022–2024 alone, one weight for every game (per-game weights gained nothing).
 */
export const BLEND = 0.7;

const logit = (p: number) => {
  const q = Math.min(1 - 1e-9, Math.max(1e-9, p));
  return Math.log(q / (1 - q));
};
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

/**
 * Two models' chances blended as RATINGS-V2.md §4.10.4 settles it: a weighted mean of their
 * log-odds, `w` the first's weight. A series of an even length keeps a draw: the draw's share
 * is the weighted mean of the two, and the win's share of the rest is blended on the log-odds;
 * for a series that cannot be drawn that is the plain blend of the two chances.
 */
export function blendOutcome(a: Outcome, b: Outcome, w = BLEND): Outcome {
  const draw = w * a.draw + (1 - w) * b.draw;
  const share = (o: Outcome) => (o.win + o.loss > 0 ? o.win / (o.win + o.loss) : 0.5);
  const win = (1 - draw) * sigmoid(w * logit(share(a)) + (1 - w) * logit(share(b)));
  return { win, draw, loss: 1 - draw - win };
}

/**
 * The rating a table shows and places by (RATINGS-V2.md §11.1): the two models' points blended
 * with the forecast's weight. Both are on one scale (173.7 points to a logit of a map), so a
 * gap between two shown ratings is the blend of the two models' gaps.
 */
export function blendedRating(smoother: number, elo: number | undefined, w = BLEND): number {
  return elo === undefined ? smoother : w * smoother + (1 - w) * elo;
}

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
  if (isStrength(a) && isStrength(b)) {
    // The strengths' own chance, from their own ratings (the shown rating is a blend), each
    // side's drift since its maps added to its deviation (RATINGS-V2.md §4.12).
    const own = (r: Rated) => ({ rating: r.smoother ?? r.rating, deviation: r.deviation });
    const f = forecastOf(
      own(a),
      own(b),
      bestOf,
      { spread: Math.hypot(a.deviation, b.deviation, DRIFT * Math.SQRT2) },
      { a: now - a.lastPlayed, b: now - b.lastPlayed },
    );
    if (a.elo === undefined || b.elo === undefined) return f;
    // RATINGS-V2.md §11.1: blended with the player Elo's chance of the same series.
    const length = Math.max(1, Math.round(bestOf));
    const map = eloMap(a.elo - b.elo);
    const blended = blendOutcome(f, seriesOutcome(map, length));
    return { ...f, ...blended, map: sigmoid(BLEND * logit(f.map) + (1 - BLEND) * logit(map)) };
  }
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
 * The chances of a game of chess for the first side, from both players' ratings: with White's
 * edge where it is known who has White (`white`, the side's index), and either way round as
 * likely where it is not. A match's page and the kept chance give it the two Kiming live
 * ratings and `CHESS_LIVE_MODEL` (RATINGS-V2.md §8.2: they forecast better than FIDE's lists in
 * every time control); `CHESS_MODEL` is for FIDE's ratings as they stand.
 */
export function chessChance(
  first: number,
  second: number,
  speed: Speed,
  white: number | undefined,
  model = CHESS_MODEL,
): Outcome {
  const one = chessOutcome(first, second, speed, model);
  const other = chessOutcome(second, first, speed, model);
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
 * How a chance's spread is worked out (RATINGS-V2.md §4.12): both sides' parts as one block, and
 * each side's drift. Since 2026-12-15; a chance's model, not the history's.
 */
const SPREAD = { block: true, DRIFT };

/**
 * The name of the model a chance came from, with a fingerprint of its settings: a chance kept
 * for scoring says which model said it, so that a change of settings shows in the record
 * instead of being mixed in unnoticed. `options` are the game's own (`strengthOptionsFor`).
 */
export function teamModelOf(strength: boolean, options: Partial<StrengthOptions> = {}): string {
  return strength
    ? `strengths-elo-${fingerprintOf({ ...STRENGTH_MODEL, ...options, FIRM, UNKNOWN, RECENT, BLEND, PLAYER_ELO, SPREAD })}`
    : "glicko2-series";
}

/**
 * The version of a game's kept history (`ratingLines`, RATINGS-V2.md §9.3): a new one walks
 * half a year afresh. The ratings' own settings only: a change of how unsure a chance is
 * (`SPREAD`) leaves the ratings as they were, and is not worth that walk (§4.12).
 */
export function historyModelOf(options: Partial<StrengthOptions> = {}): string {
  return `strengths-elo-${fingerprintOf({ ...STRENGTH_MODEL, ...options, FIRM, UNKNOWN, RECENT, BLEND, PLAYER_ELO })}`;
}

export const CHESS_MODEL_NAME = `fide-davidson-${fingerprintOf(CHESS_MODEL)}`;

/**
 * The chess chances kept since the live rating (RATINGS-V2.md §8.3): the live rating's settings
 * and its own Davidson numbers in the fingerprint, so that its record is never mixed with the
 * chances from FIDE's ratings kept before.
 */
export const CHESS_LIVE_MODEL_NAME = `kiming-live-davidson-${fingerprintOf({ LIVE, CHESS_LIVE_MODEL })}`;
