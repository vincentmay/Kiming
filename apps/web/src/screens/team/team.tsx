import "./team.css";

import type { Match, Team } from "@bearing/domain";
import { type Past, useHistory } from "~/data/meetings";
import { Back } from "~/parts/back";
import { EventResults } from "~/parts/record/event-results";
import { TeamMoves } from "~/parts/roster/team-moves";
import { WhoPlayedWhen } from "~/parts/roster/who-played-when";
import { MatchRow } from "~/parts/rows/match-row";
import { SeasonStrip } from "~/parts/seasons/strip";
import { Problem } from "~/ui/problem";
import { Waiting } from "~/ui/waiting";
import { useWide } from "~/ui/wide";
import { type Board, useBoard } from "~/view/board";
import { didWin, nearest } from "~/view/live";
import { eventsOf } from "~/view/past-events";
import { sideOf } from "~/view/side";
import { withheldOf } from "~/viewer/hidden-scores";
import { useVisit } from "~/viewer/visit";
import { TeamCard } from "./card";
import { Maps } from "./maps";
import { figuresOf, type Rated, RatingCard, useOfficialRank, useRated } from "./rating";
import { Roster, useRoster } from "./roster";
import { YearByYear } from "./years";

export function TeamPage({ teamId }: { teamId: string }) {
  const board = useBoard(teamId, { side: teamId });
  const team = board.atlas.team(teamId);
  // Asked for at once, also where the team itself is still on its way.
  const rated = useRated(teamId);
  useVisit("team", teamId, !!team);
  if (team) return <Known team={team} rated={rated} board={board} />;
  // One from before the weeks the screens read at once arrives a moment after the page.
  if (board.loading) return <Waiting inner at="team" />;
  return (
    <>
      <Back />
      <Problem title="This team could not be found.">
        It may have been removed, or the link is wrong.
      </Problem>
    </>
  );
}

/** The year's record: the matches at hand, and the series before them that were looked up. */
function recordIn(year: string, teamId: string, done: Match[], older: Past[]) {
  const matches = done.filter((m) => m.scheduledAt.startsWith(year));
  const before = older.filter((p) => p.at.startsWith(year));
  const count = (won: boolean) =>
    matches.filter((m) => didWin(m, teamId) === won).length +
    before.filter((p) => p.won === won).length;
  return { won: count(true), lost: count(false) };
}

function Known({ team, rated, board }: { team: Team; rated: Rated; board: Board }) {
  const { atlas, now } = board;
  const wide = useWide();
  const past = useHistory(team.id);
  const roster = useRoster(atlas, team);
  const official = useOfficialRank(atlas, team);
  const side = sideOf(atlas, team.id);

  const all = atlas.matchesFor(team.id);
  const live = all.filter((m) => m.status === "live");
  const next = all.filter((m) => m.status === "scheduled").slice(0, 3);
  const done = all.filter((m) => m.status === "finished").reverse();
  const front = live[0] ?? nearest(atlas, team.id, next[0]);
  // The latest first, whatever order the source answered in.
  const older = past.filter((p) => !atlas.match(p.id)).sort((a, b) => b.at.localeCompare(a.at));
  // While the viewer hides this team's scores, nothing that adds results up is shown: the
  // history read from the store is not veiled, and a tally would tell what the scores hide.
  const hiding = withheldOf(atlas).has(team.id);
  const record = hiding
    ? undefined
    : recordIn(String(new Date(now).getFullYear()), team.id, done, older);

  const rating = <RatingCard team={team} rated={rated} hiding={hiding} board={board} />;
  const maps = team.discipline === "cs2" ? <Maps all={all} team={team} side={side} /> : null;
  const years = <YearByYear team={team} side={side} board={board} hide={hiding} />;
  const timeline = roster.tenures.length ? (
    <WhoPlayedWhen
      tenures={roster.tenures}
      atlas={roster.atlas}
      color={side.color}
      ink={side.ink}
      now={now}
      unknown={roster.unknown}
    />
  ) : null;
  // On a wide screen the years and the timeline stand under the results where the other column is
  // long (a League squad with its staff and moves), and else the timeline under both, over their
  // whole width.
  const beside = wide && !!roster.squad;

  return (
    <>
      <Back />
      <TeamCard
        team={team}
        figs={figuresOf(board, team, rated, official, record)}
        live={!!live.length}
        front={front}
        board={board}
      />
      <SeasonStrip teamId={team.id} board={board} />

      <div className="bx-cols2">
        <div>
          {/* The match on the top card is not listed again under it. */}
          <NowAndNext
            matches={[...live, ...next].filter((m) => m.id !== front?.id)}
            team={team}
            board={board}
          />
          <EventResults
            board={board}
            lines={eventsOf(board, team.id, team.discipline, all, hiding ? [] : older)}
            done={done}
            older={older}
            subject={team.id}
            hide={hiding}
          />
          {wide ? maps : null}
          {beside ? years : null}
          {beside ? timeline : null}
        </div>
        <div>
          {wide ? rating : null}
          <Roster team={team} roster={roster} board={board} />
          {/* On a phone the roster comes first, then the rating and the history. */}
          {wide ? null : rating}
          {beside ? null : years}
          {wide ? null : maps}
          {wide ? null : timeline}
          {/* A squad (League) tells its moves with the roster. */}
          {roster.moves.length && !roster.squad ? (
            <TeamMoves
              moves={roster.moves}
              atlas={roster.atlas}
              team={team.id}
              now={now}
              unknown={roster.unknownMoves}
            />
          ) : null}
        </div>
      </div>
      {wide && !beside ? timeline : null}
    </>
  );
}

function NowAndNext({ matches, team, board }: { matches: Match[]; team: Team; board: Board }) {
  if (!matches.length) return null;
  return (
    <>
      <h2 className="bx-h2">
        {matches.some((m) => m.status === "live") ? "On now and next" : "Next"}
      </h2>
      <div className="bx-rows">
        {matches.map((m) => (
          <MatchRow key={m.id} match={m} board={board} day star={false} subject={team.id} />
        ))}
      </div>
    </>
  );
}
