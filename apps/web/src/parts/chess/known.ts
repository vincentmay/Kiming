import { useMemo } from "react";
import type { BlockHeader, HistorySource } from "@bearing/domain/chess-history";
import { dayOrdinal, gameKeys, positionKeyOfFen, trustedDay } from "@bearing/domain/positions";
import { type Key, depthOf, useIndexes, useNovelty, useSelfRef } from "~/data/positions";
import { refKey } from "./position-games";
import type { Walk } from "./walk";

/** A game of the archive on the board: where its own numbers are, and its day. */
export interface ArchiveSelf {
  source: HistorySource;
  id: string;
  day: string;
  /** "1-0", "0-1", "1/2-1/2", or "*". */
  result: string;
  /** In the position index: a set position is not. */
  indexed: boolean;
  /** Its players and year (`refKey`), by which other records of the same game are known. */
  key?: string;
  /** How long it is, in half-moves. */
  plies?: number;
}

const NO_KEYS: Key[] = [];

/** What the archive can say of a game: its positions, its novelty, and the position shown. */
export function useKnown(moves: string[], walk: Walk, archive: ArchiveSelf | undefined) {
  const { indexes } = useIndexes();
  const depth = depthOf(indexes);
  const known = useMemo(() => gameKeys(moves, depth || 60), [moves, depth]);
  const selfRef = useSelfRef(archive?.source, archive?.id);
  const start = archive ? dayOrdinal(trustedDay(archive.source, archive.day), false) : 0;
  const game = useMemo(
    () =>
      archive?.indexed && typeof selfRef === "number"
        ? {
            source: archive.source,
            ref: selfRef,
            result: archive.result,
            start,
            // The other source's record of this game, however it dates it, is not a game before it.
            copy: (h: BlockHeader) =>
              refKey(h) === archive.key &&
              h[9] === archive.result &&
              Math.abs(h[16] - (archive.plies ?? 0)) < 2,
          }
        : undefined,
    // The page makes its `archive` afresh each time: what it says is what counts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [archive?.source, archive?.id, archive?.indexed, archive?.result, start, selfRef],
  );
  // A game of the archive is judged as of its day: one without a day, or a set position, is not.
  const datable = !archive || (archive.indexed && start > 0);
  // ...and only once its own place is known: else it would meet itself.
  const { novelty } = useNovelty(datable ? known.keys : NO_KEYS, game, !!archive?.indexed && !game);

  const { own, fen, played, base } = walk;
  const ownKey = useMemo(() => (own ? positionKeyOfFen(fen) : undefined), [own, fen]);
  const at = played > depth ? undefined : own ? ownKey : known.keys[base];
  // The index keeps a game's move from a position the first time it stood there.
  const firstAt = at ? known.keys.findIndex((k) => k[0] === at[0] && k[1] === at[1]) : -1;
  const next = own || firstAt < 0 ? undefined : known.next[firstAt];
  const self = useMemo(() => (game && !own ? { ...game, next } : undefined), [game, own, next]);

  return {
    depth,
    keys: known.keys,
    /** The game itself, wherever the board stands. */
    game,
    novelty,
    /** The position's key, where it is one the index can know (no deeper than its depth). */
    at,
    /** The game looked at, where the position is on its line. */
    self,
  };
}
