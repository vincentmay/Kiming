import type { ReactNode } from "react";
import { useMemo } from "react";
import { type ChessPly, chessDests } from "@bearing/domain";
import { fact, Meta } from "~/ui/facts";
import { useInAddress } from "~/ui/in-address";
import { usePrefs } from "~/viewer/prefs";
import { Board, type Verdict } from "./board/board";
import { EnginePanel, EvalBar } from "./engine-panel";
import { Explorer } from "./explorer";
import { openingName } from "./judge";
import { useJudged } from "./judged";
import { BoardKeys, useBoardKeys } from "./keys";
import { type ArchiveSelf, useKnown } from "./known";
import { MoveList, OwnLine } from "./move-list";
import { type Seat, SeatOf } from "./seat";
import { useWalk } from "./walk";

/** Who won a game that is over: White (0), Black (1), or nobody. */
type Result = 0 | 1 | "draw";

/** The game as text, in the notation chess programs read. */
function pgnOf(plies: ChessPly[], result: Result | undefined): string {
  const words = plies.map((ply, i) => (i % 2 ? ply.san : `${i / 2 + 1}. ${ply.san}`));
  const end =
    result === undefined ? "*" : result === "draw" ? "1/2-1/2" : result === 0 ? "1-0" : "0-1";
  return `${words.join(" ")} ${end}`;
}

/** The kings marked with how the game ended. */
function verdictsOf(squares: string, result: Result): Verdict[] {
  const [white, black] = [squares.indexOf("K"), squares.indexOf("k")];
  return result === "draw"
    ? [
        { square: white, mark: "drew" },
        { square: black, mark: "drew" },
      ]
    : [{ square: result === 0 ? white : black, mark: "won" }];
}

/**
 * A game of chess to follow and to look into.
 *
 * It opens on the latest position and stays with a game that is being played (`walk.ts`).
 * Beside the board stands how an engine judges the position (`judged.ts`); under it the same
 * judgement through the whole game, which can be pointed at; around it the two players, what
 * each has taken, and their clocks, which run while the game does; and what the archive knows
 * of the position (`known.ts`).
 *
 * The pieces can be moved. A move other than the one played starts a line of the viewer's
 * own, which the engine judges like any position, and from which one press leads back.
 */
export function ChessGame({
  moves,
  evals,
  clocks,
  live,
  movedAt,
  result,
  white,
  black,
  opening,
  name,
  state,
  archive,
  below,
  belowLast,
  beside,
  start,
  onPly,
}: {
  /**
   * Something of the page's that belongs with the board (the chances of the game, the players'
   * earlier games): under the board, beside what the archive knows. On a phone it follows the
   * moves, or with `belowLast` comes last.
   */
  below?: ReactNode;
  belowLast?: boolean;
  /** More of the page's, under what the archive knows, in its column. */
  beside?: ReactNode;
  /** The move the board opens on, counted in half moves; without it, the last. */
  start?: number;
  /** Told, a moment after, which move the viewer is on; undefined at the end. */
  onPly?: (ply: number | undefined) => void;
  /** The game is one of the archive's: its novelty is judged as things stood on its day. */
  archive?: ArchiveSelf;
  /** The line over the board: which game it is, and where it stands. */
  name?: string;
  state?: string;
  moves: string[];
  evals?: number[];
  clocks?: number[];
  live: boolean;
  /** When the latest move was made, where that is known: the clocks run from then. */
  movedAt?: number;
  result?: Result;
  white: Seat;
  black: Seat;
  opening?: string;
}) {
  const prefs = usePrefs();
  const walk = useWalk({ moves, start, onPly });
  const known = useKnown(moves, walk, archive);
  const engine = useJudged(walk, evals);
  const [turn, setTurn] = useInAddress("turn");
  const turned = turn === 1;
  const turnBoard = () => setTurn(turned ? undefined : 1);
  const touched = useBoardKeys(walk, turnBoard);

  const { plies, shown, fen, squares, played, toMove, atEnd } = walk;
  const sans = useMemo(() => plies.map((p) => p.san), [plies]);
  const dests = useMemo(() => chessDests(fen), [fen]);
  const over = !live && atEnd;
  const running = live && atEnd && result === undefined;
  const seat = (colour: 0 | 1) => (
    <SeatOf
      who={colour ? black : white}
      colour={colour}
      walk={walk}
      clocks={clocks}
      runsFrom={running && movedAt ? movedAt : undefined}
      over={over}
    />
  );

  return (
    <div
      className="bx-chess"
      data-board={prefs.board}
      data-judging={engine.on ? "" : undefined}
      onPointerDown={touched}
    >
      {name ? (
        <div className="bx-cap bx-chess-name">
          <Meta facts={[fact.lead(name)]} />
          {state ? <Meta facts={[state]} /> : null}
        </div>
      ) : null}
      <div className="bx-chess-main">
        {seat(turned ? 0 : 1)}
        <div className="bx-chess-table">
          {engine.on ? <EvalBar engine={engine} turned={turned} /> : null}
          <Board
            men={walk.men}
            set={prefs.pieces}
            turned={turned}
            last={shown ? { from: shown.from, to: shown.to } : undefined}
            check={shown?.check ? squares.indexOf(toMove === 0 ? "K" : "k") : undefined}
            dests={dests}
            onMove={walk.move}
            hint={engine.hint}
            verdicts={over && result !== undefined ? verdictsOf(squares, result) : undefined}
            label={
              shown
                ? `Position after ${Math.ceil(played / 2)}${played % 2 ? "." : "…"} ${shown.san}`
                : "The starting position"
            }
          />
        </div>
        {seat(turned ? 1 : 0)}
      </div>

      <BoardKeys
        walk={walk}
        live={live}
        turned={turned}
        onTurn={turnBoard}
        pgn={() => pgnOf(plies, result)}
      />

      <div className="bx-chess-side">
        {engine.on ? <EnginePanel engine={engine} walk={walk} /> : null}
        <OwnLine walk={walk} live={live} />
        <MoveList
          walk={walk}
          marks={engine.marks}
          opening={opening ? openingName(opening) : undefined}
          novelty={known.novelty?.novelty}
          noveltySaid={
            archive
              ? "New at the time: no game before it had reached this position"
              : "Novelty: no game of the archive had reached this position"
          }
        />
      </div>

      <div className="bx-chess-archive">
        <Explorer
          fen={fen}
          at={known.at}
          self={known.self}
          game={known.game}
          novelty={known.novelty}
          keys={known.keys}
          sans={sans}
          plies={plies.length}
          depth={known.depth}
          own={archive?.key}
          onPlay={walk.moveUci}
          onGo={walk.go}
        />
        {beside}
      </div>
      {below ? (
        <div className="bx-chess-below" data-last={belowLast ? "" : undefined}>
          {below}
        </div>
      ) : null}
    </div>
  );
}
