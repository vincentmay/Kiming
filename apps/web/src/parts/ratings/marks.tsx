import { ArrowRight, ChevronRight, Moon, Repeat2, UserRoundX } from "lucide-react";
import { useState } from "react";
import {
  chessActive,
  chessCutoff,
  chessLastOf,
  type ChessList,
  LISTED_DAYS,
} from "@bearing/domain/predict";
import type { Rated } from "@bearing/domain/rating";
import { usePlayerHistory } from "~/data/history";
import { isStrength } from "~/data/ratings";
import { Go } from "~/parts/go";
import type { Board } from "~/view/board";
import { DAY, noonOf } from "@bearing/domain/days";

/** Where the team went, as a chip that leads there: its core's new team, or its new id. */
function MovedTag({ kind, to }: { kind: "left" | "into"; to: { team: string; name: string } }) {
  return (
    <Go to={{ kind: "team", id: to.team }} className="bx-rt" data-k={kind}>
      {kind === "left" ? <UserRoundX size={12} aria-hidden /> : null}
      <span>{kind === "left" ? "Roster left" : "Now"}</span>
      {kind === "left" ? <ArrowRight size={12} aria-label="to" /> : null}
      <b>{to.name || "another team"}</b>
      <ChevronRight size={12} aria-hidden />
    </Go>
  );
}

/**
 * What Kiming's table says of a team beyond its number (RATINGS-V2.md §11.3), as a chip: its state
 * in colour and a word or two. `rebuilt`: it kept only a minority of its line-up, within its 10
 * series since. `idle`: listed greyed, with the day it last played. `left`: its roster core plays
 * for another team, which the chip leads to; `into`: its id carries on as another (a rename).
 */
export function TableMark({ rating, board }: { rating: Rated; board: Board }) {
  if (rating.into) return <MovedTag kind="into" to={rating.into} />;
  if (rating.left) return <MovedTag kind="left" to={rating.left} />;
  // A match since the table was worked out counts as well.
  const last = Math.max(
    rating.lastPlayed,
    ...board.atlas
      .matchesFor(rating.team)
      .filter((m) => m.status === "finished")
      .map((m) => Date.parse(m.scheduledAt)),
  );
  if (rating.idle)
    return (
      <span className="bx-rt" data-k="idle">
        <Moon size={12} aria-hidden />
        Last played {board.times.date(last)}
      </span>
    );
  // A rating still too unsure to place says so, with how far off it may be.
  if (rating.rank === undefined && isStrength(rating))
    return (
      <span className="bx-rt" data-k="idle">
        {board.now - last > LISTED_DAYS * DAY
          ? `Last played ${board.times.date(last)}`
          : `Not ranked yet: the rating may be off by ${rating.deviation}`}
      </span>
    );
  if (rating.rebuilt) return <RosterTag kind="rebuilt" />;
  return null;
}

/** A rebuilt roster's chip, in a table's row as on a team's page. */
function RosterTag({ kind }: { kind: "rebuilt" }) {
  return (
    <span className="bx-rt" data-k={kind}>
      <Repeat2 size={12} aria-hidden />
      Rebuilt roster
    </span>
  );
}

/** FIDE's lists, in the words a page uses for their time controls. */
const CHESS_LISTS: readonly { list: ChessList; word: string }[] = [
  { list: "standard", word: "classical" },
  { list: "rapid", word: "rapid" },
  { list: "blitz", word: "blitz" },
];

const MONTH = new Intl.DateTimeFormat(undefined, {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * RATINGS-V2.md §8.7: the time controls a chess player has not played in for a year, by their
 * games on record, each with the month of their last game in it. They are off that FIDE list;
 * the rating stays. A time control with no game on record at all says nothing.
 */
export function ChessIdle({ pid }: { pid: string }) {
  const history = usePlayerHistory(pid);
  const [now] = useState(Date.now);
  if (history.state !== "ready" || !history.games) return null;
  const last = chessLastOf(history.games);
  const cutoff = chessCutoff(now, history.through);
  const idle = CHESS_LISTS.filter(({ list }) => last[list] && !chessActive(last[list], cutoff));
  if (!idle.length) return null;
  return (
    <div className="bx-rts">
      {idle.map(({ list, word }) => (
        <span key={list} className="bx-rt" data-k="idle">
          <Moon size={12} aria-hidden />
          Inactive in {word} since {MONTH.format(noonOf(last[list]!))}
        </span>
      ))}
    </div>
  );
}
