import { Link } from "@tanstack/react-router";
import { formatPoints, type Match, ordinal, raceTime, winnerOf } from "@bearing/domain";
import { Disc } from "~/parts/marks/disc";
import { Later } from "~/parts/score/score";
import { fact, Meta } from "~/ui/facts";
import { Ping } from "~/ui/ping";
import type { Board } from "~/view/board";
import { heat } from "~/view/rounds";
import { until } from "~/view/time";

// ---------------------------------------------------------------------------------------------
// Cup: heats of four, the top two go through; or one field of many, raced against the clock
// (a time attack) or round by round until one is left (a knockout)

/** A field larger than this shows its first few here; the match's page has everyone. */
const LANES = 8;

export function Heat({
  match,
  board,
  through,
  focus,
  final = false,
}: {
  match: Match;
  board: Board;
  through: number;
  /** Whoever is picked on the event's page: their heats and their line in them are marked. */
  focus?: string;
  /** The event's last match: its first place is the winner, and nobody goes through. */
  final?: boolean;
}) {
  const view = board.view(match);
  // A heat kept to watch later is drawn as it stood before it was decided.
  const decided = match.status === "finished" && !view.veiled;
  const race = board.atlas.stageOf(match).rules?.race;
  const times = match.games[0]?.times;
  const out = match.ranking ?? [];
  // A finished heat where nobody has a point: the source gave its places only.
  const scored = match.status !== "finished" || view.standings.some((s) => s.points > 0);
  // In a knockout being raced, the ranking holds only those already out.
  const left = match.sides.length - out.length;
  // Where everyone goes on, nobody is marked as through.
  const marks = through < match.sides.length;
  const hidden = match.status === "scheduled" || view.veiled;
  const lanes = view.standings.length > LANES + 2 ? view.standings.slice(0, LANES) : view.standings;
  const more = view.standings.length - lanes.length;
  // A heat by points being raced: who would go on as it stands, and who has the points to end
  // it by winning a round.
  const racing = view.live && !view.veiled && !race && !times;
  const limit = view.game?.cup?.limit ?? match.games.find((g) => g.cup)?.cup?.limit;
  const valueOf = (index: number, points: number): string => {
    if (hidden) return "";
    if (times) return raceTime(times[index] ?? -1);
    if (race === "knockout") {
      const at = out.indexOf(index);
      if (at >= 0) return ordinal(left + at + 1);
      // Over, with several the source never placed: they share the places that are left.
      return decided ? (left > 1 ? `Top ${left}` : ordinal(1)) : "";
    }
    // A heat whose points the source does not give is told by its places, not by noughts.
    // Its ranking may leave out whoever is still ahead, as a knockout's does: they are counted first.
    if (!scored) {
      const at = out.indexOf(index);
      return at < 0 ? (left === 1 ? ordinal(1) : "") : ordinal(left + at + 1);
    }
    return formatPoints(points);
  };
  return (
    <Link
      to="/match/$matchId"
      params={{ matchId: match.id }}
      className="bx-ht"
      data-live={view.live ? "" : undefined}
      data-field={more ? "" : undefined}
      data-later={match.status === "scheduled" ? "" : undefined}
      data-on={focus && match.sides.some((side) => side.competitorId === focus) ? "" : undefined}
    >
      <span className="bx-ht-head">
        <b>{heat(board.atlas, match)}</b>
        <span>
          {view.live ? <Ping /> : null}
          {view.veiled && match.status !== "scheduled" ? (
            <Later size="s" />
          ) : view.live ? (
            race === "knockout" ? (
              `${left} of ${match.sides.length} still in`
            ) : race === "time-attack" ? (
              "Racing"
            ) : (
              `Round ${view.game?.cup?.round ?? ""}`
            )
          ) : decided ? (
            "Ended"
          ) : (
            <Meta
              facts={
                board.times.dayKey(match.scheduledAt) === board.times.dayKey(board.now)
                  ? [
                      fact.lead(board.times.clock(match.scheduledAt)),
                      until(match.scheduledAt, board.now),
                    ]
                  : [
                      fact.lead(
                        `${board.times.day(match.scheduledAt, board.now)}, ${board.times.clock(match.scheduledAt)}`,
                      ),
                    ]
              }
            />
          )}
        </span>
      </span>
      {lanes.map(({ side, index, points }, place) => {
        // The winner only where it is known: a source may stop before the last are placed.
        const won = decided && final && winnerOf(match) === index;
        const on = decided && !final && marks && place < through;
        const ahead = racing && !final && marks && place < through && points > 0;
        const point = racing && limit !== undefined && points >= limit;
        return (
          <span
            key={index}
            className="bx-ht-lane"
            data-open={side.id ? undefined : ""}
            data-on={focus && side.id === focus ? "" : undefined}
            data-through={won || on ? "" : ahead ? "now" : undefined}
          >
            <Disc side={side} size={22} />
            <b>{side.name}</b>
            <small data-k={point ? "point" : undefined}>
              {won
                ? "Winner"
                : on
                  ? "Through"
                  : point
                    ? "Match point"
                    : ahead
                      ? "In as it stands"
                      : ""}
            </small>
            <span>{valueOf(index, points)}</span>
          </span>
        );
      })}
      {more ? (
        <span className="bx-ht-more">
          All {lanes.length + more} {match.sides.length > 32 ? "drivers" : "players"}
        </span>
      ) : null}
    </Link>
  );
}
