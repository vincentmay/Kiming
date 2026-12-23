import { Link } from "@tanstack/react-router";
import { ChevronRight, Play } from "lucide-react";
import type { ReactNode } from "react";
import type { Match } from "@bearing/domain";
import { ShowTeams } from "~/parts/front/show-teams";
import { StateTag } from "~/parts/front/state-tag";
import { Disc } from "~/parts/marks/disc";
import { Later, revealed } from "~/parts/score/score";
import { broadcastOf, platformOf } from "~/parts/streams/stream";
import { fact, Meta } from "~/ui/facts";
import { light } from "~/ui/sky/sky";
import type { Board } from "~/view/board";
import { scoreLine } from "~/view/live";

/**
 * What the team or player is playing now, or next: one strip of glass in the top card, with the
 * opponent, where in the event, the score or the start. The strip itself is the way to the match;
 * the one button on it plays the broadcast.
 */
export function NowStrip({
  match,
  board,
  subject,
  game: says = false,
}: {
  match: Match;
  board: Board;
  /** Whose page this is: the other side is the opponent. */
  subject: string;
  /** Says which game it is, on the page of an organisation with teams in several. */
  game?: boolean;
}) {
  const view = board.view(match);
  const { times, now } = board;
  const live = match.status === "live";
  const found = match.sides.findIndex((s) => s.competitorId === subject);
  // Whether they came through to it is a result the viewer hides: they may be in it.
  const maybe = found < 0 && match.sides.some((s) => s.maybe?.includes(subject));
  const me = Math.max(0, found);
  const two = !view.solo && view.sides.length === 2;
  const opponent = two && !maybe ? view.sides[1 - me] : undefined;
  const turn = (pair: string[]) => (me ? [pair[1], pair[0]] : pair).join("–");
  const started = match.status !== "scheduled" || view.resumes;
  const series =
    two && started
      ? match.bestOf > 1
        ? turn(scoreLine(match).split("–"))
        : view.headline.length === 2
          ? turn(view.headline)
          : undefined
      : undefined;
  const game = live && match.bestOf > 1 ? view.game : undefined;
  const gameScore =
    game?.scores && game.scores.length === 2 ? turn(game.scores.map(String)) : undefined;
  const big: ReactNode = started ? (
    view.veiled ? (
      <Later id={match.id} />
    ) : (
      (series ?? view.headline.join(" "))
    )
  ) : (
    times.clock(match.scheduledAt)
  );
  const small = started
    ? game
      ? [game.label, gameScore].filter(Boolean).join(" ")
      : ""
    : times.day(match.scheduledAt, now);
  const stream = broadcastOf(match);
  const where = [
    says ? fact.tag(view.discipline.short) : "",
    fact.lead(view.event),
    two ? view.where : "",
    fact.bo(match.bestOf, view.discipline.id),
  ];
  return (
    <div className="bx-enow">
      {maybe ? (
        <span className="bx-tag" data-k="later">
          {live ? "May be playing" : "May play"}
        </span>
      ) : (
        <StateTag view={view} now={now} />
      )}
      {opponent ? (
        <span className="bx-pp-opp" {...light(opponent.color, 300, 0.6)}>
          <Disc side={opponent} size={30} />
        </span>
      ) : null}
      <Link to="/match/$matchId" params={{ matchId: match.id }} className="bx-enow-t bx-pp-nowt">
        <b>
          {opponent
            ? `Against ${opponent.name}`
            : maybe && two
              ? view.sides.map((s) => s.name).join(" vs ")
              : view.where}
        </b>
        <Meta facts={where} />
      </Link>
      {big ? (
        <div className="bx-enow-sc" {...revealed(match.id)}>
          {big}
          {small ? <small>{small}</small> : null}
        </div>
      ) : null}
      {maybe ? (
        <div className="bx-enow-acts">
          <ShowTeams id={match.id} />
        </div>
      ) : live && stream ? (
        <div className="bx-enow-acts">
          <a href={stream.url} target="_blank" rel="noreferrer" className="bx-btn" data-k="main">
            <Play size={15} data-fill="" aria-hidden />
            Watch on {platformOf(stream)}
          </a>
        </div>
      ) : null}
      <ChevronRight size={20} className="bx-enow-go" aria-hidden />
    </div>
  );
}
