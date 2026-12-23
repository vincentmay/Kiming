import { useMemo, useRef } from "react";
import { MATE, chessLine, chessTurn } from "@bearing/domain";
import { useGameJudgements, useJudgement } from "~/data/engine";
import { usePrefs } from "~/viewer/prefs";
import { markOf } from "./judge";
import type { Walk } from "./walk";

/** What White's first move is worth: the figure before anything has been judged. */
const LEVEL = 0.2;

/** The last value that was not undefined: a figure that is being worked out keeps standing. */
function useHeld<T>(value: T | undefined, first: T): T {
  const held = useRef(first);
  if (value !== undefined) held.current = value;
  return held.current;
}

/** How an engine judges the position shown, and each move of the game (`evals`: its own notes). */
export function useJudged(walk: Walk, evals: number[] | undefined) {
  const { engine: on, hint } = usePrefs();
  const { plies, shown, fen, own, base } = walk;
  const judgement = useJudgement(shown?.mate ? undefined : fen, on);
  const fens = useMemo(() => plies.map((ply) => ply.fen), [plies]);
  const glance = useGameJudgements(fens, on);
  /** The judgement after each move of the game: the game's own notes first, then the engine's. */
  const judged = useMemo(
    () => (on ? plies.map((_, i) => evals?.[i] ?? glance[i]) : []),
    [plies, evals, glance, on],
  );
  const mated = shown?.mate ? (chessTurn(fen) === 0 ? -MATE : MATE) : undefined;
  const noted = !own && base > 0 ? base - 1 : -1;
  const now = useHeld(mated ?? evals?.[noted] ?? judgement?.pawns ?? glance[noted], LEVEL);
  const expected = useMemo(
    () => (judgement && !mated ? chessLine(fen, judgement.line, 7) : []),
    [fen, judgement, mated],
  );
  const marks = useMemo(
    () =>
      judged.map((after, i) => {
        const before = i === 0 ? LEVEL : judged[i - 1];
        return after === undefined || before === undefined
          ? undefined
          : markOf(before, after, i % 2 === 0);
      }),
    [judged],
  );
  const best = expected[0];
  return {
    on,
    judgement,
    judged,
    /** The judgement of the position shown, in pawns for White. */
    now,
    mated: mated !== undefined,
    /** The best line from here, as far as it is worth showing. */
    expected,
    hint: on && hint && best ? { from: best.from, to: best.to } : undefined,
    /** What each move of the game gave away. */
    marks,
  };
}

export type Judged = ReturnType<typeof useJudged>;
