/**
 * Kiming's own team ratings, worked out from nothing but who beat whom.
 *
 * League of Legends and Rocket League have no official ranking, and nobody offers a chance to
 * win that is not a betting price. Both can be read off the results Kiming already keeps, so
 * the numbers here are Kiming's own.
 *
 * The method is Mark Glickman's Glicko-2 (http://www.glicko.net/glicko/glicko2.pdf): each team
 * has a rating, a deviation that says how sure the rating is, and a volatility that says how
 * much the team's strength has been moving. One series is one game in Glicko's sense, won or
 * lost as a whole, because a series is what a team sets out to win; and one rating period is a
 * calendar week, so that a team plays a handful of series in each, as the method expects.
 *
 * Nothing here reads or writes anything, so it can be tested on its own.
 */

import type { DisciplineId } from "./model.ts";

/** The games Kiming rates: those whose results it reads from PandaScore, all played by teams. */
export const RATED: readonly DisciplineId[] = [
  "cs2",
  "lol",
  "rocket-league",
  "valorant",
  "dota2",
  "r6siege",
];

/**
 * The rated games whose chances to win are shown (and kept for scoring), one switch a game. A
 * game's chances are shown only once a backtest of its own results has passed the gate of
 * docs/research/RATINGS.md §5: on the test window, the chances shown are as often right as they
 * say (calibration within that of the games already shown) and better than a coin. Valorant,
 * Dota 2 and Rainbow Six Siege (added 2026-11-30) passed it with Kiming Rating v2's forecast
 * (RATINGS-V2.md §12 phase 1, `scripts/research/ratings/v2/gate-v2.ts`): firm chances' log-loss
 * 0.628, 0.581 and 0.613 against a coin's 0.693 and M0's 0.656, 0.618 and 0.635; ECE 0.03,
 * 0.01 and 0.04.
 */
export const PREDICTED: Readonly<Record<DisciplineId, boolean>> = {
  cs2: true,
  lol: true,
  "rocket-league": true,
  valorant: true,
  dota2: true,
  r6siege: true,
  // Chess has its own chances, from FIDE ratings (RATINGS.md §8), not Kiming's.
  chess: false,
  trackmania: false,
};

/** Whether a team match of this game shows Kiming's chance to win. */
export function isPredicted(game: string): boolean {
  return RATED.some((g) => g === game) && PREDICTED[game as DisciplineId] === true;
}

/** A rating as Glicko-2 keeps it, on the familiar scale where a newcomer is 1500. */
export interface Glicko {
  rating: number;
  /** How far off the rating may be: about two of these either way covers the true strength. */
  deviation: number;
  volatility: number;
}

/** Glickman's starting values: a team nothing is known about. */
export const GLICKO_START: Glicko = { rating: 1500, deviation: 350, volatility: 0.06 };

/** How much a team's volatility may change: Glickman suggests 0.3 to 1.2; 0.5 is the middle. */
export const TAU = 0.5;

/** Between the familiar scale and Glicko-2's own, on which the sums are done. */
const SCALE = 173.7178;
/** When the search for the new volatility is close enough. */
const EPSILON = 0.000001;

const DAY = 24 * 60 * 60 * 1000;
export const WEEK = 7 * DAY;
/** 1970-01-01 was a Thursday; rating periods begin on Mondays, four days later. */
const MONDAY = 4 * DAY;

/**
 * A rating is trusted, ranked and used for a chance to win only once its deviation is below
 * this. A newcomer starts at 350; a dozen or so series bring a team below it.
 */
export const CONFIDENT = 110;
/** And only if the team has played within this long: a team that stopped is not ranked. */
export const RECENT = 180 * DAY;

/** The rating period, counted in weeks, that an instant falls in. */
export function periodOf(at: number): number {
  return Math.floor((at - MONDAY) / WEEK);
}

/** How much a result counts for less the less sure the other side's rating is. */
function g(phi: number): number {
  return 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
}

/** The score expected against an opponent, on Glicko-2's own scale. */
function expected(mu: number, muJ: number, phiJ: number): number {
  return 1 / (1 + Math.exp(-g(phiJ) * (mu - muJ)));
}

/**
 * A rating after one period of games, against the opponents' ratings as they stood at its start.
 * A score is 1 for a win, 0 for a loss and 0.5 for a draw. With no games, only the deviation
 * grows: see `idle`.
 */
export function update(
  player: Glicko,
  games: readonly { opponent: Glicko; score: number }[],
  tau = TAU,
): Glicko {
  if (!games.length) return idle(player, 1);
  const mu = (player.rating - 1500) / SCALE;
  const phi = player.deviation / SCALE;
  const sigma = player.volatility;
  let vInverse = 0;
  let sum = 0;
  for (const { opponent, score } of games) {
    const muJ = (opponent.rating - 1500) / SCALE;
    const gJ = g(opponent.deviation / SCALE);
    const e = expected(mu, muJ, opponent.deviation / SCALE);
    vInverse += gJ * gJ * e * (1 - e);
    sum += gJ * (score - e);
  }
  const v = 1 / vInverse;
  const delta = v * sum;

  // The new volatility, found by the Illinois method as the paper's step 5 sets out.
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
    deviation: Math.min(GLICKO_START.deviation, SCALE * phiNew),
    volatility,
  };
}

/**
 * A rating after some periods without a game: the rating stays, and the deviation grows by the
 * volatility once for each, as Glicko-2 has it, so that a team long away is trusted less. It
 * never grows past a newcomer's.
 */
export function idle(player: Glicko, periods: number): Glicko {
  if (periods <= 0) return player;
  const phi = player.deviation / SCALE;
  const grown = SCALE * Math.sqrt(phi * phi + periods * player.volatility * player.volatility);
  return { ...player, deviation: Math.min(GLICKO_START.deviation, grown) };
}

/**
 * The chance that A beats B, from their two ratings. Both deviations count: the less is known
 * about either side, the nearer the chance is to even. The two chances always add up to one.
 */
export function winChance(a: Glicko, b: Glicko): number {
  const phi = Math.hypot(a.deviation, b.deviation) / SCALE;
  return 1 / (1 + Math.exp((-g(phi) * (a.rating - b.rating)) / SCALE));
}

/** One finished series, as the ratings need it. */
export interface SeriesResult {
  at: number;
  teams: readonly [string, string];
  /** 0 or 1; absent for a draw. */
  winner?: number;
}

export interface TeamRating extends Glicko {
  team: string;
  /** Series counted towards the rating. */
  series: number;
  /** When the team last finished a series, in milliseconds. */
  lastPlayed: number;
}

interface Held extends TeamRating {
  /** The last period the team played in. */
  period: number;
}

/**
 * The ratings of one game, built up result by result. Results are added in the order they were
 * played. Every result of a week is rated against the ratings as they stood at the week's start,
 * so the order of the series within a week does not matter.
 */
export class Ladder {
  private held = new Map<string, Held>();
  private period: number | undefined;
  private week = new Map<string, { opponent: string; score: number }[]>();

  add(result: SeriesResult): void {
    const [a, b] = result.teams;
    if (a === b) return;
    const period = periodOf(result.at);
    if (this.period !== undefined && period < this.period)
      throw new Error("Results must be added in the order they were played.");
    if (period !== this.period) this.close();
    this.period = period;
    const score = result.winner === 0 ? 1 : result.winner === 1 ? 0 : 0.5;
    for (const [team, opponent, s] of [
      [a, b, score],
      [b, a, 1 - score],
    ] as const) {
      const games = this.week.get(team) ?? [];
      games.push({ opponent, score: s });
      this.week.set(team, games);
      const held = this.held.get(team);
      if (held) {
        held.series++;
        held.lastPlayed = Math.max(held.lastPlayed, result.at);
      } else {
        this.held.set(team, {
          ...GLICKO_START,
          team,
          series: 1,
          lastPlayed: result.at,
          period,
        });
      }
    }
  }

  /** Rate the week that is open, against the ratings as they stood when it began. */
  private close(): void {
    const period = this.period;
    if (period === undefined || !this.week.size) return;
    // Everyone in this week as they stood at its start, their deviation grown for the weeks
    // they sat out since they last played.
    const before = new Map<string, Glicko>();
    const at = (team: string) => {
      let rating = before.get(team);
      if (!rating) {
        const held = this.held.get(team)!;
        rating = held.period < period ? idle(held, period - held.period - 1) : held;
        before.set(team, rating);
      }
      return rating;
    };
    const after = new Map<string, Glicko>();
    for (const [team, games] of this.week)
      after.set(
        team,
        update(
          at(team),
          games.map((game) => ({ opponent: at(game.opponent), score: game.score })),
        ),
      );
    for (const [team, rating] of after) {
      const held = this.held.get(team)!;
      Object.assign(held, rating, { period });
    }
    this.week.clear();
  }

  /**
   * Every team's rating as of `now`: the open week is rated, and the deviation of each team has
   * grown for every whole week since it last played.
   */
  ratings(now: number): TeamRating[] {
    this.close();
    const current = periodOf(now);
    return [...this.held.values()].map(({ period, ...rest }) => ({
      ...rest,
      ...idle(rest, current - period - 1),
    }));
  }
}

/** The ratings of every team in a list of results, which must be in the order they were played. */
export function rate(results: Iterable<SeriesResult>, now: number): TeamRating[] {
  const ladder = new Ladder();
  for (const result of results) ladder.add(result);
  return ladder.ratings(now);
}

/** Whether a rating is sure enough, and recent enough, to be ranked and used for chances. */
export function confident(
  rating: Pick<TeamRating, "deviation" | "lastPlayed">,
  now: number,
): boolean {
  return rating.deviation < CONFIDENT && now - rating.lastPlayed <= RECENT;
}

/**
 * Places within a game, 1 for the best: only for teams whose rating is confident. Equal ratings
 * go to the surer one first. The others get no place.
 */
export function ranks<T extends TeamRating>(
  ratings: readonly T[],
  now: number,
): Map<string, number> {
  const ranked = ratings
    .filter((r) => confident(r, now))
    .sort(
      (x, y) => y.rating - x.rating || x.deviation - y.deviation || x.team.localeCompare(y.team),
    );
  return new Map(ranked.map((r, i) => [r.team, i + 1]));
}

/** A team's rating as the store keeps it and the screens read it. */
export interface Rated extends TeamRating {
  game: DisciplineId;
  /** The name the team last played under, for a team the store has no page for. */
  name: string;
  /** Its place in its game, where its rating is confident. */
  rank?: number;
  /**
   * The group of teams its strength is measured against (Kiming's strengths only, RATINGS.md
   * §4.6): `tier:a` for the teams that mostly play tier-A events. Later, a league's own id.
   */
  league?: string;
  /**
   * Kiming Rating v2 (RATINGS-V2.md §11.1): the two models the shown `rating` blends, on the same
   * scale. `smoother` is the strengths' own rating (whose `deviation` this row keeps), `elo` the
   * mean player Elo of the team's last line-up. The chance before a series blends the two
   * models' chances; `rating` is 0.7 · smoother + 0.3 · elo, for showing and placing. Absent on
   * rows of the old ratings and on rows written before v2.
   */
  smoother?: number;
  elo?: number;
  /**
   * Kiming Rating v2's table (RATINGS-V2.md §11.3, `predict/table.ts`). `listed`: its position
   * among the teams the table lists, placed and greyed alike, in rating order; `rank` is the
   * placed teams' number alone. `idle`: listed but greyed, without a series in its game's active
   * window (90 or 120 days). Absent on rows written before phase 2.
   */
  listed?: number;
  idle?: boolean;
  /** The core of its last line-up has since played for this team, and it has not: not placed. */
  left?: { team: string; name: string };
  /** It kept only a minority of its line-up, and is within its 10 series since. */
  rebuilt?: boolean;
  /** An id that carries on as another (a rename): that one, whose rating this row repeats. */
  into?: { team: string; name: string };
}

/**
 * Rounded the way it is kept: whole points for the rating and the deviation. Ratings are worked
 * out afresh every day, and a team whose rounded figures have not moved is not written again.
 */
export function rounded(r: Rated): Rated {
  return {
    team: r.team,
    game: r.game,
    name: r.name,
    rating: Math.round(r.rating),
    deviation: Math.round(r.deviation),
    volatility: Math.round(r.volatility * 100_000) / 100_000,
    series: r.series,
    lastPlayed: r.lastPlayed,
    ...(r.rank !== undefined && { rank: r.rank }),
    ...(r.league !== undefined && { league: r.league }),
    ...(r.smoother !== undefined && { smoother: Math.round(r.smoother) }),
    ...(r.elo !== undefined && { elo: Math.round(r.elo) }),
    ...(r.listed !== undefined && { listed: r.listed }),
    ...(r.idle && { idle: true }),
    ...(r.left && { left: { team: r.left.team, name: r.left.name } }),
    ...(r.rebuilt && { rebuilt: true }),
    ...(r.into && { into: { team: r.into.team, name: r.into.name } }),
  };
}

/** Every team of one game, rated, rounded and placed, from its results in the order played. */
export function rateGame(
  game: DisciplineId,
  results: Iterable<SeriesResult & { names?: readonly string[] }>,
  now: number,
): Rated[] {
  const ladder = new Ladder();
  const names = new Map<string, string>();
  for (const result of results) {
    ladder.add(result);
    result.teams.forEach((team, i) => {
      const name = result.names?.[i];
      if (name) names.set(team, name);
    });
  }
  return finish(game, ladder, names, now);
}

/** The ratings of a ladder that has been fed, with the names the teams last played under. */
export function finish(
  game: DisciplineId,
  ladder: Ladder,
  names: ReadonlyMap<string, string>,
  now: number,
): Rated[] {
  const all = ladder.ratings(now);
  const places = ranks(all, now);
  return all.map((r) =>
    rounded({ ...r, game, name: names.get(r.team) ?? "", rank: places.get(r.team) }),
  );
}
