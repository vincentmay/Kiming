import "./player.css";

import type { ReactNode } from "react";
import type { Player } from "@bearing/domain";
import { usePerformance } from "~/data/performance";
import { Back } from "~/parts/back";
import { EventResults } from "~/parts/record/event-results";
import { Problem } from "~/ui/problem";
import { Waiting } from "~/ui/waiting";
import { useWide } from "~/ui/wide";
import { type Board, useBoard } from "~/view/board";
import { eventsOf } from "~/view/past-events";
import { rankOf } from "~/view/ranking/systems";
import { withheldOf } from "~/viewer/hidden-scores";
import { useVisit } from "~/viewer/visit";
import { Announced, Mates } from "./beside";
import { PlayerCard } from "./card";
import { CareerSeasons, TeamBefore } from "./career";
import { careerSeasons } from "./career-seasons";
import { Pool } from "./champion-pool";
import { ChessHistory } from "./chess-history";
import { ChessRatings, useChessFigures } from "./chess-ratings";
import { ArchiveOnly, Listed, useShown } from "./elsewhere";
import { countedFigures, rankFigure, seasonFigures } from "./headline";
import { OneMatch } from "./match-run";
import { type Matches, matchesOf, standingOf } from "./matches";
import { PerformanceBlock } from "./performance";
import { keptBack, usePlace } from "./place";
import { Coming, MatchByMatch } from "./rows";
import { Stretches } from "./stretches";

export function PlayerPage({ playerId }: { playerId: string }) {
  const board = useBoard(playerId, { side: playerId });
  const player = board.atlas.player(playerId);
  useVisit("player", playerId, !!player);
  if (player) return <Known player={player} board={board} />;
  // One from before the weeks the screens read at once arrives a moment after the page.
  if (board.loading) return <Waiting inner at="player" />;
  if (playerId.startsWith("fide-")) return <Listed id={playerId} />;
  // Someone the archive of chess games knows by name alone, or a great player of the past.
  if (playerId.startsWith("name-") || playerId.startsWith("wd-"))
    return <ArchiveOnly id={playerId} />;
  return (
    <>
      <Back />
      <Problem title="This player could not be found.">
        They may have been removed, or the link is wrong.
      </Problem>
    </>
  );
}

function Known({ player, board }: { player: Player; board: Board }) {
  const { atlas, now } = board;
  const place = usePlace(atlas, player);
  const matches = matchesOf(board, player, place);
  // League and Dota 2: how they played over the last 12 months, by role (PLAYER-RATINGS.md §7.2).
  const perf = usePerformance(atlas, player);
  const kept = keptBack(atlas, player.id, now);
  const chess = player.discipline === "chess";
  const ratings = useChessFigures(player, now);
  const year = String(new Date(now).getUTCFullYear());
  const season = place.league
    ? careerSeasons(place.league.events, kept).find((s) => s.year === year && s.games >= 5)
    : undefined;
  const rank = rankOf(atlas, player.discipline, player.id) ?? ratings.rank;
  const standing = place.team ? undefined : standingOf(board, player, matches);
  const figs = [
    ...ratings.figs,
    ...(rank ? [rankFigure(board, player, rank)] : []),
    ...(standing ? [standing] : []),
    ...(season
      ? seasonFigures(season)
      : (countedFigures(board, player, matches.all) ??
        // The year's count is on record for some.
        (perf ? [{ value: perf.maps, label: "Games in 12 months" }] : []))),
  ];
  const pictured = useShown(player.imageCredit ? player.image : undefined);
  const { team } = place;
  const wide = useWide();
  const coming = matches.later.length ? (
    <Coming matches={matches.later} player={player} board={board} />
  ) : null;
  return (
    <>
      <Back />
      <PlayerCard player={player} place={place} matches={matches} figs={figs} board={board} />
      {chess ? <ChessRatings id={player.id} now={now} /> : null}
      <div className={team || (wide && coming) ? "bx-cols2" : undefined}>
        <div>
          {team ? (
            <MatchByMatch matches={matches.done} player={player} team={team} board={board} />
          ) : (
            <Alone player={player} matches={matches} board={board} coming={coming} />
          )}
          {perf ? <PerformanceBlock perf={perf} /> : null}
          {place.league ? (
            <CareerSeasons career={place.league} kept={kept} />
          ) : (
            <Stretches atlas={place.career.atlas} tenures={place.tenures} />
          )}
          {/* One or two matches of the last weeks say little: the team's own, since they joined. */}
          {team && matches.done.length < 4 ? (
            <TeamBefore
              board={board}
              team={team}
              since={place.stint?.from}
              hide={withheldOf(atlas).has(team.id)}
            />
          ) : null}
        </div>
        <div>
          <Announced place={place} now={now} />
          {team && player.discipline === "lol" ? (
            <Pool handle={player.handle} team={team.name} teamId={team.id} board={board} />
          ) : null}
          <Mates
            place={place}
            matches={matches.all}
            unit={atlas.discipline(player.discipline).unit.many.toLowerCase()}
          />
          {wide ? coming : null}
        </div>
      </div>
      {chess ? <ChessHistory pid={player.id} name={player.name} /> : null}
      {player.imageCredit && pictured ? (
        <p className="bx-pp-src">Picture: {player.imageCredit.replace(/\s*<[^>]*>/g, "")}</p>
      ) : null}
    </>
  );
}

/** Someone who plays alone: the match they are in, their events and what they did in them. */
function Alone({
  player,
  matches: { own, all, done },
  board,
  coming,
}: {
  player: Player;
  matches: Matches;
  board: Board;
  coming: ReactNode;
}) {
  const wide = useWide();
  const events = eventsOf(board, player.id, player.discipline, all);
  return (
    <>
      {/* On a phone, what is coming stands before the run and the results. */}
      {wide ? null : coming}
      <OneMatch board={board} player={player} own={own} />
      <EventResults
        board={board}
        lines={events}
        done={done}
        subject={player.id}
        two={wide && !coming}
      />
      {!events.length && !done.length && !coming ? (
        <p className="bx-quiet">
          No event with {player.handle} on Kiming in the last weeks. Follow them, and their next one
          shows up here.
        </p>
      ) : null}
    </>
  );
}
