/**
 * Kiming's live chess rating (docs/research/RATINGS-V2.md §8.2–8.3, §8.6–8.7; the owner's
 * decisions 13b, 14b and 15a): FIDE's lists, made live and combined.
 *
 * - **Per time control** (§8.3): each player's FIDE rating of the control, as the last game in it
 *   gave it (the list the organiser entered), plus every result Kiming has read since that list
 *   changed: an Elo update round by round with K = 45, halved from 2400 (the study's `live`). For
 *   rapid and blitz the list is mixed half and half with the player's classical list before the
 *   change is added (the study's `blend + live`, chosen on 2024 and better than every FIDE list in
 *   every time control on 2025–26, §8.2). A player without a list in a control is given their
 *   classical one, live.
 * - **Fed only FIDE-rated events** (§8.6): online events (Titled Tuesday, Chess.com's and
 *   Lichess's own) once pushed a live blitz rating to 3229. The study told them by the event's
 *   name (`chess-load.ts`: "online", "chess.com", "Titled Tuesday", "Lichess Titled"), and so
 *   does this; their games change nothing here.
 * - **Overall** (§8.6, decision 14b): a view, never a list: the player's live ratings of the
 *   active controls weighted 4 : 2 : 1 (classical, rapid, blitz), each control's own live
 *   rating without the classical mix, as the study's overall table was built.
 * - **Active** (§8.7, decision 15a): a game in that control in the last 12 months, as FIDE.
 *   Before Kiming has read a year of games, a player on FIDE's current top list of the control
 *   (by way of Lichess, `convex/fide.ts`) counts as active in it too.
 *
 * Everything here is pure: the store keeps one `LiveState` per player (`convex/chessLive.ts`),
 * the research check walks the broadcast archive with `LiveBook`
 * (`scripts/research/ratings/v2/chess-build-check.ts`).
 */

import { CHESS_MODEL, type Speed } from "./chess.ts";
import { DAY } from "../days.ts";

/**
 * The chances of a game from two live ratings: the Davidson model of `chess.ts`, its six numbers
 * fitted to the live rating on the broadcasts of 2024 (§8.2; reproduced by
 * `scripts/research/ratings/v2/chess-build-check.ts`), rounded. Fitted on 2024's 178,783 games
 * where `CHESS_MODEL` had 2,112, and to these ratings: the live rating knows more, so a gap says
 * a little more, and the draw's share is the broadcasts' own. Rounded, it scores as the fit does
 * (0.9232 on 2025-01 to 2026-11).
 */
export const CHESS_LIVE_MODEL: typeof CHESS_MODEL = {
  scale: 314,
  white: 33,
  drawBase: 0.35,
  drawPerHundred: 0.13,
  drawSpeed: { standard: 0, rapid: -0.5, blitz: -1.05 },
};

export const LIVE = {
  /** Elo's K per game (§8.2, chosen on 2024 from 30, 45, 70 and 100). */
  k: 45,
  /** From this list rating on, K is halved, as FIDE halves its own from 2400. */
  halfFrom: 2400,
  /** Rapid and blitz: the share of the control's own list; the rest is the classical list. */
  own: 0.5,
  /** The overall view's weights: classical 4/7, rapid 2/7, blitz 1/7 (§8.6). */
  overall: { standard: 1, rapid: 0.5, blitz: 0.25 } as Record<Speed, number>,
  /** Active in a control: a game in it within a year (§8.7). */
  activeDays: 365,
  /** On FIDE's top list of a control: refreshed monthly, so a listing counts this long. */
  listedDays: 45,
};

/** The three controls, classical first. */
export const SPEEDS: readonly Speed[] = ["standard", "rapid", "blitz"];

/** One player's live rating in one time control. */
export interface LiveList {
  /** FIDE's rating in the control as last given: by a game's organiser, or by FIDE's list. */
  base: number;
  /** Kiming's change since that rating was given. */
  delta: number;
  /** Games counted since. */
  games: number;
  /** When the last game in the control was played, in milliseconds. */
  last?: number;
  /** When FIDE's top list of the control (by way of Lichess) last listed the player. */
  listed?: number;
}

/** One player's live ratings, a list per control they have one in. */
export type LiveState = Partial<Record<Speed, LiveList>>;

/** One game as it feeds the live rating. */
export interface LiveGame {
  white: string;
  black: string;
  /** Both players' FIDE ratings as the game gives them (the list the organiser entered). */
  whiteRating?: number;
  blackRating?: number;
  speed: Speed;
  /** White's score: 1, ½ or 0. */
  score: number;
  /** When it was played, in milliseconds. */
  at: number;
}

const expected = (gap: number) => 1 / (1 + 10 ** (-gap / 400));

/**
 * The parts of a live rating in a control: the list's rating (`entered`, where the game at
 * hand gives one, else the one kept), Kiming's change since it (none when `entered` is a list
 * Kiming has not seen yet), and the classical list for the mix.
 */
export function liveParts(
  state: LiveState,
  speed: Speed,
  entered?: number,
): { base: number; delta: number; classical?: number } | undefined {
  const list = state[speed];
  const base = entered ?? list?.base;
  if (base === undefined) return undefined;
  const delta = list && list.base === base ? list.delta : 0;
  return { base, delta, classical: state.standard?.base };
}

/**
 * The control's own list, live: the rating plus Kiming's change since (§8.2's `live`). This is
 * the live rating the screens show, as chess fans know it.
 */
export function ownLive(state: LiveState, speed: Speed, entered?: number): number | undefined {
  const parts = liveParts(state, speed, entered);
  return parts ? parts.base + parts.delta : undefined;
}

/**
 * The rating a forecast rests on in a control (§8.3): classical as its own list live; rapid and
 * blitz half their own list and half the classical list, plus the change since their own list was
 * given. Without a list in the control, the classical one, live. `entered` is the rating the
 * game at hand gives the player, where there is one. Never shown: it is no control's rating
 * (`ownLive` is).
 */
export function liveRating(state: LiveState, speed: Speed, entered?: number): number | undefined {
  const parts = liveParts(state, speed, entered);
  if (!parts) return speed === "standard" ? undefined : ownLive(state, "standard");
  if (speed === "standard" || parts.classical === undefined) return parts.base + parts.delta;
  return LIVE.own * parts.base + (1 - LIVE.own) * parts.classical + parts.delta;
}

/** Whether a player counts as active in a control at `now` (§8.7). */
export function isActive(list: LiveList | undefined, now: number): boolean {
  if (!list) return false;
  if (list.last !== undefined && now - list.last <= LIVE.activeDays * DAY) return true;
  return list.listed !== undefined && now - list.listed <= LIVE.listedDays * DAY;
}

/**
 * The overall view (§8.6): the live ratings of the controls the player is active in, weighted
 * 4 : 2 : 1. Undefined where they are active in none.
 */
export function overallRating(state: LiveState, now: number): number | undefined {
  let sum = 0;
  let weight = 0;
  for (const speed of SPEEDS) {
    const list = state[speed];
    if (!list || !isActive(list, now)) continue;
    sum += LIVE.overall[speed] * (list.base + list.delta);
    weight += LIVE.overall[speed];
  }
  return weight ? sum / weight : undefined;
}

/** Whether an event is played online, by its name, as the study told them (§8.3, §8.6). */
export function isOnlineEvent(name: string): boolean {
  return /\bonline\b|chess\.com|titled tuesday|lichess titled/i.test(name);
}

/** A chess player's id that is a FIDE number: only those are rated (a name is no identity). */
export function isFideId(id: string | null | undefined): boolean {
  return !!id && /^fide-\d{1,12}$/.test(id);
}

/** One side's list after a game in which it was given `rating`. */
function given(list: LiveList | undefined, rating: number): LiveList {
  return list && list.base === rating
    ? { ...list }
    : {
        base: rating,
        delta: 0,
        games: 0,
        ...(list?.listed !== undefined && { listed: list.listed }),
      };
}

/**
 * Both players' states after one game (§8.2): each side's list is the one the game gives them
 * (a new list starts Kiming's change afresh); where both are rated, an Elo update of their
 * control's own lists, K 45, halved from 2400. A game older than the last one already counted in
 * the control, under another list, changes nothing: it belongs to a list since replaced.
 */
export function afterGame(
  white: LiveState,
  black: LiveState,
  game: LiveGame,
): [LiveState, LiveState] {
  const { speed, whiteRating: wr, blackRating: br } = game;
  const stale = (list: LiveList | undefined, rating: number | undefined) =>
    !!list &&
    rating !== undefined &&
    rating !== list.base &&
    list.last !== undefined &&
    game.at < list.last;
  if (stale(white[speed], wr) || stale(black[speed], br)) return [white, black];
  const touch = (list: LiveList | undefined, rating: number | undefined) => {
    const next = rating !== undefined ? given(list, rating) : list ? { ...list } : undefined;
    if (next) next.last = Math.max(next.last ?? game.at, game.at);
    return next;
  };
  const w = touch(white[speed], wr);
  const b = touch(black[speed], br);
  if (w && b && wr !== undefined && br !== undefined) {
    const e = expected(w.base + w.delta - (b.base + b.delta));
    const k = (rating: number) => LIVE.k * (rating >= LIVE.halfFrom ? 0.5 : 1);
    w.delta += k(wr) * (game.score - e);
    b.delta -= k(br) * (game.score - e);
    w.games += 1;
    b.games += 1;
  }
  return [w ? { ...white, [speed]: w } : white, b ? { ...black, [speed]: b } : black];
}

/**
 * A player's state with FIDE's list of a control as the start, where Kiming has no list of its
 * own for them in it (§8.3: "each player's FIDE rating for the control as the start"); and the
 * listing noted for activity either way. A list Kiming already holds keeps its own rating: the
 * games' organisers, not the top list, are what the change is counted from.
 */
export function listedIn(state: LiveState, speed: Speed, rating: number, at: number): LiveState {
  const list = state[speed];
  return {
    ...state,
    [speed]: list ? { ...list, listed: at } : { base: rating, delta: 0, games: 0, listed: at },
  };
}

/** A table of the live ratings: one of the controls, or the overall view. */
export type LiveView = Speed | "overall";

export const LIVE_VIEWS: readonly LiveView[] = [...SPEEDS, "overall"];

/** What the store keeps beside each player's state, for its indexes: every rating there is. */
export function liveShown(state: LiveState, now: number): Partial<Record<LiveView, number>> {
  const out: Partial<Record<LiveView, number>> = {};
  for (const speed of SPEEDS) {
    const r = ownLive(state, speed);
    if (r !== undefined) out[speed] = r;
  }
  const overall = overallRating(state, now);
  if (overall !== undefined) out.overall = overall;
  return out;
}

/** One place of a live table. */
export interface LivePlace {
  /** The player's id: `fide-<number>`. */
  id: string;
  rank: number;
  /** Kiming's live rating, whole. */
  rating: number;
  /** FIDE's rating in the control it rests on, as last given (not for the overall view). */
  fide?: number;
  /** Rated games Kiming has counted since. */
  games?: number;
  /** Kiming's change since FIDE's rating, whole (not for the overall view). */
  change?: number;
}

/**
 * A live table: the players active in the control (or, overall, in any), by their live rating,
 * the strongest first, equal ratings sharing a place. `limit` places at most.
 */
export function livePlaces(
  players: Iterable<{ player: string; state: LiveState }>,
  view: LiveView,
  now: number,
  limit = 100,
): LivePlace[] {
  const rated: LivePlace[] = [];
  for (const { player, state } of players) {
    if (view === "overall") {
      const r = overallRating(state, now);
      if (r !== undefined) rated.push({ id: player, rank: 0, rating: Math.round(r) });
      continue;
    }
    const list = state[view];
    if (!isActive(list, now)) continue;
    rated.push({
      id: player,
      rank: 0,
      rating: Math.round(ownLive(state, view)!),
      fide: list!.base,
      games: list!.games,
      change: Math.round(list!.delta),
    });
  }
  return rankPlaces(rated, limit);
}

/** Places put in order, the strongest first, equal ratings sharing a place; `limit` at most. */
export function rankPlaces(places: readonly LivePlace[], limit = 100): LivePlace[] {
  const out = [...places]
    .sort((a, b) => b.rating - a.rating || a.id.localeCompare(b.id))
    .slice(0, limit)
    .map((p) => ({ ...p }));
  out.forEach((p, i) => {
    p.rank = i > 0 && out[i - 1]!.rating === p.rating ? out[i - 1]!.rank : i + 1;
  });
  return out;
}

/** Every player's live state, walked game by game: for the research check and the sample. */
export class LiveBook {
  readonly states = new Map<string, LiveState>();

  of(player: string): LiveState {
    return this.states.get(player) ?? {};
  }

  rating(player: string, speed: Speed, entered?: number): number | undefined {
    return liveRating(this.of(player), speed, entered);
  }

  add(game: LiveGame): void {
    const [w, b] = afterGame(this.of(game.white), this.of(game.black), game);
    this.states.set(game.white, w);
    this.states.set(game.black, b);
  }
}
