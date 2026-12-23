import { chessSquare } from "@bearing/domain";
import { Crown } from "lucide-react";
import { useRef } from "react";
import type { Man } from "../men";
import { Arrow, type Shape } from "./arrow";
import { seenFrom, useHand } from "./hand";
import { NAME, pictureOf } from "./piece";
import { type Promoted, Promotion } from "./promotion";

const FILES = "abcdefgh";

/** A mark on a king's square once the game is over. */
export interface Verdict {
  square: number;
  mark: "won" | "drew";
}

/**
 * The board. Every piece is one element for as long as the game lasts and is moved, never
 * replaced, so each change of position is seen to happen: a move travels, the piece it takes
 * is gone as it lands, castling moves king and rook together, and going back twenty moves
 * sends every piece home at once.
 *
 * Where it is told where the pieces may go, they can be moved. A pointer picks a piece up
 * the moment it is pressed, carries it under itself, and sets it down where it is let go; two
 * presses do the same, which is how a finger does it without taking the page's scrolling
 * away. The right button draws: an arrow from square to square (a knight's goes round the
 * corner), a mark on one square. Shift, Alt and Ctrl draw in green, blue and red.
 */
export function Board({
  men,
  set,
  turned,
  last,
  check,
  dests,
  onMove,
  hint,
  verdicts,
  label,
}: {
  men: Man[];
  /** Which pieces are drawn: the name of a folder under /chessmen. */
  set: string;
  turned: boolean;
  last?: Shape;
  /** The square of a king that stands in check. */
  check?: number;
  dests?: Map<number, number[]>;
  onMove?: (from: number, to: number, promote?: Promoted) => void;
  /** The move the engine would make, drawn as an arrow. */
  hint?: Shape;
  verdicts?: Verdict[];
  label: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const { col, row } = seenFrom(turned);
  const hand = useHand({ root, men, turned, dests, onMove });
  const { picked, over, reach, standing, shapes, drawing, promoting } = hand;
  const order = Array.from({ length: 64 }, (_, i) => (turned ? 63 - i : i));
  const marks = new Map(
    [...shapes, ...(drawing ? [drawing] : [])]
      .filter((shape) => shape.from === shape.to)
      .map((shape) => [shape.from, shape.tint ?? "amber"] as const),
  );
  const middle = (square: number) => [col(square) + 0.5, row(square) + 0.5] as const;
  const ends = (shape: Shape) => ({ from: middle(shape.from), to: middle(shape.to) });

  return (
    <div
      className="bx-board"
      ref={root}
      role="img"
      aria-label={label}
      {...hand.handlers}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className="bx-squares">
        {order.map((i) => (
          <i
            key={i}
            data-dark={((i >> 3) + (i % 8)) % 2 === 1 ? "" : undefined}
            data-from={last?.from === i ? "" : undefined}
            data-to={last?.to === i ? "" : undefined}
            data-picked={picked === i ? "" : undefined}
            data-over={over === i && over !== picked ? "" : undefined}
            data-check={check === i ? "" : undefined}
            data-mark={marks.get(i)}
            data-reach={reach?.includes(i) ? (standing.has(i) ? "take" : "go") : undefined}
          >
            {col(i) === 0 ? <u data-rank="">{8 - (i >> 3)}</u> : null}
            {row(i) === 7 ? <u data-file="">{FILES[i % 8]}</u> : null}
          </i>
        ))}
      </div>
      {/* Turning the board sets the pieces down afresh; they do not all fly across it. */}
      <div className="bx-men" key={turned ? "turned" : "upright"}>
        {men.map((man) => {
          const white = man.piece === man.piece.toUpperCase();
          return (
            <img
              key={man.id}
              data-man={man.id}
              data-gone={man.gone ? "" : undefined}
              data-moved={last?.to === man.square && !man.gone ? "" : undefined}
              src={pictureOf(set, man.piece, white)}
              alt=""
              draggable={false}
              title={
                man.gone
                  ? undefined
                  : `${white ? "White" : "Black"} ${NAME[man.piece.toLowerCase()]} on ${chessSquare(man.square)}`
              }
              style={{
                transform: `translate(${col(man.square) * 100}%, ${row(man.square) * 100}%)`,
              }}
            />
          );
        })}
      </div>
      {verdicts?.map((verdict) => (
        <span
          key={verdict.square}
          className="bx-verdict"
          data-mark={verdict.mark}
          style={{ left: `${col(verdict.square) * 12.5}%`, top: `${row(verdict.square) * 12.5}%` }}
        >
          {verdict.mark === "won" ? <Crown size={11} strokeWidth={2.6} /> : "½"}
        </span>
      ))}
      <svg className="bx-shapes" viewBox="0 0 8 8" aria-hidden>
        {hint ? <Arrow {...ends(hint)} kind="hint" tint="blue" /> : null}
        {shapes
          .filter((shape) => shape.from !== shape.to)
          .map((shape) => (
            <Arrow
              key={`${shape.from}-${shape.to}`}
              {...ends(shape)}
              kind="drawn"
              tint={shape.tint}
            />
          ))}
        {drawing && drawing.from !== drawing.to ? (
          <Arrow {...ends(drawing)} kind="drawn" tint={drawing.tint} />
        ) : null}
      </svg>
      {promoting ? (
        <Promotion
          white={promoting.to < 8}
          place={{ col: col(promoting.to), row: row(promoting.to) }}
          set={set}
          onChoose={(piece) => {
            onMove?.(promoting.from, promoting.to, piece);
            hand.endPromotion();
          }}
        />
      ) : null}
    </div>
  );
}
