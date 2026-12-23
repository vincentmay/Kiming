import type { Player, Team } from "@bearing/domain";
import { useTeamHistory } from "~/data/rosters";
import { Go } from "~/parts/go";
import { Disc } from "~/parts/marks/disc";
import type { Board } from "~/view/board";
import { lineupOf, onBench, peopleOf } from "~/view/lineup";
import { type Org, signedTo } from "~/view/orgs";
import { memberOf } from "~/view/side";

/** A player as a chip: face and handle, the way to their page. */
function PlayerChip({ board, player, team }: { board: Board; player: Player; team?: string }) {
  return (
    <Go to={{ kind: "player", id: player.id }} className="bx-og-pl">
      <Disc side={memberOf(board.atlas, player.id, team)} size={30} />
      <span>{player.handle}</span>
    </Go>
  );
}

/** One team's line-up as its own page has it, under its game's name. */
function LineUp({ board, team }: { board: Board; team: Team }) {
  const lol = team.discipline === "lol";
  const { squad, atlas } = useTeamHistory(board.atlas, lol ? team.id : undefined);
  const { playing } = lineupOf(
    peopleOf(atlas, team.id, squad).filter((p) => !onBench(squad, p.player.id)),
    board.atlas.matchesFor(team.id),
  );
  return (
    <Players
      board={{ ...board, atlas }}
      game={atlas.discipline(team.discipline).name}
      team={team.id}
      players={playing.map((p) => p.player)}
    />
  );
}

function Players({
  board,
  game,
  team,
  players,
}: {
  board: Board;
  game: string;
  team?: string;
  players: Player[];
}) {
  if (!players.length) return null;
  return (
    <div className="bx-og-lu">
      <small>{game}</small>
      <div>
        {players.map((p) => (
          <PlayerChip key={p.id} board={board} player={p} team={team} />
        ))}
      </div>
    </div>
  );
}

/** Each team's line-up, game by game, and the chess players the organisation has signed. */
export function LineUps({ board, teams, org }: { board: Board; teams: Team[]; org: Org }) {
  const { atlas } = board;
  const known = teams.filter((team) => atlas.roster(team.id).length);
  const chess = signedTo(atlas, org);
  if (!known.length && !chess.length) return null;
  return (
    <>
      <h2 className="bx-h2">Players</h2>
      <div className="bx-panel bx-og-lus">
        {known.map((team) => (
          <LineUp key={team.id} board={board} team={team} />
        ))}
        <Players board={board} game={atlas.discipline("chess").name} players={chess} />
      </div>
    </>
  );
}
