import { Link } from "@tanstack/react-router";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Fragment } from "react";
import type { Match } from "@bearing/domain";
import { noonOf } from "@bearing/domain/days";
import { MatchRow } from "~/parts/rows/match-row";
import { RoundLine } from "~/parts/rows/round-line";
import type { Board } from "~/view/board";
import { bundle, gather, type Listed } from "~/view/live";
import type { Day } from "./day";

/** How many lines of the viewer's own the list of what is ahead shows before more is asked for. */
const AHEAD = 30;

/** Everything of the viewer's from the chosen day on, day by day. */
export function Ahead({
  day,
  board,
  matches,
  longDay,
  more,
  onMore,
}: {
  day: Day;
  board: Board;
  matches: Match[];
  longDay: Intl.DateTimeFormat;
  /** How many times the list has been asked for more. */
  more: number;
  onMore: () => void;
}) {
  const { now, own, times } = day;
  // A round of many boards is one line, as on a day of its own.
  const lines = gather(matches, (m) => times.dayKey(m.scheduledAt)).flatMap(({ key, matches }) =>
    bundle(day.atlas, matches).map((item) => ({ key, item })),
  );
  const shown = AHEAD * (more + 1);
  const agenda = new Map<string, Listed[]>();
  for (const { key, item } of lines.slice(0, shown))
    agenda.set(key, [...(agenda.get(key) ?? []), item]);
  return (
    <>
      {[...agenda].map(([key, list]) => {
        const at = noonOf(key);
        const said = times.day(at, now);
        const near = /^(Today|Tomorrow|Yesterday)$/.test(said);
        return (
          <section key={key} className="bx-agd">
            <h2 className="bx-agd-h">
              <b>{near ? said : longDay.format(at)}</b>
              <span>
                {times.dayOfMonth(at)} {times.month(at)}
              </span>
            </h2>
            <div className="bx-rows">
              {list.map((item) => (
                // Everything here is followed: the heading says so, once (`mark`).
                <Fragment key={item.kind === "match" ? item.match.id : item.key}>
                  {item.kind === "match" ? (
                    <MatchRow
                      match={item.match}
                      board={board}
                      note={own.condition(item.match)}
                      mark={false}
                    />
                  ) : (
                    <RoundLine matches={item.matches} board={board} mark={false} />
                  )}
                </Fragment>
              ))}
            </div>
          </section>
        );
      })}
      {lines.length > shown ? (
        <button type="button" className="bx-e-all" onClick={onMore}>
          Show more
          <ChevronDown size={16} aria-hidden />
        </button>
      ) : null}
    </>
  );
}

/** Where there is nothing of the viewer's ahead: the way back to today, or to following someone. */
export function NothingAhead({ follows, onToday }: { follows: boolean; onToday?: () => void }) {
  return (
    <div className="bx-none">
      <p>
        {follows ? "Nothing you follow is scheduled from this day on." : "You follow no one yet."}
      </p>
      {!follows ? (
        <Link to="/following" className="bx-btn" data-k="quiet">
          Follow a team or a player
          <ChevronRight size={16} strokeWidth={2.4} aria-hidden />
        </Link>
      ) : onToday ? (
        <button type="button" className="bx-btn" data-k="quiet" onClick={onToday}>
          Today
        </button>
      ) : null}
    </div>
  );
}
