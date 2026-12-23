import { useMemo } from "react";
import type { Atlas, DisciplineId, Move } from "@bearing/domain";
import { useMoves } from "~/data/rosters";
import type { Board } from "~/view/board";
import { MoveRow } from "./team-moves";

/** The games whose moves the viewer would want: those of the teams and players they follow. */
function followedGames(atlas: Atlas): {
  games: DisciplineId[];
  teams: string[];
  players: Set<string>;
} {
  const teams = new Set<string>();
  const players = new Set<string>();
  const count = new Map<DisciplineId, number>();
  const add = (game: DisciplineId) => count.set(game, (count.get(game) ?? 0) + 1);
  for (const c of atlas.world.competitors) {
    if (!atlas.followsCompetitor(c.id)) continue;
    if (c.kind === "team") teams.add(c.id);
    else players.add(c.id);
  }
  for (const id of players) {
    const stint = atlas.world.stints.find((s) => s.playerId === id && !s.to);
    if (stint) teams.add(stint.teamId);
  }
  for (const id of teams) {
    const team = atlas.team(id);
    if (team) add(team.discipline);
  }
  for (const f of atlas.world.follows)
    if (f.kind === "discipline" && atlas.discipline(f.id as DisciplineId).competitor === "team")
      add(f.id as DisciplineId);
  const games = [...count.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g);
  return { games, teams: [...teams], players };
}

/**
 * The latest moves of each game the viewer follows teams or players in: those of their own
 * teams and players first, then the rest of the game's, the latest first.
 */
export function FollowedMoves({ board }: { board: Board }) {
  const { now } = board;
  const followed = useMemo(() => followedGames(board.atlas), [board.atlas]);
  const { moves, atlas } = useMoves(board.atlas, followed.games, followed.teams);
  const mine = (m: Move) => followed.teams.includes(m.team) || followed.players.has(m.player);
  const lists = followed.games
    .map((game) => {
      const all = (moves.get(game) ?? []).filter(
        (m) => atlas.player(m.player) && atlas.team(m.team),
      );
      // A transfer is one row: the join, which shows where the player came from, says the leave.
      const list = all.filter(
        (m) =>
          m.kind === "join" ||
          !all.some(
            (j) =>
              j.kind === "join" &&
              j.player === m.player &&
              j.other === m.team &&
              j.team === m.other,
          ),
      );
      return { game, list: [...list.filter(mine), ...list.filter((m) => !mine(m))].slice(0, 5) };
    })
    .filter((g) => g.list.length);
  if (!lists.length) return null;
  return (
    <>
      <h2 className="bx-h2">Latest moves</h2>
      <div className="bx-mv-games">
        {lists.map(({ game, list }) => (
          <div key={game} className="bx-panel">
            <h3 className="bx-mv-h">{atlas.discipline(game).name}</h3>
            {list.map((m) => (
              <MoveRow key={m.id} move={m} atlas={atlas} now={now} />
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
