import type { GameResult } from "@bearing/domain";
import { Dots } from "~/parts/score/dots";
import { type Dot, roundDots, roundSlots } from "~/view/dots";
import type { SideView } from "~/view/side";
import { Row } from "./game-line";
import type { Told } from "./told";
import { Momentum } from "./momentum";

function tally(dots: Dot[]): string {
  const won = (side: number) => dots.filter((x) => x.k === "won" && x.side === side).length;
  return `${won(0)}–${won(1)}`;
}

/** Every round of a Counter-Strike map on one line: the halves, then each overtime, apart. */
function roundLine(game: GameResult, sides: SideView[]): { dots: Dot[]; parts: string[] } {
  const slots = roundSlots(game);
  const dots: Dot[] = [];
  const parts: string[] = [];
  for (let from = 0; from < slots; from += from < 24 ? 12 : 6) {
    const row = roundDots(game, sides, from, from + (from < 24 ? 12 : 6));
    if (!row.length) continue;
    if (dots.length) dots.push({ k: "gap" });
    dots.push(...row);
    if (row.some((x) => x.k === "won")) parts.push(tally(row));
  }
  return { dots, parts };
}

/** A map: the rounds of both halves, and while it is played what each side has going. */
export function cs2Row({ game, sides, live, tabbed, winner, score, said }: Told) {
  const { dots, parts } = roundLine(game, sides);
  const round = (game.rounds?.length ?? 0) + 1;
  return (
    <Row
      name={game.label}
      score={score}
      live={live}
      line={
        live
          ? said(!tabbed && `round ${round}`, "first to 13")
          : said(
              winner && `Won by ${winner}`,
              game.detail,
              parts.length > 1 && `by half ${parts.join(", ")}`,
            )
      }
    >
      {live ? (
        <Momentum game={game} sides={sides} />
      ) : dots.length ? (
        <div className="bx-mp-x bx-mp-rounds">
          <Dots dots={dots} sides={sides} size={9} gap={4} />
        </div>
      ) : null}
    </Row>
  );
}
