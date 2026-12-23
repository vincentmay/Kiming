import type { GameResult } from "@bearing/domain";
import { Clockline } from "~/parts/score/clockline";
import { rocketClock } from "~/view/match";
import type { SideView } from "~/view/side";
import { Row } from "./game-line";
import type { Told } from "./told";
import { RocketBoard, rocketSpan } from "./rocket-board";

/** The goals where they fell on the clock, which runs down from five minutes. */
function Goals({
  game,
  sides,
  overtime,
}: {
  game: GameResult;
  sides: SideView[];
  overtime: boolean;
}) {
  const live = game.status === "live";
  return (
    <div className="bx-mp-x bx-mp-clock">
      <small>Goals</small>
      <Clockline
        events={game.events ?? []}
        sides={sides}
        span={rocketSpan(game)}
        at={live ? (game.clock ?? 0) : rocketSpan(game)}
        live={live}
        down
        labels={[
          { at: 0, text: "5:00" },
          { at: 150, text: "2:30" },
          { at: 300, text: "0:00", end: !overtime },
        ]}
      />
    </div>
  );
}

/** A game of Rocket League: its goals, and once it is over every player's line. */
export function rocketRow({ game, view, sides, live, tabbed, winner, score, said }: Told) {
  if (live) {
    const overtime = (game.clock ?? 0) > 300;
    return (
      <Row
        name={game.label}
        score={score}
        live
        // The top card has the clock of the game being played.
        line={
          tabbed
            ? undefined
            : said(overtime ? `overtime ${rocketClock(game)}` : `${rocketClock(game)} left`)
        }
      >
        <Goals game={game} sides={sides} overtime={overtime} />
      </Row>
    );
  }
  const goals = game.events ?? [];
  return (
    <Row name={game.label} score={score} line={said(winner && `Won by ${winner}`, game.detail)}>
      {goals.length ? (
        <Goals game={game} sides={sides} overtime={goals.some((e) => e.at > 300)} />
      ) : null}
      <RocketBoard game={game} view={view} />
    </Row>
  );
}
