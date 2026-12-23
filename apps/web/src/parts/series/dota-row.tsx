import { thousands } from "~/view/words";
import { DotaBoard } from "./dota-board";
import { Row } from "./game-line";
import { kills, type Told } from "./told";
import { netWorths } from "./momentum";

/**
 * What OpenDota gives of a game that is over: the kills and the length here; who played Radiant,
 * each side's net worth, the draft and every player's line on the board.
 */
export function dotaRow({ game, sides, live, winner, score, said }: Told) {
  const worth = netWorths(game);
  return (
    <Row
      name={game.label}
      live={live}
      score={kills(score)}
      line={said(
        live ? "Being played" : winner && `Won by ${winner}`,
        game.clock ? `${Math.round(game.clock / 60)} min` : undefined,
        worth && `net worth ${worth.map(thousands).join("–")}`,
      )}
    >
      <DotaBoard game={game} sides={sides} />
    </Row>
  );
}
