import { type Atlas, type Match, winnerOf } from "@bearing/domain";
import { Link, useLocation, useRouter } from "@tanstack/react-router";
import { ChevronDown, Rows3, Users } from "lucide-react";
import { type CSSProperties, type ReactNode, useCallback, useReducer, useState } from "react";
import { type Listed, type Upcoming, scoreLine } from "~/view/live";
import { type Board, useWide } from "~/view/board";
import { plainName, type SideView } from "~/view/side";
import { heat } from "~/view/rounds";
import type { Times } from "~/view/time";
import { until } from "~/view/time";
import { Disc } from "~/parts/marks/disc";
import { Later, revealed } from "~/parts/score/score";
import { fact, Meta } from "~/ui/facts";
import { Ping } from "~/ui/ping";
import { Tick } from "~/ui/tick";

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

/** How far ahead a start is also told as "in 5 h": today's and tomorrow's. Further off, the day says it. */
const NEAR = 36 * 60 * 60 * 1000;

/** "in 20 min" under a time that is near; nothing where the day over the list says when. */
function soonSaid(at: string, now: number): string {
  return Math.abs(Date.parse(at) - now) <= NEAR ? until(at, now, true) : "";
}

/**
 * What the viewer follows, said as a state in a word. A star here read as a button to press,
 * and stars are kept for where they are one.
 */
function Yours() {
  return <small className="bx-rw-own">Following</small>;
}

/**
 * Keys kept for as long as the browser's tab is, a reload included: what the viewer opened in a
 * list. Where the browser keeps nothing, for as long as the app is.
 */
export function tabSet(name: string): Set<string> {
  const read = (): string[] => {
    try {
      const kept: unknown = JSON.parse(sessionStorage.getItem(name) ?? "[]");
      return Array.isArray(kept) ? kept.filter((k) => typeof k === "string") : [];
    } catch {
      return [];
    }
  };
  const set = new Set(read());
  const write = () => {
    try {
      // The latest hundred: more is not come back to.
      sessionStorage.setItem(name, JSON.stringify([...set].slice(-100)));
    } catch {
      // Kept in memory all the same.
    }
  };
  const [add, remove] = [set.add.bind(set), set.delete.bind(set)];
  set.add = (key) => {
    add(key);
    write();
    return set;
  };
  set.delete = (key) => {
    const had = remove(key);
    write();
    return had;
  };
  return set;
}

/** Rounds and events the viewer opened in a list: still open when they come back to it. */
const OPENED = tabSet("kiming.opened.v1");

/** Whether something in a list is open, remembered for as long as the tab is. */
export function useKept(key: string): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => OPENED.has(key));
  return [
    open,
    (to) => {
      if (to) OPENED.add(key);
      else OPENED.delete(key);
      setOpen(to);
    },
  ];
}

const KEPT = new Map<string, unknown>();

/** A choice made in a list (which row is open), remembered for as long as the app is. */
export function useKeptValue<T>(key: string, first: () => T): [T, (next: T) => void] {
  const [value, setValue] = useState(() => (KEPT.has(key) ? (KEPT.get(key) as T) : first()));
  return [
    value,
    (next) => {
      KEPT.set(key, next);
      setValue(next);
    },
  ];
}

/** The same for a fold of a page ("Show all 24"), remembered per address. */
export function useFold(name: string): [boolean, (open: boolean) => void] {
  const path = useLocation({ select: (at) => at.pathname });
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const key = `${path}#${name}`;
  return [
    OPENED.has(key),
    (to) => {
      if (to) OPENED.add(key);
      else OPENED.delete(key);
      redraw();
    },
  ];
}

/** The figures of a whole series together, not of one game: kept in the address as well. */
export function useWhole(): [boolean, (on: boolean) => void] {
  const path = useLocation({ select: (at) => at.pathname });
  const [asked, keep] = useInAddress("whole");
  useState(() => asked && OPENED.add(`${path}#whole`));
  const [open, fold] = useFold("whole");
  return [
    open,
    (on) => {
      fold(on);
      keep(on ? 1 : undefined);
    },
  ];
}

/**
 * A row of picks that scrolls where it does not fit: the chosen one is brought into its middle,
 * when the page opens and whenever the choice (`chosen`) or the order of the row changes.
 */
export function usePickInSight(chosen: string, order = ""): (row: HTMLElement | null) => void {
  return useCallback(
    (row) => {
      const show = () => {
        const on = row?.querySelector<HTMLElement>("[aria-current], [aria-pressed='true']");
        if (!chosen || !row || !on || row.scrollWidth <= row.clientWidth) return;
        const at = on.getBoundingClientRect().left - row.getBoundingClientRect().left;
        row.scrollLeft += at - (row.clientWidth - on.offsetWidth) / 2;
      };
      show();
      // The names take their real width only once the font is here.
      if (row && document.fonts.status !== "loaded") void document.fonts.ready.then(show);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chosen, order],
  );
}

/**
 * A number a page is on (the game of a series, the move of a game), kept in its address, so that
 * coming back or loading it again finds it as it was left. It makes no step in the history.
 * Away from the page of its own (`on`), as in multi-view, it is only remembered.
 */
export function useInAddress(
  name: "game" | "ply" | "whole" | "turn",
  on: RegExp = /^\/(match|game)\//,
): [number | undefined, (to: number | undefined, also?: { whole?: undefined }) => void] {
  const router = useRouter();
  const [value, setValue] = useState(() => {
    const at = (router.state.location.search as Record<string, unknown>)[name];
    return typeof at === "number" ? at : undefined;
  });
  return [
    value,
    (to, also) => {
      setValue(to);
      const { pathname, search } = router.state.location;
      const had = search as Record<string, unknown>;
      if (!on.test(pathname) || (had[name] === to && !(also && "whole" in had))) return;
      void router.navigate({
        to: ".",
        search: { ...had, [name]: to, ...also } as never,
        replace: true,
        resetScroll: false,
      });
    },
  ];
}

/** Whole numbers of an address, by name; anything else in it is left out. */
export function numbersIn<K extends string>(...names: K[]) {
  return (search: Record<string, unknown>): { [k in K]?: number } =>
    Object.fromEntries(
      names.flatMap((n) => {
        const v = Number(search[n]);
        return search[n] !== undefined && Number.isInteger(v) && v >= 0 ? [[n, v]] : [];
      }),
    ) as { [k in K]?: number };
}

/** A match still "to come" long after its time: its source never said how it ended. */
export function isStale(m: Match, now: number): boolean {
  return (
    m.status === "scheduled" &&
    (!!m.lapsed || !!m.withdrawn || now - Date.parse(m.scheduledAt) > 12 * 60 * 60 * 1000)
  );
}

export const counted = (n: number, one: string) =>
  `${n} ${one}${n === 1 ? "" : one === "match" ? "es" : "s"}`;

/** A plain disc with a sign in it, where there is no team to show: a field, a whole round. */
function Sign({ children }: { children: ReactNode }) {
  return (
    <span className="bx-disc bx-disc-plain" style={{ "--s": "24px" } as CSSProperties} aria-hidden>
      {children}
    </span>
  );
}

/** A day in a list's first column: "Wed 18" within the week or the month, else "18 Nov". */
function dayIn(times: Times, at: string, now: number): string {
  const near =
    Math.abs(Date.parse(at) - now) < 6 * 24 * 60 * 60 * 1000 ||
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
  const detail = told.charAt(0).toUpperCase() + told.slice(1);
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
  const soon = !live && !done && !match.withdrawn && left <= 3_600_000 && left > -900_000;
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

/** The first few of a field, each with its place where the order is one. */
function firstOf(names: string[], placed: boolean): string {
  return names
    .slice(0, 4)
    .map((n, i) => (placed ? `${i + 1} ${n}` : n))
    .join(", ");
}

/**
 * Who plays whom in a round, and how the games that are over ended: its first three boards. While
 * it is on, the ones being played come first and the finished ones last.
 */
const turn = (m: Match) => ({ live: 0, scheduled: 1, finished: 2 })[m.status] ?? 1;
export function pairingsOf(atlas: Atlas, matches: Match[], over: boolean): string {
  const all = matches
    .filter((m) => m.sides.length === 2 && m.sides.every((s) => s.competitorId))
    .sort((x, y) => (over ? 0 : turn(x) - turn(y)))
    .map((m) => {
      const [a, b] = m.sides.map((s) => plainName(atlas, s.competitorId));
      // The score stays on one line, whatever the width (a word joiner on both sides of its dash).
      const score = scoreLine(m).replace("–", "\u2060–\u2060");
      return `${a} ${m.status === "finished" && !m.veiled ? score : "vs"} ${b}`;
    });
  return all.slice(0, 3).join(", ") + (all.length > 3 ? ` and ${matches.length - 3} more` : "");
}

/** A whole round of an event on one row: how many games, and how many are being played. */
export function RoundLine({
  matches,
  board,
  inEvent,
  day = false,
  mark = true,
  name,
}: {
  /** What the line is called where it is not a whole round: "Week 3" of a long one. */
  name?: string;
  /** Whether to mark the viewer's own; off in a list that holds nothing else. */
  mark?: boolean;
  matches: Match[];
  board: Board;
  /** Shown under its event's name, which then is not said again. */
  inEvent?: boolean;
  /** Say which day it is on, for lists that span several. */
  day?: boolean;
}) {
  const first = matches[0]!;
  const wide = useWide();
  const { atlas, times } = board;
  const tournament = atlas.tournamentOf(first);
  // Heats of one round are named one by one ("Quarterfinal A"): together they are the round.
  const round =
    name ??
    (new Set(matches.map((m) => heat(atlas, m))).size > 1
      ? (atlas.roundOf(first)?.name ?? heat(atlas, first))
      : heat(atlas, first));
  const live = matches.filter((m) => m.status === "live").length;
  const done = matches.filter((m) => m.status === "finished").length;
  const key = matches[0]!.id;
  const [open, setOpen] = useKept(key);
  const elsewhen = day && times.dayKey(first.scheduledAt) !== times.dayKey(board.now);
  // A game its source never closed does not keep a round of last week "under way".
  const over = !live && matches.every((m) => m.status === "finished" || isStale(m, board.now));
  const games = counted(matches.length, tournament.discipline === "chess" ? "game" : "match");
  const state =
    live === matches.length
      ? `${games} being played`
      : live
        ? `${games}, ${live} being played`
        : over
          ? `${games} played`
          : done
            ? `${games}, ${done} played`
            : games;
  // Matches one after the other: from when to when they begin.
  const last = matches.reduce((at, m) => (m.scheduledAt > at ? m.scheduledAt : at), "");
  const span =
    Date.parse(last) - Date.parse(first.scheduledAt) >= 30 * 60 * 1000
      ? times.dayKey(last) === times.dayKey(first.scheduledAt)
        ? `${times.clock(first.scheduledAt)} to ${times.clock(last)}`
        : `until ${dayIn(times, last, board.now)}`
      : "";
  const days = !!last && times.dayKey(last) !== times.dayKey(first.scheduledAt);
  // A phone has no room for the hours beside the count, and the round opens onto each of them.
  // That it took days is said there too: the time on the left is only its first.
  const hours = wide || days ? span : "";
  const pairs = pairingsOf(atlas, matches, over);
  return (
    <>
      <div
        className="bx-rw"
        data-s={live ? "live" : over ? "done" : "next"}
        data-open={open ? "" : undefined}
      >
        {/* The round opens where it stands: its games, each with its score and its own page. */}
        <button
          type="button"
          className="bx-rw-go"
          aria-expanded={open}
          aria-label={`${inEvent ? "" : `${tournament.name}, `}${round}, ${state}`}
          onClick={() => setOpen(!open)}
        />
        <div className="bx-rw-t">
          <b>
            {live ? <Ping /> : null}
            {live
              ? "Live"
              : elsewhen
                ? dayIn(times, first.scheduledAt, board.now)
                : times.clock(first.scheduledAt)}
          </b>
          <span>
            {live
              ? `since ${times.clock(first.scheduledAt)}`
              : over
                ? "Ended"
                : elsewhen
                  ? times.clock(first.scheduledAt)
                  : // Begun and not over, with no game being played right now: a short word, not
                    // a time ago that runs into the line beside it.
                    Date.parse(first.scheduledAt) <= board.now
                    ? "Under way"
                    : soonSaid(first.scheduledAt, board.now)}
          </span>
        </div>
        {/* On a phone a round's event, its number and how it stands take a second line rather than
            being cut: nothing else on the row says them. */}
        <div data-wrap="">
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
                ? [state, hours]
                : [fact.tag(atlas.discipline(tournament.discipline).short), round, state, hours]
            }
          />
          {pairs && !open ? <small className="bx-rw-pairs">{pairs}</small> : null}
        </div>
        <span className="bx-rw-end">
          {mark && matches.some((m) => atlas.isFollowed(m)) ? <Yours /> : null}
          <ChevronDown size={18} strokeWidth={2.4} className="bx-rw-chev" aria-hidden />
        </span>
      </div>
      {open ? (
        <div className="bx-rw-round">
          {matches.map((m) => (
            <MatchRow
              key={m.id}
              match={m}
              board={board}
              inEvent
              // A week of a long round is headed by its number: the round's own name says nothing.
              above={name ? [round, heat(atlas, m)] : [round]}
              // Games of several days say the day of each, and games of one the hour that differs.
              day={days}
              over={over}
              timed={days || m.scheduledAt !== first.scheduledAt}
            />
          ))}
        </div>
      ) : null}
    </>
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
