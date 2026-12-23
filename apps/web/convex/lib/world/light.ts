import type { Infer } from "convex/values";
import { DAY } from "@bearing/domain/days";
import { match } from "../validators";

export type Doc = Infer<typeof match>;

/**
 * A match as a list needs it: who, when, the score of every game. What happened inside a game
 * (rounds, the players' lines, the draft, the moves) is most of a match's weight and is wanted
 * by one page at a time, so it is left out here and asked for with `detail`.
 */
const INSIDE = [
  "rounds",
  "lines",
  "events",
  "draft",
  "lead",
  "moves",
  "evals",
  "clocks",
  "objectives",
  "vods",
] as const;

export function light(doc: Doc): Doc {
  // Every broadcast of a match is for its own page; a list offers the main one, `stream`.
  const slim = { ...doc };
  delete slim.streams;
  return {
    ...slim,
    games: doc.games.map((game) => {
      const rest = { ...game };
      for (const part of INSIDE) delete rest[part];
      return rest;
    }),
  };
}

/** How long a game of chess that is over keeps its last position and its board's broadcast. */
const BOARD_KEPT = 2 * DAY;

/**
 * A game of chess that ended days ago without its last position and its board's own broadcast:
 * thousands of boards a month, most of the snapshot's weight, and wanted only by the page of the
 * game, which reads the whole match (`detail`). A list shows such a game by its result and
 * opening; the event's broadcast is still on its newer boards. The same all day, like the rest
 * of what the snapshot says.
 */
export function boardless(doc: Doc, now: number): Doc {
  if (!doc.id.startsWith("lichess-") || doc.status !== "finished") return doc;
  const today = Math.floor(now / DAY) * DAY;
  if (!(Date.parse(doc.scheduledAt) < today - BOARD_KEPT)) return doc;
  const { stream: _, ...rest } = doc;
  return { ...rest, games: doc.games.map(({ chess: __, ...game }) => game) };
}

/** Where a game of chess has its moves (`records`): by its name on Lichess, as in its match's
 * id, or in the name of the game where the match has several. */
export function recordKey(match: string, game: { ref?: string }): string {
  return game.ref ? `lichess-${game.ref.split("/").at(-1)}` : match;
}
