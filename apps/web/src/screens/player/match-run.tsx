import { Link } from "@tanstack/react-router";
import type { Match, Player } from "@bearing/domain";
import { Meta } from "~/ui/facts";
import { Ping } from "~/ui/ping";
import type { Board } from "~/view/board";
import { scoreLine } from "~/view/live";
import { plainName } from "~/view/side";

/**
 * One long match between two players, game by game: the result of each from the player's side,
 * the one being played, and those still to come up to the length of the match.
 */
function MatchRun({
  board,
  player,
  match,
  name,
}: {
  board: Board;
  player: Player;
  match: Match;
  name?: string;
}) {
  const me = match.sides.findIndex((s) => s.competitorId === player.id);
  const other = plainName(board.atlas, match.sides[1 - Math.max(0, me)]?.competitorId);
  const played = match.games.filter((g) => g.status === "finished");
  // The score as the top card tells it, from the player's side.
  const score = scoreLine(match).split("–");
  const planned = match.status === "finished" ? 0 : Math.max(0, match.bestOf - match.games.length);
  return (
    <>
      <h2 className="bx-h2">
        {name ?? "The match"}
        <small>
          <Meta
            facts={[
              `Game by game against ${other}`,
              played.length ? (me === 1 ? score.reverse() : score).join("–") : null,
            ]}
          />
        </small>
      </h2>
      <div className="bx-panel bx-pp-gs">
        {match.games.map((g, i) => {
          const live = g.status === "live";
          const done = g.status === "finished" && g.winner !== undefined;
          const k = live
            ? "n"
            : !done
              ? ""
              : g.winner === "draw"
                ? "d"
                : g.winner === me
                  ? "w"
                  : "l";
          const mark = live ? (
            <Ping />
          ) : k === "w" ? (
            "1"
          ) : k === "d" ? (
            "½"
          ) : k === "l" ? (
            "0"
          ) : (
            <i />
          );
          return (
            <Link
              key={g.ref ?? i}
              to="/match/$matchId"
              params={{ matchId: match.id }}
              className="bx-pp-g"
              data-k={k}
              aria-label={`Game ${i + 1}${live ? ", being played" : ""}`}
            >
              <small>G{i + 1}</small>
              <b>{mark}</b>
            </Link>
          );
        })}
        {Array.from({ length: planned }, (_, j) => (
          <span
            key={`p${j}`}
            className="bx-pp-g"
            data-k=""
            aria-label={`Game ${match.games.length + j + 1}, to come`}
          >
            <small>G{match.games.length + j + 1}</small>
            <b>
              <i />
            </b>
          </span>
        ))}
      </div>
    </>
  );
}

/** An event that is one long match (a world championship) is told game by game. */
export function OneMatch({ board, player, own }: { board: Board; player: Player; own: Match[] }) {
  const current = own.find((m) => m.status === "live") ?? own.find((m) => m.status === "scheduled");
  const event = (current ?? own.at(-1))?.tournamentId;
  const games = own.filter((m) => m.tournamentId === event && m.sides.length === 2);
  const only = games.length === 1 ? games[0]! : undefined;
  return only && only.bestOf > 2 && !only.veiled ? (
    <MatchRun
      board={board}
      player={player}
      match={only}
      name={board.atlas.tournament(only.tournamentId)?.name}
    />
  ) : null;
}
