import type { DisciplineId, GameResult } from "@bearing/domain";
import type { ReactNode } from "react";
import type { MatchView } from "~/view/match";
import { capital } from "~/view/words";
import { chessRow } from "./chess-row";
import { cs2Row } from "./cs2-row";
import { dotaRow } from "./dota-row";
import { Row, Tabbed } from "./game-line";
import { lolRow } from "./lol-row";
import { toCome } from "./momentum";
import { rocketRow } from "./rocket-row";
import type { Told } from "./told";

/** How each game says one of its maps or games; any other says who won it. */
const ROWS: Partial<Record<DisciplineId, (told: Told) => ReactNode>> = {
  cs2: cs2Row,
  lol: lolRow,
  dota2: dotaRow,
  "rocket-league": rocketRow,
  chess: chessRow,
};

/**
 * One map or game of a series, in the full form for its game. Under the tabs of a series
 * (`tabbed`) its name and score stand on its tab and are not said again.
 */
export function GameRow({
  tabbed = false,
  ...of
}: {
  game: GameResult;
  index: number;
  view: MatchView;
  tabbed?: boolean;
}) {
  return <Tabbed value={tabbed}>{told(of, tabbed)}</Tabbed>;
}

function told(
  { game, index, view }: { game: GameResult; index: number; view: MatchView },
  tabbed: boolean,
) {
  const { sides, discipline } = view;
  const live = game.status === "live";
  // "Map 2" leads the line under a map's name; a game called "Game 2" needs no second telling.
  const unit = capital(`${discipline.unit.one} ${index + 1}`);
  const lead = game.label === unit ? [] : [unit];
  const winner = typeof game.winner === "number" ? sides[game.winner]?.name : undefined;
  const said = (...parts: (string | false | undefined)[]) =>
    [...lead, ...parts].filter(Boolean).join(" · ");
  const score = game.scores?.join("–");

  if (game.status === "scheduled") {
    return <Row name={game.label} line={said(toCome(view, index))} dim />;
  }

  // Only the result of the game is known, not what happened in it.
  if (!game.rounds && !game.events && !game.scores && !game.chess && !game.cup && !game.lines) {
    const length = game.clock ? ` · ${Math.round(game.clock / 60)} min` : "";
    return (
      <Row
        name={game.label}
        live={live}
        line={said(
          live ? "Being played" : winner ? `Won by ${winner}${length}` : "Played",
          game.detail,
        )}
      />
    );
  }

  const row = ROWS[discipline.id];
  if (row) return row({ game, view, sides, live, tabbed, winner, score, said });
  return (
    <Row
      name={game.label}
      live={live}
      score={score}
      line={said(live ? "Being played" : winner && `Won by ${winner}`, game.detail)}
    />
  );
}
