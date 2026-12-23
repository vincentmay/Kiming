import { Row } from "./game-line";
import type { Told } from "./told";

/** A game of chess: how it went. The board itself stands under the top card. */
export function chessRow({ game, live, winner, said }: Told) {
  const done = game.status === "finished";
  const parts = game.detail?.split(" · ") ?? [];
  const result =
    game.winner === "draw" ? "½–½" : game.winner === 0 ? "1–0" : game.winner === 1 ? "0–1" : "";
  return (
    <Row
      name={game.label}
      live={live}
      score={live ? `Move ${game.chess?.move ?? 1}` : done ? result : undefined}
      line={said(
        done && (game.winner === "draw" ? "Draw" : winner && `Won by ${winner}`),
        ...parts,
      )}
    />
  );
}
