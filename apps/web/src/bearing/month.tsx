import type { Tournament } from "@bearing/domain";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { type CSSProperties, useMemo } from "react";
import type { Board } from "./board";
import { Link } from "@tanstack/react-router";
import { sideOf } from "./model";
import { Disc, GameIcon } from "./ui";

const DAY = 24 * 60 * 60 * 1000;

/** What one day holds, for its place in the month. */
export interface DayFacts {
  /** How many matches. */
  n: number;
  /** Whom the viewer follows that plays that day. */
  own: string[];
}

/**
 * An event, or a festival's sections taken as one, with the days it runs from and to. The list
 * comes in the order of what matters most: where a week has more than it has lines for, the
 * first ones are drawn.
 */
export interface EventSpan {
  t: Tournament;
  name: string;
  start: string;
  end: string;
  /** The viewer follows it. */
  own: boolean;
}

const noon = (key: string) => Date.parse(`${key}T12:00:00Z`);
const keyOf = (at: number) => new Date(at).toISOString().slice(0, 10);
const daysFrom = (key: string, from: string) => Math.round((noon(key) - noon(from)) / DAY);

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

/**
 * A month, a week to a row. An event that runs over several days is one bar over those days,
 * as a calendar draws anything that lasts: where it begins and ends is read off the bar, and a
 * bar that goes on into the next week runs out to the row's edge. Each day says how many
 * matches it holds and shows the marks of whoever the viewer follows that plays.
 *
 * It answers "when is the final" and "what is on that weekend" at a glance, where a strip of
 * days shows a week. A press on a day picks it, and its matches stand under the card as ever;
 * a press on a bar leads to the event.
 */
export function Month({
  board,
  month,
  chosen,
  today,
  facts,
  spans,
  lanes,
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
  spans: EventSpan[];
  /** How many events a week has lines for. */
  lanes: number;
  wide: boolean;
  onPick: (key: string) => void;
  /** A month back (-1) or on (1). */
  onMonth: (by: number) => void;
}) {
  const first = useMemo(weekStart, []);
  const names = useMemo(() => {
    const zone = { timeZone: "UTC" } as const;
    return {
      day: new Intl.DateTimeFormat(undefined, { weekday: "short", ...zone }),
      title: new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric", ...zone }),
      full: new Intl.DateTimeFormat(undefined, {
        weekday: "long",
        day: "numeric",
        month: "long",
        ...zone,
      }),
      short: new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", ...zone }),
    };
  }, []);
  // From the first day of the week the month begins in to the last of the week it ends in.
  const start = noon(`${month}-01`);
  const lead = (new Date(start).getUTCDay() - first + 7) % 7;
  const [y, m] = month.split("-").map(Number) as [number, number];
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const count = Math.ceil((lead + days) / 7);
  const weeks = Array.from({ length: count }, (_, w) =>
    Array.from({ length: 7 }, (_, i) => keyOf(start + (w * 7 + i - lead) * DAY)),
  );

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
        <div className="bx-mon-wk" data-k="names" aria-hidden>
          {weeks[0]!.map((k) => (
            <span key={k}>{names.day.format(noon(k))}</span>
          ))}
        </div>
        {weeks.map((week) => {
          const from = week[0]!;
          const to = week[6]!;
          // Each event on the first line that is free over its days; what finds none is left
          // to the day's own list.
          const rows: { span: EventSpan; a: number; b: number }[][] = [];
          for (const span of spans) {
            if (span.end < from || span.start > to) continue;
            const a = Math.max(0, daysFrom(span.start, from));
            const b = Math.min(6, daysFrom(span.end, from));
            const free = rows.findIndex((row) => row.every((x) => x.b < a || x.a > b));
            const at = free < 0 ? rows.length : free;
            if (at >= lanes) continue;
            (rows[at] ??= []).push({ span, a, b });
          }
          return (
            <div
              key={from}
              className="bx-mon-wk"
              style={{ "--lanes": rows.length } as CSSProperties}
            >
              {week.map((k, i) => {
                const f = facts.get(k);
                const n = f?.n ?? 0;
                const own = f?.own ?? [];
                return (
                  <button
                    key={k}
                    type="button"
                    className="bx-mon-d"
                    style={{ gridColumn: i + 1 }}
                    aria-pressed={k === chosen}
                    aria-label={`${names.full.format(noon(k))}, ${n} ${n === 1 ? "match" : "matches"}`}
                    data-out={k.startsWith(month) ? undefined : ""}
                    data-today={k === today ? "" : undefined}
                    data-none={n ? undefined : ""}
                    onClick={() => onPick(k)}
                  >
                    <b>{Number(k.slice(8))}</b>
                    {wide ? (
                      <>
                        {own.slice(0, 3).map((id) => (
                          <Disc key={id} side={sideOf(board.atlas, id)} size={16} />
                        ))}
                        {n ? <small>{n}</small> : null}
                      </>
                    ) : own.length ? (
                      <i className="bx-mon-mine" aria-hidden />
                    ) : null}
                  </button>
                );
              })}
              {rows.flatMap((row, lane) =>
                row.map(({ span, a, b }) => (
                  <Link
                    key={span.t.id}
                    to="/tournament/$tournamentId"
                    params={{ tournamentId: span.t.id }}
                    className="bx-mon-bar"
                    style={{ gridColumn: `${a + 1} / ${b + 2}`, gridRow: lane + 2 }}
                    data-own={span.own ? "" : undefined}
                    data-from={span.start < from ? "" : undefined}
                    data-on={span.end > to ? "" : undefined}
                    title={`${span.name}, ${
                      span.start === span.end
                        ? names.short.format(noon(span.start))
                        : `${names.short.format(noon(span.start))} – ${names.short.format(noon(span.end))}`
                    }`}
                  >
                    <GameIcon game={span.t.discipline} size={11} />
                    <span>{span.name}</span>
                  </Link>
                )),
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
