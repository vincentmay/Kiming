import { Link } from "@tanstack/react-router";
import { Users } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { type Match, winnerOf } from "@bearing/domain";
import { Disc } from "~/parts/marks/disc";
import { Later, revealed } from "~/parts/score/score";
import { fact, Meta } from "~/ui/facts";
import { Ping } from "~/ui/ping";
import { Tick } from "~/ui/tick";
import { useWide } from "~/ui/wide";
import type { Board } from "~/view/board";
import { scoreLine } from "~/view/live";
import type { SideView } from "~/view/side";
import { type Times, until } from "~/view/time";
import { capital } from "~/view/words";
import { DAY, HOUR } from "@bearing/domain/days";

/** The first few of a field, each with its place where the order is one. */
function firstOf(names: string[], placed: boolean): string {
  return names
    .slice(0, 4)
    .map((n, i) => (placed ? `${i + 1} ${n}` : n))
    .join(", ");
}

/** How far ahead a start is also told as "in 5 h": today's and tomorrow's. Further off, the day says it. */
const NEAR = 36 * HOUR;

/** "in 20 min" under a time that is near; nothing where the day over the list says when. */
export function soonSaid(at: string, now: number): string {
  return Math.abs(Date.parse(at) - now) <= NEAR ? until(at, now, true) : "";
}

/**
 * What the viewer follows, said as a state in a word. A star here read as a button to press,
 * and stars are kept for where they are one.
 */
export function Yours() {
  return <small className="bx-rw-own">Following</small>;
}

/** A plain disc with a sign in it, where there is no team to show: a field, a whole round. */
export function Sign({ children }: { children: ReactNode }) {
  return (
    <span className="bx-disc bx-disc-plain" style={{ "--s": "24px" } as CSSProperties} aria-hidden>
      {children}
    </span>
  );
}

/** A day in a list's first column: "Wed 18" within the week or the month, else "18 Nov". */
export function dayIn(times: Times, at: string, now: number): string {
  const near =
    Math.abs(Date.parse(at) - now) < 6 * DAY ||
    times.dayKey(at).slice(0, 7) === times.dayKey(now).slice(0, 7);
  return near
    ? `${times.weekday(at)} ${times.dayOfMonth(at)}`
    : `${times.dayOfMonth(at)} ${times.month(at).slice(0, 3)}`;
}

/** Two names for one line of so many letters: whole where they fit, else the longer one's tag. */
function fitting(a: SideView, b: SideView, letters: number): [string, string] {
  if (a.name.length + b.name.length <= letters) return [a.name, b.name];
  const long = a.name.length >= b.name.length;
  const [x, y] = long ? [a.label, b.name] : [a.name, b.label];
  return x.length + y.length <= letters ? [x, y] : [a.label, b.label];
}

/**
 * One match as a large row: when, who against whom (with the score once there is one), and in
 * small where it belongs. The whole row leads to the match. A word marks what the viewer follows.
 */
export function MatchRow({
  match,
  board,
  day = false,
  inEvent = false,
  note,
  above,
  star = true,
  mark = star,
  subject,
  timed = true,
  over = false,
}: {
  match: Match;
  board: Board;
  /** Off under a round whose own line says the time all its games share. */
  timed?: boolean;
  /** In a list of matches that are all over: the hour is said, not "Ended" on every row. */
  over?: boolean;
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
  /** Whether to mark the viewer's own; off in a list that holds nothing else. */
  mark?: boolean;
  /** The team or player whose page lists it: always on the left, so a list reads down. */
  subject?: string;
}) {
  const view = board.view(match);
  const { now, times, atlas } = board;
  // A phone has room for fewer facts, each whole, rather than for all of them cut short.
  const wide = useWide();
  const live = match.status === "live";
  const done = match.status === "finished";
  const elsewhen = day && times.dayKey(match.scheduledAt) !== times.dayKey(now);
  const won = done ? winnerOf(match) : undefined;
  // A series is told by its games won; a single game by its own score while it is played.
  const begun = match.status !== "scheduled" || view.resumes;
  const figures =
    view.solo || !begun || view.veiled
      ? undefined
      : match.bestOf > 1 || done
        ? scoreLine(match).split("–")
        : view.headline.length === 2
          ? view.headline
          : undefined;
  const status = live ? view.status.replace(/^Live(?: · )?/, "") : "";
  // "Map 2 · round 17": the first word starts the line, as everywhere else.
  // A phone says which map is on and leaves its clock to the match's page.
  const told = wide ? status : status.split(" · ")[0]!;
  const detail = capital(told);
  // The page's own side first: the order of the sides, and of the figures with them.
  const flip = !!subject && view.sides.length === 2 && view.sides[1]?.id === subject;
  const [a, b] = flip ? [view.sides[1], view.sides[0]] : view.sides;
  const marks = figures && flip ? [...figures].reverse() : figures;
  const sure = view.sides.filter((s) => s.id);
  const where = view.solo || above?.includes(view.where) ? "" : view.where;
  const sub = inEvent
    ? [note, fact.bo(match.bestOf, view.discipline.id), where, fact.live(detail)]
    : [
        // On a team's or player's own page every row is of its one game.
        fact.tag(star ? view.discipline.short : ""),
        note,
        fact.lead(view.event),
        where,
        // Where a phone has room for one of the two, the stage tells more than the map's number.
        wide || !where ? fact.live(detail) : "",
      ];
  const left = Date.parse(match.scheduledAt) - now;
  // Starting within the hour is one of Sunrise's jobs.
  const soon = !live && !done && !match.withdrawn && left <= HOUR && left > -900_000;
  const state = live
    ? "live"
    : done || match.lapsed || match.withdrawn
      ? "done"
      : soon
        ? "soon"
        : "next";
  // With the result hidden a field is said by the alphabet: its own order is the finishing one.
  // Where the order is one: in a knockout being raced nobody still in has a place yet.
  const placed = begun && !view.veiled && !view.unplaced && !(live && view.race === "knockout");
  const known = placed ? view.standings.map((s) => s.side.name) : sure.map((s) => s.name);
  if (view.veiled) known.sort((x, y) => x.localeCompare(y));
  // Who is in a field: said where there is room beside what is going on in it.
  const field = view.solo && known.length && (wide || (inEvent && !detail));
  // On a phone two names share one line: whole where they fit, the longer one shortened first.
  const [first = "", second = ""] = wide || !a || !b ? [a?.name, b?.name] : fitting(a, b, 23);
  const lost = (i: number) =>
    typeof won === "number" && won !== (flip ? 1 - i : i) ? "" : undefined;
  // On a phone the word stands under the time, where it takes nothing from the names.
  const yours = mark && atlas.isFollowed(match);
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
            : !timed
              ? ""
              : elsewhen
                ? dayIn(times, match.scheduledAt, now)
                : times.clock(match.scheduledAt)}
        </b>
        <span>
          {live
            ? timed
              ? `since ${times.clock(match.scheduledAt)}`
              : ""
            : done
              ? !timed
                ? // One that is over in a round still being played says so.
                  over
                  ? ""
                  : "Ended"
                : over && elsewhen
                  ? times.clock(match.scheduledAt)
                  : "Ended"
              : match.withdrawn
                ? "Withdrawn"
                : match.lapsed
                  ? "Result pending"
                  : !timed
                    ? ""
                    : elsewhen
                      ? times.clock(match.scheduledAt)
                      : soonSaid(match.scheduledAt, now)}
        </span>
        {yours && !wide ? <Yours /> : null}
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
              <small>{view.status}</small>
            ) : null}
          </div>
        ) : !a.id && !b.id ? (
          // Neither side is known yet: said once where both are the same, else a line to each.
          <div className="bx-rw-vs" data-open="">
            <span className="bx-rw-open">
              {(a.name === b.name ? [a] : [a, b]).map((side, i) => (
                <span key={i}>
                  <Disc side={side} size={20} />
                  {side.name}
                </span>
              ))}
            </span>
            {view.veiled && begun ? <Later id={match.id} /> : null}
          </div>
        ) : !wide && view.veiled && begun ? (
          // On a phone the two stand on a line each, whole, and the chip beside both.
          <div className="bx-rw-vs" data-two="">
            <span className="bx-rw-open">
              {[a, b].map((side, i) => (
                <span key={i} data-tbd={side.id ? undefined : ""}>
                  <Disc side={side} size={20} />
                  {side.name}
                </span>
              ))}
            </span>
            <Later id={match.id} />
          </div>
        ) : (
          <div className="bx-rw-vs">
            <Disc side={a} size={24} />
            <span
              data-lost={lost(0)}
              data-short={first.length < 9 ? "" : undefined}
              data-tbd={a.id ? undefined : ""}
            >
              {first}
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
            <span
              data-lost={lost(1)}
              data-short={second.length < 9 ? "" : undefined}
              data-tbd={b.id ? undefined : ""}
            >
              {second}
            </span>
            <Disc side={b} size={24} />
          </div>
        )}
        <Meta className="bx-rw-ev" facts={[field ? firstOf(known, placed) : "", ...sub]} />
      </div>
      <span className="bx-rw-end">{yours && wide ? <Yours /> : null}</span>
    </div>
  );
}
