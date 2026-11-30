import type { Tournament } from "@bearing/domain";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo } from "react";
import type { Board } from "./board";
import { sideOf } from "./model";
import { Disc, GameIcon } from "./ui";

const DAY = 24 * 60 * 60 * 1000;

/** What one day holds, for its place in the month. */
export interface DayFacts {
  /** How many matches. */
  n: number;
  /** Whom the viewer follows that plays that day. */
  own: string[];
  /** The events that play that day, the ones that matter most first. */
  events: { t: Tournament; name: string; own: boolean }[];
}

const noon = (key: string) => Date.parse(`${key}T12:00:00Z`);
const keyOf = (at: number) => new Date(at).toISOString().slice(0, 10);

/** The day a week begins with where the viewer lives: 0 is Sunday, 1 Monday. */
function weekStart(): number {
  try {
    const locale = new Intl.Locale(navigator.language) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    const first = (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay;
    return typeof first === "number" ? first % 7 : 1;
  } catch {
    return 1;
  }
}

/** How many small dots stand in a day for its number of matches: a busy day has three. */
const busy = (count: number) => (count === 0 ? 0 : count <= 2 ? 1 : count <= 6 ? 2 : 3);

/**
 * A month, a day to a cell, and in each cell what that day holds: how many matches, the events
 * that matter most, and the marks of whoever the viewer follows that plays. It is the answer to
 * "when is the final" and "what is on that weekend" at a glance, where a strip of days shows a
 * week. A press on a day picks it; the matches of the day picked stand under the card as ever.
 *
 * With room a cell names its events; on a phone it is the day's number over the same dots the
 * strip of days has, with the viewer's own in the accent.
 */
export function Month({
  board,
  month,
  chosen,
  today,
  facts,
  wide,
  onPick,
  onMonth,
}: {
  board: Board;
  /** The month shown: "2026-11". */
  month: string;
  /** The day picked, and today, as days' keys. */
  chosen: string;
  today: string;
  facts: Map<string, DayFacts>;
  wide: boolean;
  onPick: (key: string) => void;
  /** A month back (-1) or on (1). */
  onMonth: (by: number) => void;
}) {
  const first = useMemo(weekStart, []);
  const names = useMemo(() => {
    const day = new Intl.DateTimeFormat(undefined, { weekday: "short", timeZone: "UTC" });
    const title = new Intl.DateTimeFormat(undefined, {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
    const full = new Intl.DateTimeFormat(undefined, {
      weekday: "long",
      day: "numeric",
      month: "long",
      timeZone: "UTC",
    });
    return { day, title, full };
  }, []);
  // From the first day of the week the month begins in to the last of the week it ends in.
  const start = noon(`${month}-01`);
  const lead = (new Date(start).getUTCDay() - first + 7) % 7;
  const [y, m] = month.split("-").map(Number) as [number, number];
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = Math.ceil((lead + days) / 7) * 7;
  const keys = Array.from({ length: cells }, (_, i) => keyOf(start + (i - lead) * DAY));

  return (
    <div className="bx-mon">
      <div className="bx-mon-h">
        <button type="button" aria-label="A month earlier" onClick={() => onMonth(-1)}>
          <ChevronLeft size={18} strokeWidth={2.4} aria-hidden />
        </button>
        <b aria-live="polite">{names.title.format(start)}</b>
        <button type="button" aria-label="A month later" onClick={() => onMonth(1)}>
          <ChevronRight size={18} strokeWidth={2.4} aria-hidden />
        </button>
      </div>
      <div className="bx-mon-g" role="group" aria-label={names.title.format(start)}>
        {keys.slice(0, 7).map((k) => (
          <span key={k} className="bx-mon-w" aria-hidden>
            {names.day.format(noon(k))}
          </span>
        ))}
        {keys.map((k) => {
          const f = facts.get(k);
          const n = f?.n ?? 0;
          const dots = busy(n);
          const own = f?.own ?? [];
          return (
            <button
              key={k}
              type="button"
              className="bx-mon-d"
              aria-pressed={k === chosen}
              aria-label={`${names.full.format(noon(k))}, ${n} ${n === 1 ? "match" : "matches"}`}
              data-out={k.startsWith(month) ? undefined : ""}
              data-today={k === today ? "" : undefined}
              data-none={n ? undefined : ""}
              onClick={() => onPick(k)}
            >
              <span className="bx-mon-top">
                <b>{Number(k.slice(8))}</b>
                {wide ? (
                  <>
                    {own.slice(0, 3).map((id) => (
                      <Disc key={id} side={sideOf(board.atlas, id)} size={16} />
                    ))}
                    {n ? <small>{n}</small> : null}
                  </>
                ) : null}
              </span>
              {wide ? (
                (f?.events ?? []).slice(0, 2).map((e) => (
                  <span key={e.t.id} className="bx-mon-ev" data-own={e.own ? "" : undefined}>
                    <GameIcon game={e.t.discipline} size={11} />
                    <span>{e.name}</span>
                  </span>
                ))
              ) : (
                <span className="bx-pdots" aria-hidden>
                  {Array.from({ length: dots }, (_, j) => (
                    <i key={j} data-k={own.length && j === dots - 1 ? "mine" : undefined} />
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
