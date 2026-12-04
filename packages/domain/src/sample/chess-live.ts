import type { Speed } from "../predict/chess.ts";
import {
  LIVE_VIEWS,
  LiveBook,
  type LivePlace,
  type LiveState,
  type LiveView,
  listedIn,
  livePlaces,
  liveShown,
} from "../predict/chess-live.ts";
import { buildChess, chessPlayers } from "./chess.ts";
import { SAMPLE_NOW, rng } from "./kit.ts";

/**
 * Kiming's live chess ratings for the sample's players, so that the screens that show them have
 * something to show: the real live rating (`predict/chess-live.ts`) walked over the Fall Classic's
 * games and two invented events of rapid and blitz, from invented FIDE lists. As plausible as
 * the sample's own results, and as invented.
 */

/** Invented rapid and blitz lists beside each player's classical one. */
const LISTS: Record<string, [rapid: number, blitz: number]> = {
  "chess-carlsen": [2827, 2876],
  "chess-gukesh": [2731, 2698],
  "chess-caruana": [2752, 2771],
  "chess-nakamura": [2761, 2852],
  "chess-firouzja": [2768, 2801],
  "chess-pragg": [2742, 2729],
  "chess-abdusattorov": [2754, 2763],
  "chess-weiyi": [2739, 2718],
};

const DAY = 24 * 60 * 60 * 1000;

/** One invented all-play-all of a control: each pair once, results from their lists. */
function event(book: LiveBook, players: string[], speed: Speed, start: string, seed: number) {
  const r = rng(seed);
  const list = (id: string) => {
    const p = chessPlayers.find((x) => x.id === id)!;
    return speed === "standard" ? p.rating!.value : LISTS[id]![speed === "rapid" ? 0 : 1];
  };
  let round = 0;
  for (let i = 0; i < players.length; i++)
    for (let j = i + 1; j < players.length; j++) {
      const [w, b] = round % 2 ? [players[j]!, players[i]!] : [players[i]!, players[j]!];
      const e = 1 / (1 + 10 ** (-(list(w) - list(b) + 30) / 400));
      const roll = r();
      const draw = speed === "blitz" ? 0.32 : 0.45;
      const score = roll < draw ? 0.5 : r() < e ? 1 : 0;
      book.add({
        white: w,
        black: b,
        whiteRating: list(w),
        blackRating: list(b),
        speed,
        score,
        at: Date.parse(`${start}T15:00:00Z`) + Math.floor(round / 4) * 60 * 60_000,
      });
      round++;
    }
}

export interface SampleChessLive {
  rows: { player: string; lists: LiveState; shown: Partial<Record<LiveView, number>> }[];
  top: Record<LiveView, LivePlace[]>;
}

/** The sample's live ratings: every player's state, and the four live tables. */
export function sampleChessLive(): SampleChessLive {
  const now = Date.parse(SAMPLE_NOW);
  const book = new LiveBook();
  const ids = chessPlayers.map((p) => p.id);
  // Caruana's last blitz was over a year ago: inactive in blitz, his rating kept.
  event(book, ids.slice(0, 5), "blitz", "2025-09-12", 7);
  event(book, ids, "rapid", "2026-07-06", 11);
  event(
    book,
    ids.filter((id) => id !== "chess-caruana"),
    "blitz",
    "2026-07-09",
    13,
  );
  // The Fall Classic's games so far, as the sample plays them.
  const { matches } = buildChess();
  for (const m of matches) {
    const game = m.games[0];
    if (m.status !== "finished" || !game || game.winner === undefined) continue;
    const [w, b] = m.sides.map((s) => s.competitorId!);
    const rating = (id: string) => chessPlayers.find((p) => p.id === id)!.rating!.value;
    book.add({
      white: w!,
      black: b!,
      whiteRating: rating(w!),
      blackRating: rating(b!),
      speed: "standard",
      score: game.winner === "draw" ? 0.5 : game.winner === 0 ? 1 : 0,
      at: Date.parse(m.scheduledAt) + 5 * 60 * 60_000,
    });
  }
  // FIDE's top lists name them all, as they would.
  for (const id of ids) {
    let state = book.of(id);
    state = listedIn(
      state,
      "standard",
      chessPlayers.find((p) => p.id === id)!.rating!.value,
      now - 12 * DAY,
    );
    book.states.set(id, state);
  }
  const players = ids.map((player) => ({ player, state: book.of(player) }));
  const top = Object.fromEntries(
    LIVE_VIEWS.map((view) => [view, livePlaces(players, view, now)]),
  ) as Record<LiveView, LivePlace[]>;
  return {
    rows: players.map(({ player, state }) => ({
      player,
      lists: state,
      shown: liveShown(state, now),
    })),
    top,
  };
}
