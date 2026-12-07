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
import type { Board } from "./board";
import { Go } from "./links";
import { heat } from "./model";
import { until } from "./time";
import { Disc, Flag, Later, Meta, Ping, fact } from "./ui";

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
  order?: { competitorId: string; points: number }[];
}) {
  const { atlas } = board;
  const counted = roundRobinStandings(atlas, stage, tournament.participantIds);
  const rows = order
    ? order.flatMap((o) => {
        const row = counted.find((r) => r.competitorId === o.competitorId);
        return row ? [{ ...row, points: o.points }] : [];
      })
    : counted;
  return (
    <div className="bx-xt" style={{ "--n": rows.length } as CSSProperties}>
      <span className="bx-xt-head" />
      <span className="bx-xt-head" />
      {rows.map((r, i) => (
        <span key={r.competitorId} className="bx-xt-head" title={atlas.name(r.competitorId)}>
          {i + 1}
        </span>
      ))}
      <span className="bx-xt-head" data-end="">
        Pts
      </span>
      {rows.map((r, i) => (
        <Go
          key={r.competitorId}
          to={{ kind: "player", id: r.competitorId }}
          className="bx-xt-row"
          style={{ gridColumn: "1 / -1" } as CSSProperties}
        >
          <span className="bx-xt-n">{i + 1}</span>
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
            return (
              <span key={o.competitorId} className="bx-xt-cell" title={words}>
                <i data-k={k} />
              </span>
            );
          })}
          <span className="bx-xt-pts">{formatPoints(r.points)}</span>
        </Go>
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
  final = false,
}: {
  match: Match;
  board: Board;
  through: number;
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
  const valueOf = (index: number, points: number): string => {
    if (hidden) return "";
    if (times) return raceTime(times[index] ?? -1);
    if (race === "knockout") {
      const at = out.indexOf(index);
      return at < 0 ? "" : ordinal(left + at + 1);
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
    >
      <span className="bx-ht-head">
        <b>{heat(board.atlas, match)}</b>
        <span>
          {view.live ? <Ping /> : null}
          {view.veiled && match.status !== "scheduled" ? (
            <Later size="s" />
          ) : view.live ? (
            race === "knockout" ? (
              `${left} of ${match.sides.length} left`
            ) : race === "time-attack" ? (
              "Racing"
            ) : (
              `Round ${view.game?.cup?.round ?? ""}`
            )
          ) : decided ? (
            "Final"
          ) : (
            <Meta
              facts={[
                fact.lead(board.times.clock(match.scheduledAt)),
                until(match.scheduledAt, board.now),
              ]}
            />
          )}
        </span>
      </span>
      {lanes.map(({ side, index, points }, place) => {
        // The winner only where it is known: a source may stop before the last are placed.
        const won = decided && final && winnerOf(match) === index;
        const on = decided && !final && marks && place < through;
        return (
          <span
            key={index}
            className="bx-ht-lane"
            data-open={side.id ? undefined : ""}
            data-through={won || on ? "" : undefined}
          >
            <Disc side={side} size={22} />
            <b>{side.name}</b>
            <small>{won ? "winner" : on ? "through" : ""}</small>
            <span>{valueOf(index, points)}</span>
          </span>
        );
      })}
      {more ? <span className="bx-ht-more">and {more} more</span> : null}
    </Link>
  );
}
