import type { Match, Player, Team } from "@bearing/domain";
import { useFold } from "~/ui/kept";
import { More } from "~/ui/more";
import type { Board } from "~/view/board";
import { FiguresHead, ownFigures, OwnRow } from "./figures";

/** Matches shown before the rest are asked for. */
const FIRST = 6;

/** What someone who plays alone has after the match on their card. */
export function Coming({
  matches,
  player,
  board,
}: {
  matches: Match[];
  player: Player;
  board: Board;
}) {
  return (
    <>
      <h2 className="bx-h2">
        {matches.some((m) => m.status === "live") ? "Also on now" : "After that"}
      </h2>
      <div className="bx-panel bx-pl-rows">
        {matches.map((m) => (
          <OwnRow key={m.id} board={board} match={m} player={player} subject={player.id} />
        ))}
      </div>
    </>
  );
}

/** What a player of a team did, match by match, latest first. */
export function MatchByMatch({
  matches,
  player,
  team,
  board,
}: {
  matches: Match[];
  player: Player;
  team: Team;
  board: Board;
}) {
  const [every, setEvery] = useFold("matches");
  if (!matches.length) return null;
  const first = matches.slice(0, FIRST);
  const told = first.some((m) =>
    m.games.some((g) => g.lines?.some((l) => l.playerId === player.id)),
  );
  return (
    <>
      <h2 className="bx-h2">
        {told ? (
          <>
            {player.handle}'s figures
            {matches.length > 1 ? <small>Match by match</small> : null}
          </>
        ) : (
          // No source says what each player did: they are the team's results.
          `${team.name}'s results`
        )}
        {matches.length > FIRST ? (
          <More open={every} count={matches.length} onClick={() => setEvery(!every)} />
        ) : null}
      </h2>
      <div
        className="bx-panel bx-pl-rows"
        // Columns are for figures: without any, the results stand at the right edge.
        data-table={
          matches.some((m) => ownFigures(m, player.id, undefined).length) ? "" : undefined
        }
        data-champs={player.discipline === "lol" ? "" : undefined}
      >
        <FiguresHead matches={first} playerId={player.id} />
        {(every ? matches : first).map((m) => (
          <OwnRow key={m.id} board={board} match={m} player={player} subject={team.id} />
        ))}
      </div>
    </>
  );
}
