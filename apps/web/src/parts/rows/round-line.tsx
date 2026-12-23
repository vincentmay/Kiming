import { ChevronDown, Rows3 } from "lucide-react";
import type { Atlas, Match } from "@bearing/domain";
import { fact, Meta } from "~/ui/facts";
import { useKept } from "~/ui/kept";
import { Ping } from "~/ui/ping";
import { useWide } from "~/ui/wide";
import type { Board } from "~/view/board";
import { type Listed, scoreLine } from "~/view/live";
import { heat } from "~/view/rounds";
import { plainName } from "~/view/side";
import { isStale } from "~/view/upcoming";
import { counted } from "~/view/words";
import { dayIn, MatchRow, Sign, soonSaid, Yours } from "./match-row";

/** The first few of a field, each with its place where the order is one. */
export function firstOf(names: string[], placed: boolean): string {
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
