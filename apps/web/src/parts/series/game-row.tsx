import type { GameResult } from "@bearing/domain";
import { Clockline } from "~/parts/score/clockline";
import { Dots } from "~/parts/score/dots";
import { type Dot, roundDots, roundSlots } from "~/view/dots";
import { type MatchView, rocketClock } from "~/view/match";
import type { SideView } from "~/view/side";
import { gameClock } from "~/view/time";
import { capital, thousands } from "~/view/words";
import { DotaBoard } from "./dota-board";
import { Row, Tabbed } from "./game-line";
import { lolSpan, Scoreboard } from "./lol-board";
import { GoldLead, Momentum, netWorths, Taken, toCome } from "./momentum";
import { RocketBoard, rocketSpan } from "./rocket-board";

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
  const d = discipline.id;
  const live = game.status === "live";
  const done = game.status === "finished";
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

  if (d === "cs2") {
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

  if (d === "lol") {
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
        score={
          score ? (
            <>
              {score}
              <small>kills</small>
            </>
          ) : undefined
        }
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

  if (d === "dota2") {
    const worth = netWorths(game);
    // What OpenDota gives of a game that is over: the kills and the length here; who played
    // Radiant, each side's net worth, the draft and every player's line on the board.
    return (
      <Row
        name={game.label}
        live={live}
        score={
          score ? (
            <>
              {score}
              <small>kills</small>
            </>
          ) : undefined
        }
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

  if (d === "rocket-league") {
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
          <div className="bx-mp-x bx-mp-clock">
            <small>Goals</small>
            <Clockline
              events={game.events ?? []}
              sides={sides}
              span={rocketSpan(game)}
              at={game.clock ?? 0}
              live
              down
              labels={[
                { at: 0, text: "5:00" },
                { at: 150, text: "2:30" },
                { at: 300, text: "0:00", end: !overtime },
              ]}
            />
          </div>
        </Row>
      );
    }
    const goals = game.events ?? [];
    const overtime = goals.some((e) => e.at > 300);
    return (
      <Row name={game.label} score={score} line={said(winner && `Won by ${winner}`, game.detail)}>
        {/* The goals where they fell, as on the clock of a game being played. */}
        {goals.length ? (
          <div className="bx-mp-x bx-mp-clock">
            <small>Goals</small>
            <Clockline
              events={goals}
              sides={sides}
              span={rocketSpan(game)}
              at={rocketSpan(game)}
              live={false}
              down
              labels={[
                { at: 0, text: "5:00" },
                { at: 150, text: "2:30" },
                { at: 300, text: "0:00", end: !overtime },
              ]}
            />
          </div>
        ) : null}
        <RocketBoard game={game} view={view} />
      </Row>
    );
  }

  if (d === "chess") {
    // The board itself stands under the top card; a row says how the game went.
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

  return (
    <Row
      name={game.label}
      live={live}
      score={score}
      line={said(live ? "Being played" : winner && `Won by ${winner}`, game.detail)}
    />
  );
}
