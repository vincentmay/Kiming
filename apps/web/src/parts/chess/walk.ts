import { useEffect, useMemo, useRef, useState } from "react";
import {
  CHESS_START,
  CHESS_START_FEN,
  type ChessPly,
  chessLine,
  chessMove,
  replayChess,
} from "@bearing/domain";
import { follow } from "./men";

/** A line of the viewer's own, leaving the game after so many of its moves. */
interface Own {
  from: number;
  plies: ChessPly[];
  at: number;
}

/**
 * Where the viewer is in a game, and the ways to move through it. It opens on the latest
 * position and stays with a game that is being played; stepping back, or picking a move, lets
 * go of that until the viewer returns. A move other than the one played starts a line of the
 * viewer's own (`own`), from which one press leads back.
 */
export function useWalk({
  moves,
  start,
  onPly,
}: {
  moves: string[];
  /** The move the board opens on, counted in half moves; without it, the last. */
  start?: number;
  /** Told, a moment after, which move the viewer is on; undefined at the end. */
  onPly?: (ply: number | undefined) => void;
}) {
  const plies = useMemo(() => replayChess(moves), [moves]);
  const tracks = useMemo(() => follow(plies), [plies]);
  const opensAt = start !== undefined && start < plies.length ? start : undefined;
  const [at, setAt] = useState(opensAt ?? plies.length);
  const [following, setFollowing] = useState(opensAt === undefined);
  const [own, setOwn] = useState<Own>();
  const [playing, setPlaying] = useState(false);

  // A new move arrives: go with it, unless the viewer is looking at something else.
  useEffect(() => {
    if (following) setAt(plies.length);
  }, [plies.length, following]);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      setAt((now) => {
        if (now >= plies.length) {
          setPlaying(false);
          setFollowing(true);
          return now;
        }
        return now + 1;
      });
    }, 950);
    return () => clearInterval(timer);
  }, [playing, plies.length]);

  // The address follows the moves once the viewer rests on one, not at every step.
  const tell = useRef(onPly);
  tell.current = onPly;
  useEffect(() => {
    if (playing) return;
    const timer = setTimeout(() => tell.current?.(following ? undefined : at), 350);
    return () => clearTimeout(timer);
  }, [at, following, playing]);

  // ---- Where the board stands ----
  const base = own ? own.from : at;
  const ownTracks = useMemo(
    () =>
      own
        ? follow(own.plies, tracks[own.from], plies[own.from - 1]?.squares ?? CHESS_START)
        : undefined,
    [own, tracks, plies],
  );
  const shown = own && own.at > 0 ? own.plies[own.at - 1] : plies[base - 1];
  const men = (own ? ownTracks?.[own.at] : tracks[at]) ?? tracks[0]!;
  const fen = shown?.fen ?? CHESS_START_FEN;
  const played = base + (own?.at ?? 0);

  // ---- Moving through it ----
  const go = (to: number) => {
    const next = Math.max(0, Math.min(plies.length, to));
    setPlaying(false);
    setOwn(undefined);
    setAt(next);
    setFollowing(next === plies.length);
  };
  const step = (by: number) => {
    if (!own) return go(at + by);
    const next = own.at + by;
    if (next <= 0) return setOwn(undefined);
    setOwn({ ...own, at: Math.min(own.plies.length, next) });
  };
  /** Add moves to the viewer's own line from the position shown. */
  const explore = (more: ChessPly[]) => {
    if (!more.length) return;
    setPlaying(false);
    setFollowing(false);
    setOwn(
      own
        ? { ...own, plies: [...own.plies.slice(0, own.at), ...more], at: own.at + more.length }
        : { from: at, plies: more, at: more.length },
    );
  };
  const make = (ply: ChessPly | undefined) => {
    if (!ply) return;
    // The move the game itself made next is a step forward, not a line of one's own.
    const next = own ? own.plies[own.at] : plies[at];
    if (next?.san === ply.san) step(1);
    else explore([ply]);
  };

  return {
    plies,
    /** The move of the game the viewer is on, or left it at. */
    base,
    own,
    /** The move that led to the position shown; none at the start. */
    shown,
    men,
    fen,
    squares: shown?.squares ?? CHESS_START,
    /** How many moves led to the position shown. */
    played,
    /** Whose move it is: White's (0) or Black's (1). */
    toMove: played % 2,
    atEnd: !own && at === plies.length,
    playing,
    go,
    step,
    explore,
    /** A piece moved by hand. */
    move: (from: number, to: number, promote?: "q" | "r" | "b" | "n") =>
      make(chessMove(fen, from, to, promote)),
    /** A move named by the archive (UCI), played on the board like one made by hand. */
    moveUci: (uci: string) => make(chessLine(fen, [uci], 1)[0]),
    /** To a move of the viewer's own line; without one, back to the game. */
    goOwn: (to?: number) => setOwn(own && to !== undefined ? { ...own, at: to } : undefined),
    /** Play the game through, or stop. */
    togglePlay: () => {
      if (playing) return setPlaying(false);
      setOwn(undefined);
      // From the end, playing starts over.
      if (at >= plies.length || own) setAt(own ? own.from : 0);
      setFollowing(false);
      setPlaying(true);
    },
  };
}

export type Walk = ReturnType<typeof useWalk>;

/** The number a move is written with: "12." for White, "12…" for Black where a line starts. */
export function numbered(ply: number, first: boolean): string {
  if (ply % 2 === 0) return `${ply / 2 + 1}.`;
  return first ? `${(ply - 1) / 2 + 1}…` : "";
}
