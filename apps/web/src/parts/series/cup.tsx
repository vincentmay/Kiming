import type { CSSProperties } from "react";
import { formatPoints, ordinal, raceTime } from "@bearing/domain";
import { Go } from "~/parts/go";
import { Disc } from "~/parts/marks/disc";
import { Dots } from "~/parts/score/dots";
import type { Dot } from "~/view/dots";
import type { MatchView } from "~/view/match";
import { Row } from "./game-line";

/**
 * A field of drivers: a row each, with the rounds they have won and their points; in a time
 * attack their best time, in a knockout the place they went out in.
 */
export function CupStandings({ view }: { view: MatchView }) {
  const game = view.game ?? view.match.games.at(-1);
  const rounds = game?.cup?.rounds ?? [];
  const limit = game?.cup?.limit;
  const race = view.tournament.stages.find((s) => s.id === view.match.stageId)?.rules?.race;
  const times = game?.times;
  const out = view.match.ranking ?? [];
  const left = view.sides.length - out.length;
  const through = view.tournament.stages.find((s) => s.id === view.match.stageId)?.rules
    ?.advancePerMatch;
  const valueOf = (index: number, points: number): string => {
    if (times) return raceTime(times[index] ?? -1);
    if (race === "knockout") {
      const at = out.indexOf(index);
      return at < 0 ? "" : ordinal(left + at + 1);
    }
    return formatPoints(points);
  };
  // Who goes through is not said while the order at the top is open.
  const open = view.unplaced > 1;
  return (
    <>
      <Row
        name={game?.label ?? "Standings"}
        live={game?.status === "live"}
        score={
          // Which round it is stands in the card over it.
          race === "knockout" && view.live ? `${left} still in` : undefined
        }
        line={
          limit
            ? `From ${limit} points on, winning a round wins the match`
            : times
              ? "best time on the track"
              : race === "knockout"
                ? open
                  ? `The order of the top ${view.unplaced} is not known yet`
                  : "the slowest out after each round"
                : "points"
        }
      />
      {/* What the two columns count, said once above them. */}
      {rounds.length && !times && race !== "knockout" ? (
        <div className="bx-mp-lane bx-mp-lh" aria-hidden>
          <span />
          <span>Rounds won</span>
          <span>Points</span>
        </div>
      ) : null}
      {view.standings.map(({ side, index, points, finalist }, i) => (
        <Go
          key={index}
          to={{ kind: "player", id: side.id ?? "" }}
          className={rounds.length ? "bx-mp-li bx-mp-lane" : "bx-mp-li bx-mp-lane bx-mp-plain"}
          // Under the last place that goes through, a line.
          data-cut={!view.veiled && !open && i + 1 === through ? "" : undefined}
        >
          <span>
            {/* A knockout says the place at the end of the row, once it is known. */}
            {race === "knockout" || view.veiled ? null : <i className="bx-mp-pl">{i + 1}</i>}
            <Disc side={side} size={26} />
            <b>{side.name}</b>
            {finalist && view.live ? <small className="bx-mp-mpt">Match point</small> : null}
          </span>
          {/* The rounds each won, where they are on record. */}
          {rounds.length ? (
            <Dots
              dots={rounds
                .filter((order) => order[0] === index)
                .map((): Dot => ({ k: "won", side: index, label: "Round won" }))}
              sides={view.sides.map((s) => ({ ...s, color: "var(--ink)" }))}
              size={11}
              gap={4}
              fix
              wrap
            />
          ) : null}
          <em data-at={finalist ? "" : undefined}>{valueOf(index, points)}</em>
        </Go>
      ))}
    </>
  );
}

/** The places one driver took, round by round. Filled when they won the round. */
export function CupPlaces({ view, index }: { view: MatchView; index: number }) {
  const game = view.game ?? view.match.games.at(-1);
  const rounds = game?.cup?.rounds ?? [];
  const side = view.sides[index];
  if (!side || !rounds.length) return null;
  const wins = rounds.filter((order) => order[0] === index).length;
  return (
    <Row
      name={
        <span className="bx-mp-who">
          <Disc side={side} size={26} />
          {side.name}
        </span>
      }
      score={`${wins} of ${rounds.length} won`}
      line="place in each round, a won round filled"
    >
      <div className="bx-mp-x bx-mp-places">
        <span
          className="bx-dots bx-fix bx-wrap"
          style={{ "--ds": "22px", "--dg": "5px" } as CSSProperties}
        >
          {rounds.map((order, i) => {
            const place = order.indexOf(index) + 1;
            return (
              <i
                key={i}
                className={place === 1 ? "bx-dot-num" : "bx-dot-num bx-dot-open"}
                style={place === 1 ? { background: side.color } : undefined}
                title={`Round ${i + 1}, place ${place}`}
              >
                {place}
              </i>
            );
          })}
          {game?.status === "live" ? <i className="bx-dot-now" /> : null}
        </span>
      </div>
    </Row>
  );
}
