/**
 * Glicko-2 with weighted games: the research ladder's update (RATINGS.md §4.2–4.4).
 *
 * Research: docs/research/RATINGS.md, sections 2.2 (Glicko-2) and 4.3 (weighting by tier).
 *
 * The update is Glickman's (http://www.glicko.net/glicko/glicko2.pdf, steps 3 to 8), with one
 * change: each game may count for a weight `w`, which scales its share of the information
 * (`v`) and of the improvement (`delta`). With every weight 1 it is the paper's update exactly.
 * A weight below one is how a lower tier's game counts
 * for less, the way a K-factor scales an Elo update.
 */

import type { Glicko } from "../../../packages/domain/src/rating.ts";
import { SCALE } from "../../../packages/domain/src/predict/forecast.ts";

const EPSILON = 0.000001;

/** One game for the update. */
export interface Game {
  opponent: Glicko;
  /** 1 for a win, 0 for a loss, 0.5 for a draw. */
  score: number;
  /** How much the game counts; 1 unless said. */
  weight?: number;
}

function g(phi: number): number {
  return 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
}

/** The chance that A beats B: the less is known about either side, the nearer it is to even. */
export function winChance(a: Glicko, b: Glicko): number {
  const phi = Math.hypot(a.deviation, b.deviation) / SCALE;
  return 1 / (1 + Math.exp((-g(phi) * (a.rating - b.rating)) / SCALE));
}

/**
 * A rating after one period of games, against the opponents' ratings as they stood at its start.
 * `ceiling` caps the deviation: a team never becomes less known than a newcomer.
 */
export function updateWeighted(
  player: Glicko,
  games: readonly Game[],
  tau: number,
  ceiling: number,
): Glicko {
  const mu = (player.rating - 1500) / SCALE;
  const phi = player.deviation / SCALE;
  const sigma = player.volatility;
  let vInverse = 0;
  let sum = 0;
  for (const { opponent, score, weight = 1 } of games) {
    if (weight <= 0) continue;
    const muJ = (opponent.rating - 1500) / SCALE;
    const gJ = g(opponent.deviation / SCALE);
    const e = 1 / (1 + Math.exp(-gJ * (mu - muJ)));
    vInverse += weight * gJ * gJ * e * (1 - e);
    sum += weight * gJ * (score - e);
  }
  if (vInverse <= 0) return player;
  const v = 1 / vInverse;
  const delta = v * sum;

  // The new volatility, by the Illinois method of the paper's step 5.
  const a = Math.log(sigma * sigma);
  const f = (x: number) => {
    const ex = Math.exp(x);
    const d = phi * phi + v + ex;
    return (ex * (delta * delta - phi * phi - v - ex)) / (2 * d * d) - (x - a) / (tau * tau);
  };
  let A = a;
  let B: number;
  if (delta * delta > phi * phi + v) {
    B = Math.log(delta * delta - phi * phi - v);
  } else {
    let k = 1;
    while (f(a - k * tau) < 0) k++;
    B = a - k * tau;
  }
  let fA = f(A);
  let fB = f(B);
  while (Math.abs(B - A) > EPSILON) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else {
      fA /= 2;
    }
    B = C;
    fB = fC;
  }
  const volatility = Math.exp(A / 2);
  const phiStar = Math.sqrt(phi * phi + volatility * volatility);
  const phiNew = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const muNew = mu + phiNew * phiNew * sum;
  return {
    rating: 1500 + SCALE * muNew,
    deviation: Math.min(ceiling, SCALE * phiNew),
    volatility,
  };
}

/** A rating after `periods` without a game: the deviation grows by the volatility each time. */
export function idleFor(player: Glicko, periods: number, ceiling: number): Glicko {
  if (periods <= 0) return player;
  const phi = player.deviation / SCALE;
  const grown = SCALE * Math.sqrt(phi * phi + periods * player.volatility * player.volatility);
  return { ...player, deviation: Math.min(ceiling, grown) };
}
