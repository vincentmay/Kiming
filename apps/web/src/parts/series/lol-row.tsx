import { Clockline } from "~/parts/score/clockline";
import { gameClock } from "~/view/time";
import { Row } from "./game-line";
import { kills, type Told } from "./told";
import { lolSpan, Scoreboard } from "./lol-board";
import { GoldLead, Taken } from "./momentum";

/** A game of League: what was taken when, the gold between the two, and every player's line. */
export function lolRow({ game, sides, live, tabbed, winner, score, said }: Told) {
  const span = lolSpan(game);
  const marks = Array.from({ length: Math.floor(span / 600) + 1 }, (_, i) => ({
    at: i * 600,
    text: String(i * 10),
  }));
  const minutes = Math.round((game.clock ?? 0) / 60);
  return (
    <Row
      name={game.label}
      live={live}
      score={kills(score)}
      line={
        live
          ? // The top card has the kills and the clock of the game being played.
            tabbed
            ? undefined
            : said(gameClock(game.clock ?? 0))
          : said(
              winner && `Won by ${winner}`,
              tabbed && score && `kills ${score}`,
              `${minutes} min`,
            )
      }
    >
      {game.events ? (
        <div className="bx-mp-x bx-mp-clock">
          <small>
            <Taken events={game.events} />
            <span>
              {sides[0]?.name} above the line, {sides[1]?.name} below
            </span>
          </small>
          <Clockline
            events={game.events}
            sides={sides}
            span={span}
            at={game.clock ?? 0}
            live={live}
            two
            labels={marks}
          />
        </div>
      ) : null}
      {game.lead && game.lead.length > 2 ? (
        <GoldLead lead={game.lead} sides={sides} span={span} />
      ) : null}
      <Scoreboard game={game} sides={sides} />
    </Row>
  );
}
