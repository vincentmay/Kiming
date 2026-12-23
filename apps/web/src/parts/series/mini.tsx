import { Link } from "@tanstack/react-router";
import { type Match, seriesScore, winnerOf } from "@bearing/domain";
import { useRoom } from "~/parts/front/room";
import { Disc } from "~/parts/marks/disc";
import type { Board } from "~/view/board";

/**
 * Another match of the event, small: its round over it, each side with its score. The match
 * of the page stands out and leads nowhere; the others lead to their own pages.
 */
export function Mini({
  m,
  board,
  here = false,
  caption,
}: {
  m: Match;
  board: Board;
  here?: boolean;
  caption?: string;
}) {
  const view = board.view(m);
  const room = useRoom();
  const w = m.status === "finished" && !view.veiled ? winnerOf(m) : undefined;
  const scored = view.headline.length === 2 && !view.veiled && m.status !== "scheduled";
  // A series says maps or games won, as every bracket does, not the round of the map on now.
  const figures = m.bestOf > 1 && m.sides.length === 2 ? seriesScore(m).map(String) : view.headline;
  const body = (
    <>
      {caption ? <small>{caption}</small> : null}
      <span className="bx-mp-mini-in" data-live={m.status === "live" ? "" : undefined}>
        {view.sides.slice(0, 2).map((side, i) => (
          <span key={i} data-lost={typeof w === "number" && w !== i ? "" : undefined}>
            <Disc side={side} size={18} />
            {/* A side still open is said in words: they may take a second line. */}
            <b data-open={side.id ? undefined : ""}>
              {side.id || room ? side.label : slotInShort(side.label)}
            </b>
            <em>{scored ? figures[i] : ""}</em>
          </span>
        ))}
      </span>
    </>
  );
  return here ? (
    <div className="bx-mp-mini" data-here="">
      {body}
    </div>
  ) : (
    <Link to="/match/$matchId" params={{ matchId: m.id }} className="bx-mp-mini">
      {body}
    </Link>
  );
}

/** An open slot where a phone's column is narrow: "Winner upper QF 1". */
function slotInShort(words: string): string {
  return words
    .replace(/^(Winner|Loser) of /, "$1 ")
    .replace(/quarterfinal/i, "QF")
    .replace(/semifinal/i, "SF");
}
