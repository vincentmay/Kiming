import { type Atlas, type Match, winnerOf } from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { Rows3, Star, Users } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { type Listed, type Upcoming, scoreLine } from "../lib/view";
import type { Board } from "./board";
import { Go } from "./links";
import { plainName } from "./model";
import { until } from "./time";
import { Disc, Later, Meta, Ping, Tick, fact, revealed } from "./ui";

/** "If Vitality beat Aurora": a match that only happens for the viewer if something else goes their way. */
export function conditionOf(atlas: Atlas, item: Upcoming): string | undefined {
  const c = item.conditional;
  if (!c) return undefined;
  const who = plainName(atlas, c.competitorId);
  const team = atlas.competitor(c.competitorId)?.kind === "team";
  if (c.via.sides.length > 2) return `If ${who} ${team ? "go" : "goes"} through`;
  const other = c.via.sides.find((s) => s.competitorId !== c.competitorId);
  return `If ${who} ${team ? "beat" : "beats"} ${plainName(atlas, other?.competitorId)}`;
}

/** A plain disc with a sign in it, where there is no team to show: a field, a whole round. */
function Sign({ children }: { children: ReactNode }) {
  return (
    <span className="bx-disc bx-disc-plain" style={{ "--s": "24px" } as CSSProperties} aria-hidden>
      {children}
    </span>
  );
}

/**
 * One match as a large row: when, who against whom (with the score once there is one), and in
 * small where it belongs. The whole row leads to the match. A star marks what the viewer follows.
 */
export function MatchRow({
  match,
  board,
  day = false,
  inEvent = false,
  note,
  above,
  star = true,
}: {
  match: Match;
  board: Board;
  /** Say which day it is on, for lists that span several. */
  day?: boolean;
  /** Shown on the page of its own event: the event's name is left out. */
  inEvent?: boolean;
  /** Something to say first in the small line: "If Vitality beat Aurora". */
  note?: string;
  /** What the heading over the list already says ("Stage 2"): not said again on each row. */
  above?: string[];
  /**
   * Whether to star what the viewer follows. Off on the page of a team or player itself, where
   * every row is theirs and a star on each would say nothing.
   */
  star?: boolean;
}) {
  const view = board.view(match);
  const { now, times, atlas } = board;
  const live = match.status === "live";
  const done = match.status === "finished";
  const elsewhen = day && times.dayKey(match.scheduledAt) !== times.dayKey(now);
  const won = done ? winnerOf(match) : undefined;
  // A series is told by its games won; a single game by its own score while it is played.
  const begun = match.status !== "scheduled" || view.resumes;
  const marks =
    view.solo || !begun || view.veiled
      ? undefined
      : match.bestOf > 1 || done
        ? scoreLine(match).split("–")
        : view.headline.length === 2
          ? view.headline
          : undefined;
  const detail = live ? view.status.replace(/^Live(?: · )?/, "") : "";
  const sub = inEvent
    ? [
        note,
        fact.bo(match.bestOf, view.discipline.id),
        view.solo || above?.includes(view.where) ? "" : view.where,
        fact.live(detail),
      ]
    : [
        // On a team's or player's own page every row is of its one game.
        fact.tag(star ? view.discipline.short : ""),
        note,
        fact.lead(view.event),
        view.solo ? "" : view.where,
        fact.live(detail),
      ];
  const left = Date.parse(match.scheduledAt) - now;
  // Starting within the hour is one of Sunrise's jobs.
  const soon = !live && !done && !match.withdrawn && left <= 3_600_000 && left > -900_000;
  const state = live
    ? "live"
    : done || match.lapsed || match.withdrawn
      ? "done"
      : soon
        ? "soon"
        : "next";
  const [a, b] = view.sides;
  const known = view.sides.filter((s) => s.id).map((s) => s.name);
  const lost = (i: number) => (typeof won === "number" && won !== i ? "" : undefined);
  return (
    <div className="bx-rw" data-s={state}>
      <Link
        to="/match/$matchId"
        params={{ matchId: match.id }}
        className="bx-rw-go"
        aria-label={
          view.solo
            ? `${view.where}, ${view.tournament.name}`
            : `${a?.name ?? ""} against ${b?.name ?? ""}, ${view.tournament.name}`
        }
      />
      <div className="bx-rw-t">
        <b>
          {live ? <Ping /> : null}
          {live
            ? "Live"
            : elsewhen
              ? `${times.weekday(match.scheduledAt)} ${times.dayOfMonth(match.scheduledAt)}`
              : times.clock(match.scheduledAt)}
        </b>
        <span>
          {live
            ? `since ${times.clock(match.scheduledAt)}`
            : done
              ? "Final"
              : match.withdrawn
                ? "Withdrawn"
                : match.lapsed
                  ? "Result pending"
                  : elsewhen
                    ? times.clock(match.scheduledAt)
                    : until(match.scheduledAt, now, true)}
        </span>
      </div>
      <div>
        {view.solo || !a || !b ? (
          <div className="bx-rw-vs">
            <Sign>
              <Users size={13} strokeWidth={2.4} />
            </Sign>
            <span>{view.where}</span>
            {view.veiled && begun ? (
              <Later id={match.id} />
            ) : done ? (
              <small>
                {view.standings[0]?.side.name ?? ""}{" "}
                {view.race === "time-attack" ? "fastest" : "won"}
              </small>
            ) : null}
          </div>
        ) : !a.id && !b.id ? (
          // Neither side is known yet: said once, not twice with "vs" between.
          <div className="bx-rw-vs" data-open="">
            <Disc side={a} size={24} />
            <span>{a.name === b.name ? a.name : `${a.name} vs ${b.name}`}</span>
          </div>
        ) : (
          <div className="bx-rw-vs">
            <Disc side={a} size={24} />
            <span data-lost={lost(0)} data-short={a.name.length < 9 ? "" : undefined}>
              {a.name}
            </span>
            {view.veiled && begun ? (
              <Later id={match.id} />
            ) : marks ? (
              <b {...revealed(match.id)}>
                {live ? <Tick>{marks[0] ?? ""}</Tick> : marks[0]}–
                {live ? <Tick>{marks[1] ?? ""}</Tick> : marks[1]}
              </b>
            ) : (
              <small>vs</small>
            )}
            <span data-lost={lost(1)} data-short={b.name.length < 9 ? "" : undefined}>
              {b.name}
            </span>
            <Disc side={b} size={24} />
          </div>
        )}
        <Meta
          className="bx-rw-ev"
          facts={[view.solo && known.length ? known.slice(0, 4).join(", ") : "", ...sub]}
        />
      </div>
      <span className="bx-rw-end">
        {star && atlas.isFollowed(match) ? (
          <span className="bx-rw-star" aria-pressed="true" role="img" aria-label="You follow this">
            <Star size={19} aria-hidden />
          </span>
        ) : null}
      </span>
    </div>
  );
}

/** A whole round of an event on one row: how many games, and how many are being played. */
export function RoundLine({
  matches,
  board,
  inEvent,
}: {
  matches: Match[];
  board: Board;
  /** Shown under its event's name, which then is not said again. */
  inEvent?: boolean;
}) {
  const first = matches[0]!;
  const { atlas, times } = board;
  const tournament = atlas.tournamentOf(first);
  const round = atlas.roundOf(first)?.name ?? atlas.stageOf(first).name;
  const live = matches.filter((m) => m.status === "live").length;
  const done = matches.filter((m) => m.status === "finished").length;
  const games = `${matches.length} games`;
  const state =
    live === matches.length
      ? `${games} being played`
      : live
        ? `${games}, ${live} being played`
        : done === matches.length
          ? `${games}, all played`
          : done
            ? `${games}, ${done} played`
            : games;
  return (
    <div className="bx-rw" data-s={live ? "live" : done === matches.length ? "done" : "next"}>
      <Go to={{ kind: "tournament", id: tournament.id }} className="bx-rw-go">
        <span className="bx-only">{`${tournament.name}, ${round}`}</span>
      </Go>
      <div className="bx-rw-t">
        <b>
          {live ? <Ping /> : null}
          {live ? "Live" : times.clock(first.scheduledAt)}
        </b>
        <span>
          {live
            ? `since ${times.clock(first.scheduledAt)}`
            : done === matches.length
              ? "Final"
              : // Begun and not over, with no game being played right now: a short word, not
                // a time ago that runs into the line beside it.
                Date.parse(first.scheduledAt) <= board.now
                ? "Under way"
                : until(first.scheduledAt, board.now, true)}
        </span>
      </div>
      <div>
        <div className="bx-rw-vs">
          <Sign>
            <Rows3 size={13} strokeWidth={2.4} />
          </Sign>
          <span>{inEvent ? round : tournament.name}</span>
        </div>
        <Meta
          className="bx-rw-ev"
          facts={
            inEvent
              ? [state]
              : [fact.tag(atlas.discipline(tournament.discipline).short), round, state]
          }
        />
      </div>
      {matches.some((m) => atlas.isFollowed(m)) ? (
        <span className="bx-rw-star" aria-pressed="true" role="img" aria-label="You follow this">
          <Star size={19} aria-hidden />
        </span>
      ) : (
        <span />
      )}
    </div>
  );
}

/** A match or a folded round, whichever the list holds at this place. */
export function ListedRow({ item, board }: { item: Listed; board: Board }) {
  return item.kind === "match" ? (
    <MatchRow match={item.match} board={board} day />
  ) : (
    <RoundLine matches={item.matches} board={board} />
  );
}
