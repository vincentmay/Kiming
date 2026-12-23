import type { Tournament } from "@bearing/domain";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { type CSSProperties, useMemo, useState } from "react";
import type { Board } from "~/view/board";
import { Link } from "@tanstack/react-router";
import { sideOf } from "~/view/side";
import { Disc } from "~/parts/marks/disc";
import { GameIcon } from "~/parts/marks/game";

const DAY = 24 * 60 * 60 * 1000;

/** The weeks opened in full: they are open still on the way back from an event. */
let FULL: ReadonlySet<string> = new Set();

/** What one day holds, for its place in the month. */
export interface DayFacts {
  /** How many matches. */
  n: number;
  /** Whom the viewer follows that plays that day. */
  own: string[];
  /** Whether a match of theirs is on it: of whom they follow, or of one of their games. */
  mine: boolean;
}

/**
 * An event, or a festival's sections taken as one, with the days it runs from and to. The list
 * comes in the order of what matters most: where a week has more than it has lines for, the
 * first ones are drawn.
 */
export interface EventSpan {
  t: Tournament;
  name: string;
  /** What tells it from another bar of the same name: "Blitz". */
  part?: string;
  /** Its name where a bar is a few letters wide: "IEM" for a week on a phone. */
  short: string;
  start: string;
  end: string;
  /** The viewer follows it. */
  own: boolean;
  /** A league of months: its match days in the weeks shown, in order. */
  days?: string[];
}

const noon = (key: string) => Date.parse(`${key}T12:00:00Z`);
const keyOf = (at: number) => new Date(at).toISOString().slice(0, 10);
/** The words of a name that fit in so many letters: "Rift" of "Rift Invitational" over two days. */
function fit(name: string, letters: number): string {
  let out = "";
  for (const word of name.split(" ")) {
    const next = out ? `${out} ${word}` : word;
    if (next.length > letters) break;
    out = next;
  }
  return out;
}

const daysFrom = (key: string, from: string) => Math.round((noon(key) - noon(from)) / DAY);

/** The day a week begins with where the viewer lives: 0 is Sunday, 1 Monday. */
export function weekStart(): number {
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
 * bar that goes on into the next week runs out to the row's edge. A week with more events than
 * lines says how many more at its end, which adds them in place. Each day says how many matches it
 * holds and shows the marks of whoever the viewer follows that plays.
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
  first: earliest,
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
  /** The first month there are matches of: nothing leads further back. */
  first: string;
}) {
  const first = useMemo(weekStart, []);
  // The weeks with every event asked for.
  const [full, setFull] = useState(FULL);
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
        <button
          type="button"
          aria-label="A month earlier"
          disabled={month <= earliest}
          onClick={() => onMonth(-1)}
        >
          <ChevronLeft size={18} strokeWidth={2.4} aria-hidden />
        </button>
        {/* The card's own title names the month; this says it to a reader as it changes. */}
        <span className="bx-only" aria-live="polite">
          {names.title.format(start)}
        </span>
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
          let left = 0;
          for (const span of spans) {
            const on = span.days?.filter((d) => d >= from && d <= to);
            const begins = on ? on[0] : span.start;
            const ends = on ? on.at(-1) : span.end;
            if (!begins || !ends || ends < from || begins > to) continue;
            const a = Math.max(0, daysFrom(begins, from));
            const b = Math.min(6, daysFrom(ends, from));
            const free = rows.findIndex((row) => row.every((x) => x.b < a || x.a > b));
            const at = free < 0 ? rows.length : free;
            if (at >= lanes && !full.has(from)) {
              left += 1;
              continue;
            }
            (rows[at] ??= []).push({ span, a, b });
          }
          return (
            <div
              key={from}
              className="bx-mon-wk"
              style={
                { "--lanes": rows.length + (left || rows.length > lanes ? 1 : 0) } as CSSProperties
              }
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
                    aria-label={`${names.full.format(noon(k))}, ${n || "no"} ${n === 1 ? "match" : "matches"}${n ? "" : " known"}`}
                    data-out={k.startsWith(month) ? undefined : ""}
                    data-today={k === today ? "" : undefined}
                    data-none={n ? undefined : ""}
                    onClick={() => onPick(k)}
                  >
                    <b>{Number(k.slice(8))}</b>
                    {/* How many matches, in words where there is room; on a phone the number
                        alone, in a plate, so that it is not read as another date. */}
                    {n ? (
                      <small data-k={f?.mine ? "mine" : undefined}>
                        {wide ? `${n} ${n === 1 ? "match" : "matches"}` : n}
                      </small>
                    ) : null}
                    {own.length ? (
                      <span className="bx-mon-own">
                        {own.slice(0, wide ? 3 : 1).map((id) => (
                          <Disc key={id} side={sideOf(board.atlas, id)} size={wide ? 22 : 16} />
                        ))}
                      </span>
                    ) : null}
                  </button>
                );
              })}
              {rows.flatMap((row, lane) =>
                row.map(({ span, a, b }) => {
                  // On a phone a day is too narrow to miss the bars that cross it: there they
                  // are drawings, and a press anywhere in the column opens the day.
                  const Bar = (wide ? Link : "span") as typeof Link;
                  return (
                    <Bar
                      key={span.t.id}
                      {...(wide
                        ? { to: "/tournament/$tournamentId", params: { tournamentId: span.t.id } }
                        : ({} as { to: string }))}
                      className="bx-mon-bar"
                      style={{ gridColumn: `${a + 1} / ${b + 2}`, gridRow: lane + 2 }}
                      data-own={span.own ? "" : undefined}
                      data-from={(span.days?.[0] ?? span.start) < from ? "" : undefined}
                      data-on={(span.days?.at(-1) ?? span.end) > to ? "" : undefined}
                      title={`${span.name}${span.part ? `: ${span.part}` : ""}, ${
                        span.start === span.end
                          ? names.short.format(noon(span.start))
                          : `${names.short.format(noon(span.start))} – ${names.short.format(noon(span.end))}`
                      }`}
                    >
                      <GameIcon game={span.t.discipline} size={11} />
                      {/* A phone's day is too narrow for a word: there an event of one day is its
                        game's mark, and a longer one as much of its short name as fits. */}
                      {wide ? (
                        <span>
                          {/* Over a day or two there is room for the short name alone. */}
                          {b - a < 2 && span.name.length > (b - a + 1) * 16
                            ? span.short
                            : span.name}
                          {span.part ? `: ${span.part.split(",")[0]}` : ""}
                        </span>
                      ) : (
                        <span>{b > a ? fit(span.short, (b - a + 1) * 8 - 4) : ""}</span>
                      )}
                    </Bar>
                  );
                }),
              )}
              {left || rows.length > lanes ? (
                <button
                  type="button"
                  className="bx-mon-more"
                  style={{ gridColumn: "1 / -1", gridRow: rows.length + 2 }}
                  aria-expanded={!left}
                  onClick={() => {
                    const next = new Set(full);
                    if (!next.delete(from)) next.add(from);
                    FULL = next;
                    setFull(next);
                  }}
                >
                  {left ? `Show ${left} more ${left === 1 ? "event" : "events"}` : "Show fewer"}
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
