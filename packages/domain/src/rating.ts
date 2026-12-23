/**
 * What Kiming's team ratings are made of, as the store keeps them and the screens read them:
 * which games are rated, a rating with how sure it is, and when it is sure enough to be placed.
 * They are worked out in `predict/` from nothing but who beat whom.
 */

import type { DisciplineId } from "./model.ts";
import { DAY } from "./days.ts";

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

/** A rating with how sure it is (Glicko-2's three figures), where a newcomer is 1500. */
export interface Glicko {
  rating: number;
  /** How far off the rating may be: about two of these either way covers the true strength. */
  deviation: number;
  volatility: number;
}

/**
 * A rating is trusted, ranked and used for a chance to win only once its deviation is below
 * this. A newcomer starts at 350; a dozen or so series bring a team below it.
 */
const CONFIDENT = 110;
/** And only if the team has played within this long: a team that stopped is not ranked. */
export const RECENT = 180 * DAY;

interface TeamRating extends Glicko {
  team: string;
  /** Series counted towards the rating. */
  series: number;
  /** When the team last finished a series, in milliseconds. */
  lastPlayed: number;
}

/** Whether a rating is sure enough, and recent enough, to be ranked and used for chances. */
export function confident(
  rating: Pick<TeamRating, "deviation" | "lastPlayed">,
  now: number,
): boolean {
  return rating.deviation < CONFIDENT && now - rating.lastPlayed <= RECENT;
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

/** A group a game's rankings show: a tier, or a league (RATINGS.md §11.6). */
export interface RatingGroup {
  key: string;
  kind: "tier" | "league";
  rating: number;
  deviation: number;
  /** Teams of the group seen within half a year. */
  teams: number;
  /** Its best teams, best first: a tier's placed three; a league's usual teams. */
  best: string[];
  /** A league's (RATINGS.md §11.6): its name and picture, place among the shown leagues, usual
   * tier, maps against other leagues, and the chance it stands above the next one down. */
  name?: string;
  image?: string;
  rank?: number;
  tier?: string;
  cross?: number;
  above?: number;
}

/** One series of a team against what its rating said. */
export interface RecentSeries {
  at: number;
  opponent: string;
  /** 1 won, 0 lost, 0.5 drawn. */
  won: number;
  /** The chance it was given before the series (a draw counting half). */
  p: number;
}

/** A team's latest season against its strength (RATINGS.md §9.3). */
export interface SeasonRating {
  season: string;
  /** The Monday up to which its series are counted. */
  through: number;
  played: number;
  /** A draw counts half. */
  won: number;
  /** Wins the chances before each series added up to. */
  expected: number;
  /** How far won − expected may stray by luck alone (one standard deviation). */
  noise: number;
  /** The average strength of the opponents faced, as they stood before each series. */
  schedule: number;
  peak?: { at: number; rating: number };
}
