import { type Match, formatPoints, seriesScore, winnerOf } from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import type { CSSProperties } from "react";
import type { Board } from "~/view/board";
import { Disc } from "~/parts/marks/disc";
import { Flag } from "~/parts/marks/flag";
import { Later } from "~/parts/score/score";
import { fact, factsOf, Meta } from "~/ui/facts";
import { Ping } from "~/ui/ping";
import { gameName } from "./series";

/**
 * A match between two as the whole of a stage: a title match. Both players and the score at
 * the top; under them the race to the points that win it, a bar from each side towards the
 * middle; then the games as chess writes them down, and each game played with who had White,
 * how it ended and what was played.
 */
export function Duel({ match, board }: { match: Match; board: Board }) {
  const view = board.view(match);
  const { atlas, times } = board;
  const total = seriesScore(match);
  const over = match.status === "finished";
  const won = over ? winnerOf(match) : undefined;
  // More than half of the points there are to play for. Not said where games count unequally.
  const plain = match.games.every((g) =>
    (g.points ?? []).every((p) => p === 0 || p === 0.5 || p === 1),
  );
  const games = Math.max(match.bestOf, match.games.length);
  const target = plain && match.bestOf > 1 && !view.veiled ? match.bestOf / 2 + 0.5 : undefined;
  const played = match.games.filter((g) => g.status !== "scheduled");
  const next = match.games.find((g) => g.status === "scheduled" && g.startedAt);
  const side = (index: number) => {
    const s = view.sides[index];
    const player = s?.id ? atlas.player(s.id) : undefined;
    return (
      <div
        className="bx-tmatch-side"
        data-mirror={index ? "" : undefined}
        data-lost={typeof won === "number" && won !== index ? "" : undefined}
      >
        {s ? <Disc side={s} size={48} /> : null}
        <div>
          <b>{s?.name ?? "To be decided"}</b>
          <span>
            <Flag country={player?.country} />
            <Meta facts={[fact.tag(player?.title), fact.num(player?.rating?.value)]} />
          </span>
        </div>
      </div>
    );
  };
  return (
    <div className="bx-tmatch">
      <Link to="/match/$matchId" params={{ matchId: match.id }} className="bx-tmatch-top">
        {side(0)}
        <div className="bx-tmatch-score">
          {view.veiled && match.status !== "scheduled" ? (
            <Later size="l" id={match.id} />
          ) : (
            <b className="bx-num">
              {formatPoints(total[0] ?? 0)}
              <i>–</i>
              {formatPoints(total[1] ?? 0)}
            </b>
          )}
          <span>
            {view.live ? <Ping /> : null}
            {over
              ? "Final"
              : view.live
                ? `Game ${played.length} of ${games}`
                : played.length
                  ? `After ${played.length} of ${games} games`
                  : `${games} games`}
          </span>
        </div>
        {side(1)}
      </Link>
      {target ? (
        <div
          className="bx-tmatch-race"
          role="img"
          aria-label={`${formatPoints(target)} points win the match`}
          style={
            {
              "--a": Math.min(1, (total[0] ?? 0) / target),
              "--b": Math.min(1, (total[1] ?? 0) / target),
            } as CSSProperties
          }
        >
          <i data-side="a" />
          <span>{formatPoints(target)} to win</span>
          <i data-side="b" />
        </div>
      ) : null}
      <div className="bx-tmatch-track" style={{ "--n": games } as CSSProperties}>
        {[0, 1].map((lane) => (
          <div key={lane} className="bx-tmatch-lane">
            {view.sides[lane] ? <Disc side={view.sides[lane]} size={22} /> : <span />}
            {Array.from({ length: games }, (_, i) => {
              const game = match.games[i];
              const done = game?.status === "finished" && game.winner !== undefined;
              const gave = !done
                ? undefined
                : game.points
                  ? (game.points[lane] ?? 0)
                  : game.winner === "draw"
                    ? 0.5
                    : game.winner === lane
                      ? 1
                      : 0;
              const white = game ? (game.firstSide ?? 0) === lane : undefined;
              return (
                <span
                  key={i}
                  className="bx-tmatch-cell bx-num"
                  data-piece={white === undefined ? undefined : white ? "white" : "black"}
                  data-won={done && game.winner === lane ? "" : undefined}
                  data-open={game && game.status !== "scheduled" ? undefined : ""}
                  title={
                    game && white !== undefined
                      ? `Game ${i + 1}, with ${white ? "White" : "Black"}`
                      : `Game ${i + 1}`
                  }
                >
                  {game?.status === "live" ? (
                    <Ping />
                  ) : gave === undefined ? (
                    ""
                  ) : (
                    formatPoints(gave)
                  )}
                </span>
              );
            })}
          </div>
        ))}
        <div className="bx-tmatch-lane" data-k="numbers" aria-hidden>
          <span />
          {Array.from({ length: games }, (_, i) => (
            <small key={i}>{i + 1}</small>
          ))}
        </div>
      </div>
      {played.length ? (
        <ol className="bx-tmatch-games">
          {match.games.map((game, i) => {
            if (game.status === "scheduled") return null;
            const name = gameName(game.label, i);
            const white = view.sides[game.firstSide ?? 0];
            const first = game.firstSide ?? 0;
            const result =
              game.status === "live"
                ? "Being played"
                : game.winner === "draw"
                  ? "Drawn"
                  : game.winner === undefined
                    ? ""
                    : `${view.sides[game.winner]?.name} won${game.winner === first ? " with White" : " with Black"}`;
            return (
              <li key={i} data-live={game.status === "live" ? "" : undefined}>
                <Link to="/match/$matchId" params={{ matchId: match.id }}>
                  <small>
                    <Meta facts={[fact.lead(`Game ${name.number}`), name.kind]} />
                  </small>
                  <b>
                    {game.status === "live" ? <Ping /> : null}
                    {result}
                  </b>
                  {/* Who had White and how long it was are short and stay whole; the opening's
                      long name is what gives way. */}
                  <Meta
                    facts={[
                      game.winner === "draw" && white ? `${white.name} had White` : "",
                      ...factsOf(game.detail).map((said, at) => (at ? said : fact.lead(said))),
                    ]}
                  />
                </Link>
              </li>
            );
          })}
          {next?.startedAt && !over ? (
            <li data-next="">
              <span>
                <small>Next</small>
                <b>
                  {gameName(next.label, played.length).number ? `Game ${played.length + 1}` : ""}
                </b>
                <span>
                  {times.date(next.startedAt).replace(",", "")}, {times.clock(next.startedAt)}
                </span>
              </span>
            </li>
          ) : null}
        </ol>
      ) : null}
    </div>
  );
}
