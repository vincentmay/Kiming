import { Link } from "@tanstack/react-router";
import { ArrowRight, LayoutGrid, Rows3 } from "lucide-react";
import type { ReactNode } from "react";
import { MatchCalendar } from "~/parts/alerts/match-calendar";
import { MatchNotify } from "~/parts/alerts/match-notify";
import { MainWatch } from "~/parts/streams/main-watch";
import type { Watching } from "~/parts/streams/playing";
import { offersWatch } from "~/parts/streams/stream";
import type { Board } from "~/view/board";
import type { MatchView } from "~/view/match";
import { ShowTeams } from "./show-teams";

// The whole card is the way to the match (`bx-stretch`): this only says so, and is no second one.
const said = (children: ReactNode, k: "main" | "quiet") => (
  <span className="bx-btn" data-k={k} data-way="" aria-hidden>
    {children}
  </span>
);

/** What can be done from the card in front: watch, open, be told of it, see the others beside it. */
export function FrontActions({
  view,
  board,
  page,
  onWatch,
}: {
  view: MatchView;
  board: Board;
  page: boolean;
  onWatch: (watching: Watching) => void;
}) {
  const { match, live } = view;
  const onAir = live && !!match.stream && match.stream.url !== "#";
  return (
    <>
      {/* The main broadcast (or a finished match's recording), played in the app where the
          platform allows it; on the match's own page it is there whatever the state. */}
      {onAir || (page && offersWatch(match, board.now)) ? (
        <MainWatch match={match} onWatch={onWatch} kind={live ? "main" : "quiet"} />
      ) : page ? null : (
        said(
          <>
            <Rows3 size={15} aria-hidden />
            {match.status === "finished" ? "How it went" : "Open match"}
          </>,
          "main",
        )
      )}
      {!page && onAir
        ? said(
            <>
              Open match
              <ArrowRight size={15} aria-hidden />
            </>,
            "quiet",
          )
        : null}
      {/* On its own page, before it begins: the match once in the viewer's calendar. And to hear
          about it, as it begins and once it is over, whatever the viewer follows. */}
      {page && match.status !== "finished" && !match.withdrawn ? (
        <>
          <MatchNotify matchId={match.id} />
          {match.status === "scheduled" ? (
            <MatchCalendar atlas={board.atlas} match={match} sides={view.sides} />
          ) : null}
        </>
      ) : null}
      {page && live ? <AllAtOnce view={view} board={board} /> : null}
      {/* Who came through a result kept hidden: shown without the score of this match. */}
      {view.masked ? <ShowTeams id={match.id} /> : null}
    </>
  );
}

/** While other games of its event are played too: all of them at once. */
function AllAtOnce({
  view: { match, tournament, discipline },
  board,
}: {
  view: MatchView;
  board: Board;
}) {
  if (board.atlas.matchesOf(tournament.id).filter((m) => m.status === "live").length < 2)
    return null;
  const round = board.atlas.roundOf(match)?.name ?? "the round";
  return (
    <Link to="/watch" search={{ e: tournament.id, f: match.id }} className="bx-btn" data-k="quiet">
      <LayoutGrid size={15} aria-hidden />
      {/* Says what it opens: every board of the round, or every live match of the event. */}
      {discipline.id === "chess"
        ? `All boards of ${round.replace(/^Round/, "round")}`
        : "All live matches"}
    </Link>
  );
}
