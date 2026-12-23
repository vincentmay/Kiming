import "./match.css";

import type { ReactNode } from "react";
import { Back } from "~/parts/back";
import { Front } from "~/parts/front/front";
import { useRoom } from "~/parts/front/room";
import { CupPlaces } from "~/parts/series/cup";
import { Field } from "~/parts/series/field";
import { Series } from "~/parts/series/series";
import { ALSO, Source } from "~/parts/source";
import { Broadcasts } from "~/parts/streams/broadcasts";
import { MatchPlayer } from "~/parts/streams/player";
import { offersWatch } from "~/parts/streams/stream";
import { Block } from "~/ui/block";
import { Problem } from "~/ui/problem";
import { Waiting } from "~/ui/waiting";
import { useBoard } from "~/view/board";
import { Chance, ChessChance } from "./chance";
import { ChessStage, ChessVeiled } from "./chess-stage";
import { Form, Lineups, Starters } from "./lineups";
import { Meetings } from "./meetings";
import { Road } from "./road";

export function MatchPage({ matchId }: { matchId: string }) {
  const board = useBoard(undefined, { match: matchId, official: true });
  const room = useRoom();
  const { atlas, now, times } = board;
  const match = atlas.match(matchId);
  const back = <Back />;
  // A match whose event has not arrived (or is gone from the store) cannot be told.
  if (!match || !atlas.tournament(match.tournamentId)) {
    // A match from before the weeks a list reaches back arrives a moment after the page.
    if (board.loading) return <Waiting inner at="match" />;
    return (
      <>
        {back}
        <Problem title="This match could not be found.">
          It may have been removed, or the link is wrong.
        </Problem>
      </>
    );
  }
  const view = board.view(match);
  const scheduled = match.status === "scheduled";
  // A match the store lost track of was begun, as far as anyone said (`lapse`).
  const started = !!match.lapsed || match.games.some((g) => g.status !== "scheduled");
  // Only who won each game is known, of none of them what happened in it.
  const bare =
    !view.solo &&
    started &&
    match.status === "finished" &&
    !board.loading &&
    match.games.every(
      (g) => !g.rounds && !g.events && !g.scores && !g.chess && !g.cup && !g.lines && !g.moves,
    );
  // Chess has its board under the top card, across the page's whole width. Hidden, a match says
  // nothing of its games, and the way to show them stands there instead.
  const chess =
    view.discipline.id === "chess" && !view.solo && (view.veiled ? !scheduled : started && !bare);
  // Round by round for a driver the viewer follows: the rounds each won stand in the table.
  const followed = view.sides.findIndex((s) => atlas.world.follows.some((f) => f.id === s.id));

  // First how the match went and who plays it; then where it stands in its event, and how the
  // two have done before. Wide, the second part is the column beside.
  const left: ReactNode[] = [];
  if (view.solo && started) left.push(<Field key="standings" view={view} />);
  else if (view.solo && view.sides.some((s) => s.id))
    left.push(<Starters key="field" view={view} />);
  if (view.solo && started) {
    // Round by round only where the rounds are on record.
    if (followed >= 0 && match.games.some((g) => g.cup?.rounds?.length))
      left.push(
        <Block key="places" cap="The driver you follow">
          <CupPlaces view={view} index={followed} />
        </Block>,
      );
  }
  if (started && !chess && (!view.solo || match.games.length > 1))
    left.push(<Series key={`games-${match.id}`} view={view} />);
  left.push(<Lineups key="lineups" view={view} board={board} />);

  const road = <Road key="road" view={view} board={board} />;
  // The broadcasts by language and, once they exist, the recordings of the games. The top card
  // plays the main one: these are the others.
  const watch = (
    <Broadcasts
      key="watch"
      match={view.match}
      led={offersWatch(match, now)}
      early={scheduled && !offersWatch(match, now)}
      wrap={(c, others) => (
        <Block
          cap={
            match.status === "finished"
              ? "Recordings"
              : others
                ? "Other broadcasts"
                : "Where to watch"
          }
        >
          {c}
        </Block>
      )}
    />
  );
  const meetings = <Meetings key="meetings" view={view} board={board} />;
  const form = view.solo ? null : <Form key="form" view={view} board={board} />;
  // Before a game of chess and while it is played; a team's match only before it begins.
  const chance =
    view.discipline.id === "chess" && !view.solo ? (
      scheduled || match.status === "live" ? (
        <ChessChance key="chance" view={view} board={board} />
      ) : null
    ) : scheduled ? (
      <Chance key="chance" view={view} board={board} />
    ) : null;
  const open = view.sides.some((s) => !s.id);
  // Before it begins what is worth knowing first is who is likely to win and why: the chances,
  // the meetings before and the form. With a side still open there is none of that: the way to
  // the match leads instead. Once it has begun, how it went leads.
  const [one, two] = view.solo
    ? [[...left], [road, watch]]
    : scheduled
      ? open
        ? [
            [road, form],
            [...left, watch],
          ]
        : [
            [chance, meetings, form],
            [watch, ...left, road],
          ]
      : chess
        ? // The board has taken the lead, and everything else stands under it (`below`).
          view.veiled
          ? [
              [chance, form],
              [meetings, watch],
            ]
          : [[], []]
        : match.status === "finished"
          ? // Once it is over its recordings are what there is to do: on a phone they come right
            // after the maps.
            room
            ? // With no more than who won each game the form fills the column under them.
              bare
              ? [
                  [...left, meetings, form],
                  [watch, road],
                ]
              : [
                  [...left, meetings],
                  [watch, road, form],
                ]
            : [
                [left[0], watch, ...left.slice(1), meetings],
                [road, form],
              ]
          : [
              [...left, meetings],
              [road, watch, form],
            ];

  return (
    <>
      {back}
      <Front view={view} board={board} size={room ? "stage" : "row"} page />
      <MatchPlayer match={match} now={now} />
      {chess ? (
        <div className="bx-mp-chess">
          {view.veiled && match.status !== "scheduled" ? (
            <ChessVeiled matchId={match.id} />
          ) : (
            <ChessStage
              view={view}
              match={match}
              board={board}
              below={
                <>
                  {road}
                  {watch}
                </>
              }
              belowLast
              beside={
                <>
                  {chance}
                  {form}
                  {meetings}
                </>
              }
            />
          )}
        </div>
      ) : null}
      {one?.length || two?.length ? (
        <div className="bx-cols2 bx-mp-cols" data-board={chess ? "" : undefined}>
          <div>{one}</div>
          <div>{two}</div>
        </div>
      ) : null}
      <Source
        provenance={view.tournament.provenance}
        now={now}
        times={times}
        pending={match.status !== "finished"}
        grid={board.grid}
        also={
          <>
            {view.discipline.id === "lol" ? (
              <>
                {match.games.some((g) => g.events) ? ", lolesports.com" : ""}
                {match.games.some((g) => g.draft) ? (
                  <>
                    ,{" "}
                    <a href="https://lol.fandom.com" target="_blank" rel="noreferrer">
                      Leaguepedia
                    </a>{" "}
                    (CC BY-SA 3.0)
                  </>
                ) : null}
              </>
            ) : null}
            {/* Sources that filled in part of this match, such as the maps of a Major. */}
            {match.also?.map((name) => (
              <span key={name}>
                ,{" "}
                {ALSO[name] ? (
                  <a href={ALSO[name]} target="_blank" rel="noreferrer">
                    {name}
                  </a>
                ) : (
                  name
                )}
              </span>
            ))}
          </>
        }
      />
    </>
  );
}
