import { ChevronLeft, ChevronRight } from "lucide-react";
import { type RefObject, type TouchEvent, useEffect, useRef } from "react";
import { DAY } from "@bearing/domain/days";
import { useWide } from "~/ui/wide";
import type { Times } from "~/view/time";

/** A swipe from side to side leafs, as in any calendar on a phone. */
export function useSwipe(leaf: (by: -1 | 1) => void) {
  const begun = useRef<{ x: number; y: number }>(undefined);
  return {
    onTouchStart: (e: TouchEvent) => {
      const at = e.touches[0]!;
      begun.current = { x: at.clientX, y: at.clientY };
    },
    onTouchEnd: (e: TouchEvent) => {
      const from = begun.current;
      const at = e.changedTouches[0]!;
      if (!from) return;
      const by = at.clientX - from.x;
      if (Math.abs(by) > 60 && Math.abs(by) > 2 * Math.abs(at.clientY - from.y))
        leaf(by < 0 ? 1 : -1);
    },
  };
}

/**
 * Seven days with today in the middle, three back and three on, so that the days to come are
 * always in sight; a week back or on shows the seven before or after. Days are counted from
 * today (`offset`). On a phone the two arrows stand beside the day's name and step a day; a
 * swipe across the days leafs a week.
 */
export function DayStrip({
  row,
  offset,
  keyAt,
  first,
  counts,
  now,
  times,
  onPick,
}: {
  row: RefObject<HTMLDivElement | null>;
  offset: number;
  keyAt: (offset: number) => string;
  /** The first day kept here: nothing is shown before it. */
  first: string;
  counts: { all: ReadonlyMap<string, number>; own: ReadonlyMap<string, number> };
  now: number;
  times: Times;
  onPick: (offset: number) => void;
}) {
  const wide = useWide();
  const start = -3 + 7 * Math.floor((offset + 3) / 7);
  // The strip names a month where one begins in it, and at its start where it holds two.
  const twoMonths = keyAt(start).slice(0, 7) !== keyAt(start + 6).slice(0, 7);
  const swipes = useSwipe((by) => onPick(offset + by * 7));

  // The chosen day stays in sight in the strip, which scrolls where it does not fit.
  useEffect(() => {
    const box = row.current;
    const on = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!box || !on || box.scrollWidth <= box.clientWidth) return;
    box.scrollTo({
      left: on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2,
      behavior: "smooth",
    });
  }, [row, offset, start]);

  return (
    <div className="bx-strip" {...swipes}>
      <button
        type="button"
        className="bx-wk"
        data-to="back"
        aria-label={wide ? "A week earlier" : "A day earlier"}
        disabled={keyAt(wide ? start : offset) <= first}
        onClick={() => onPick(offset - (wide ? 7 : 1))}
      >
        <ChevronLeft size={18} strokeWidth={2.4} aria-hidden />
      </button>
      <div className="bx-picks" role="group" aria-label="Day" ref={row}>
        {Array.from({ length: 7 }, (_, n) => start + n).map((i) => {
          const d = now + i * DAY;
          const k = keyAt(i);
          const n = counts.all.get(k) ?? 0;
          return (
            <button
              key={i}
              type="button"
              aria-pressed={i === offset}
              aria-label={`${times.date(d)}, ${n} ${n === 1 ? "match" : "matches"}`}
              onClick={() => onPick(i)}
            >
              <small>{i === 0 ? "Today" : times.weekday(d)}</small>
              <span className="bx-pnum">
                {times.dayOfMonth(d)}
                {k.endsWith("-01") || (i === start && twoMonths) ? (
                  <small>{times.month(d).slice(0, 3)}</small>
                ) : null}
              </span>
              {/* How many matches, said: lit where one of them is the viewer's. */}
              <span
                className="bx-pdots"
                data-k={counts.own.get(k) ? "mine" : undefined}
                aria-hidden
              >
                {n ? n : ""}
              </span>
            </button>
          );
        })}
      </div>
      <button
        type="button"
        className="bx-wk"
        data-to="on"
        aria-label={wide ? "A week later" : "A day later"}
        onClick={() => onPick(offset + (wide ? 7 : 1))}
      >
        <ChevronRight size={18} strokeWidth={2.4} aria-hidden />
      </button>
    </div>
  );
}
