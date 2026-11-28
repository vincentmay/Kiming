import { CHESS_SEASONS } from "./chess.ts";
import { CS2_SEASONS } from "./cs2.ts";
import { EWC_SEASONS } from "./ewc.ts";
import { LOL_SEASONS } from "./lol-2026.ts";
import { LOL_2027_SEASONS } from "./lol-2027.ts";
import { RL_SEASONS } from "./rocket-league.ts";
import type { Board, Season, StepRule } from "./types.ts";

export * from "./types.ts";
export * from "./engine.ts";
export * from "./read.ts";
export * from "./clubs.ts";
export * from "./chess-clubs.ts";
export { CIRCUIT_STANDINGS, WOMENS_CIRCUIT_STANDINGS } from "./chess.ts";
export { INVITATION_FILES } from "./cs2.ts";
export { LEAGUEPEDIA_EVENTS, LOL_REGIONS, lolRegionOf } from "./lol-2026.ts";

/**
 * Every season Kiming describes, by game.
 *
 * - League of Legends: each league's 2026 season and the international events between them
 *   (`lol-2026.ts`); of 2027, what had been announced by late November 2026: the hosts of the
 *   international events and the LEC's three splits (`lol-2027.ts`).
 * - Counter-Strike 2: the road to each Major (`cs2.ts`).
 * - Rocket League: the RLCS 2027 Club Championship (`rocket-league.ts`).
 * - Chess: the ways into the 2028 Candidates and the 2027 World Cup (`chess.ts`).
 * - The Esports World Cup, an event of many games with a championship of clubs across them, and
 *   the Esports Nations Cup, postponed to 2027 (`ewc.ts`).
 * - Trackmania: nothing of its own. The Trackmania World Tour takes a break in 2026 ("the Trackmania World
 *   Tour will take a break, letting us focus on EWC and ENC",
 *   https://blog.trackmania.com/2026/01/26/trackmania-esports-2026/), and no 2027 tour had been
 *   announced by late November 2026, so there is no season whose places lead anywhere.
 */
export const SEASONS: readonly Season[] = [
  ...LOL_SEASONS,
  ...LOL_2027_SEASONS,
  ...CS2_SEASONS,
  ...RL_SEASONS,
  ...CHESS_SEASONS,
  ...EWC_SEASONS,
];

/** A season by its id, among these. */
export function seasonById(id: string, seasons: readonly Season[] = SEASONS): Season | undefined {
  return seasons.find((s) => s.id === id);
}

/** A step by `season/step`. */
export function stepByRef(
  ref: string,
  seasons: readonly Season[] = SEASONS,
): { season: Season; step: StepRule } | undefined {
  const at = ref.lastIndexOf("/");
  const season = seasonById(ref.slice(0, at), seasons);
  const step = season?.steps.find((s) => s.key === ref.slice(at + 1));
  return season && step ? { season, step } : undefined;
}

/** A board by `season/board`, with the season it belongs to. */
export function boardByRef(
  ref: string,
  seasons: readonly Season[] = SEASONS,
): { season: Season; board: Board } | undefined {
  const at = ref.lastIndexOf("/");
  const season = seasonById(ref.slice(0, at), seasons);
  const board = season?.own?.find((b) => b.key === ref.slice(at + 1));
  return season && board ? { season, board } : undefined;
}

/** The seasons whose boards a season's places lead into, the season itself included. */
export function boardsOf(
  season: Season,
  seasons: readonly Season[] = SEASONS,
): { season: Season; board: Board }[] {
  return (season.boards ?? []).flatMap((ref) => boardByRef(ref, seasons) ?? []);
}
