import {
  type Follow,
  type Match,
  type Stage,
  type Tournament,
  formatPoints,
  ordinal,
  raceTime,
  roundRobinStandings,
  winnerOf,
} from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import { type CSSProperties, type ReactNode, useRef } from "react";
import type { Board } from "~/view/board";
import { Go } from "~/parts/links";
import { heat } from "~/view/rounds";
import { until } from "~/view/time";
import { Disc } from "~/parts/marks/disc";
import { Flag } from "~/parts/marks/flag";
import { Later } from "~/parts/score/score";
import { fact, Meta } from "~/ui/facts";
import { Ping } from "~/ui/ping";

/**
 * The end of a list that shows its first few: a press opens the rest in place, and another
 * closes it again. Closing a long list would leave the viewer far below it, so the button is
 * brought back to where the eye is.
 */
export function ShowAll({
  open,
  onChange,
  count,
  what,
}: {
  open: boolean;
  onChange: (open: boolean) => void;
  /** How many there are in all. */
  count: number;
  /** What they are, for the words on the button: "players", "games". */
  what?: string;
}) {
  const button = useRef<HTMLButtonElement>(null);
  return (
    <button
      ref={button}
      type="button"
      className="bx-e-all"
      aria-expanded={open}
      onClick={() => {
        onChange(!open);
        if (open)
          requestAnimationFrame(() => {
            const box = button.current?.getBoundingClientRect();
            if (box && (box.top < 0 || box.bottom > innerHeight))
              button.current?.scrollIntoView({ block: "center" });
          });
      }}
    >
      {open ? "Show fewer" : `Show all ${count}${what ? ` ${what}` : ""}`}
      <ChevronDown size={16} aria-hidden />
    </button>
  );
}

/** One stop on a line: an event in a team's year, a team in a player's career. */
export interface LineStop {
  kind: "done" | "now" | "later";
  label: string;
  sub: string;
  /** What the stop is filled with; empty for an outline. */
  fill?: string;
  /** How much room the stop takes, relative to the others. */
  weight?: number;
  /** What the stop opens into, drawn on the line after it. */
  inner?: ReactNode;
  /** The page the stop leads to. */
  to?: Pick<Follow, "kind" | "id">;
}

// ---------------------------------------------------------------------------------------------
// Round robin: everyone against everyone, as a table

export function CrossTable({
  stage,
  tournament,
  board,
  order,
}: {
  stage: Stage;
  tournament: Tournament;
  board: Board;
  /** The organiser's order and points, where it publishes a table: they stand over a count. */
  order?: { competitorId: string; points: number; rank: number }[];
}) {
  const { atlas } = board;
  const counted = roundRobinStandings(atlas, stage, tournament.participantIds);
  const rows = order
    ? order.flatMap((o) => {
        const row = counted.find((r) => r.competitorId === o.competitorId);
        return row ? [{ ...row, points: o.points, rank: o.rank }] : [];
      })
    : counted;
  // A column by the surname's first letters, as many as tell it from the others: "Carl", "Caru".
  const surname = (id: string) => atlas.name(id).split(" ").at(-1) ?? "";
  const heads = new Map(
    rows.map(({ competitorId: id }) => {
      const own = surname(id);
      const alike = rows.some(
        (o) => o.competitorId !== id && surname(o.competitorId).slice(0, 3) === own.slice(0, 3),
      );
      return [id, own.slice(0, alike ? 4 : 3)];
    }),
  );
  // Each pair's game, the one a result leads to.
  const games = new Map(
    stage.rounds
      .flatMap((r) => r.matchIds.flatMap((id) => atlas.match(id) ?? []))
      .flatMap((m) => {
        const [a, b] = m.sides.map((x) => x.competitorId);
        return [
          [`${a}|${b}`, m.id],
          [`${b}|${a}`, m.id],
        ] as const;
      }),
  );
  // Who is playing whom right now: that cell is not simply still to come.
  const playing = new Set(
    stage.rounds
      .flatMap((r) => r.matchIds.flatMap((id) => atlas.match(id) ?? []))
      .filter((m) => m.status === "live")
      .flatMap((m) => {
        const [a, b] = m.sides.map((x) => x.competitorId);
        return [`${a}|${b}`, `${b}|${a}`];
      }),
  );
  return (
    <div className="bx-xt" style={{ "--n": rows.length } as CSSProperties}>
      <span className="bx-xt-head" />
      <span className="bx-xt-head" />
      {/* The columns by the surname's first letters: two of one place would share a number. */}
      {rows.map((r) => (
        <span key={r.competitorId} className="bx-xt-head" title={atlas.name(r.competitorId)}>
          {heads.get(r.competitorId)}
        </span>
      ))}
      <span className="bx-xt-head" data-end="">
        Pts
      </span>
      {rows.map((r) => (
        <div
          key={r.competitorId}
          className="bx-xt-row"
          style={{ gridColumn: "1 / -1" } as CSSProperties}
        >
          <Go
            to={{ kind: "player", id: r.competitorId }}
            className="bx-xt-go"
            aria-label={atlas.name(r.competitorId)}
          />
          <span className="bx-xt-n">{r.rank}</span>
          <span className="bx-xt-name">
            <Flag country={atlas.player(r.competitorId)?.country} keep />
            <b>{atlas.name(r.competitorId)}</b>
          </span>
          {rows.map((o) => {
            const res =
              o.competitorId === r.competitorId ? undefined : r.versus.get(o.competitorId);
            const k =
              res === undefined
                ? "self"
                : res === null
                  ? "none"
                  : res === 1
                    ? "win"
                    : res === 0.5
                      ? "draw"
                      : "loss";
            const words =
              res === undefined || res === null
                ? undefined
                : `${atlas.name(r.competitorId)} ${res === 1 ? "beat" : res === 0.5 ? "drew with" : "lost to"} ${atlas.name(o.competitorId)}`;
            const match = games.get(`${r.competitorId}|${o.competitorId}`);
            const live = playing.has(`${r.competitorId}|${o.competitorId}`);
            const mark = live ? (
              <Ping />
            ) : res === undefined ? null : res === null ? (
              <i data-k={k} />
            ) : (
              <b data-k={k}>{res === 1 ? "1" : res === 0.5 ? "½" : "0"}</b>
            );
            return match && (live || words) ? (
              <Link
                key={o.competitorId}
                to="/match/$matchId"
                params={{ matchId: match }}
                className="bx-xt-cell"
                title={words}
                aria-label={
                  words ??
                  `${atlas.name(r.competitorId)} against ${atlas.name(o.competitorId)}, live`
                }
              >
                {mark}
              </Link>
            ) : (
              <span
                key={o.competitorId}
                className="bx-xt-cell"
                data-self={res === undefined ? "" : undefined}
              >
                {mark}
              </span>
            );
          })}
          <span className="bx-xt-pts">{formatPoints(r.points)}</span>
        </div>
      ))}
    </div>
  );
}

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
