import { Link } from "@tanstack/react-router";
import type { TableResult } from "@bearing/domain";
import { Ping } from "~/ui/ping";
import type { Board } from "~/view/board";
import { plainName } from "~/view/side";
import type { Slot } from "./read";

/** A game's result as chess writes it. */
const FIGURE: Partial<Record<TableResult["result"], string>> = { W: "1", D: "½", L: "0" };

/** One result in a row's strip: a dot that says won, drawn or lost, and leads to the match. */
export function Cell({
  slot: { result, unseen } = {},
  who,
  board,
  points,
}: {
  slot: Slot | undefined;
  who: string;
  board: Board;
  /** Counted in points: a result is its figure, not a dot. */
  points: boolean;
}) {
  if (unseen)
    return (
      <span className="bx-st-cell" title="No game on record">
        <i data-k="none" />
      </span>
    );
  // A round still to be played, or one this row sat out.
  if (!result)
    return (
      <span className="bx-st-cell">
        <i data-k="next" />
      </span>
    );
  const other = plainName(board.atlas, result.opponent);
  const words =
    result.result === "W"
      ? `${who} beat ${other}`
      : result.result === "L"
        ? `${who} lost to ${other}`
        : result.result === "D"
          ? `${who} drew with ${other}`
          : result.result === "live"
            ? `${who} against ${other}, being played`
            : result.result === "hidden"
              ? `${who} against ${other}, score hidden`
              : `${who} against ${other}, to come`;
  return (
    <Link
      to="/match/$matchId"
      params={{ matchId: result.matchId }}
      className="bx-st-cell"
      title={words}
      aria-label={words}
      onClick={(e) => e.stopPropagation()}
    >
      {result.result === "live" ? (
        <Ping />
      ) : points && FIGURE[result.result] ? (
        // Black and white dots beside a chess player would read as the colours they had.
        <b data-k={result.result}>{FIGURE[result.result]}</b>
      ) : (
        <i data-k={result.result} />
      )}
    </Link>
  );
}
