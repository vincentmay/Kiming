import { embedOf, formatPoints, type GameResult, type Match, seriesScore } from "@bearing/domain";
import { broadcastOf } from "~/parts/streams/stream";
import type { MatchView } from "~/view/match";

/*
 * The pieces of the multi-view: a board of chess or a match of a team game as a tile, small
 * enough for forty of them on one screen, and the same game large, in focus.
 */

// ---- Chess ----

/** The game of a match that the tile shows: the one being played, or the latest that began. */
export function gameOf(match: Match): { game: GameResult | undefined; index: number } {
  const live = match.games.findIndex((g) => g.status === "live");
  const begun = match.games.findLastIndex((g) => g.status !== "scheduled");
  const index = live >= 0 ? live : Math.max(begun, 0);
  return { game: match.games[index], index };
}

/** Who won a game of chess as chess writes it, White first; undefined while it is played. */
export function chessResult(game: GameResult | undefined): string | undefined {
  if (!game || game.status !== "finished" || game.winner === undefined) return undefined;
  if (game.winner === "draw") return "½–½";
  return game.winner === (game.firstSide ?? 0) ? "1–0" : "0–1";
}

// ---- Team games and races ----

function host(): string {
  return typeof location === "undefined" ? "localhost" : location.hostname;
}

/**
 * The player for a match's main broadcast at a width, muted or not, or undefined where it
 * cannot play in the page (no broadcast, a platform without a player, Twitch under 400 px).
 */
export function streamOf(match: Match, width: number, muted: boolean): string | undefined {
  const item = broadcastOf(match);
  if (!item) return undefined;
  const embed = embedOf(item, host());
  if (!embed || (embed.minWidth && width < embed.minWidth)) return undefined;
  const url = new URL(embed.src);
  if (muted) {
    if (url.hostname.includes("youtube")) url.searchParams.set("mute", "1");
    else url.searchParams.set("muted", "true");
  }
  return url.toString();
}

/** Whether a match has a broadcast at all, played here or not. */
export function hasStream(match: Match): boolean {
  return !!broadcastOf(match);
}

/**
 * What a tile leads with: the series (maps or games won) wherever the match is one, so that
 * every tile's large figure means the same; a single game leads with its own score.
 */
export function leadOf(view: MatchView): string[] {
  const { match } = view;
  if (match.bestOf > 1) return seriesScore(match).map(formatPoints);
  return view.headline;
}
