import { type KeyboardEvent, type PointerEvent, useId, useMemo, useRef, useState } from "react";
import type { HistoryPoint, TeamPeak } from "../lib/rating-history";
import { Segmented } from "./ui";

/**
 * A team's Kiming rating over its whole history (RATINGS-V2.md §9.3): the rating as it was
 * shown then, with the stretch it may be off as a band, every year from its first series. A
 * stretch without results is drawn dashed. The best year (its peak, as known now) is a soft
 * column behind the line. What is pointed at, touched or reached by keyboard is read out above:
 * the day, the rating, and its two parts.
 */

const DAY = 24 * 60 * 60 * 1000;
const YEAR = 365.25 * DAY;
/** Points further apart than this are a stretch without results. */
const GAP = 15 * DAY;
/** Points drawn at most: a long history is thinned to about one a week. */
const MOST = 520;

type Span = "1y" | "5y" | "all";

const DAY_FMT = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const MONTH_FMT = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  timeZone: "UTC",
});

/** A long history thinned to about `most` points, keeping each bucket's last. */
function thin(points: readonly HistoryPoint[], most: number): HistoryPoint[] {
  if (points.length <= most) return [...points];
  const from = points[0]!.at;
  const step = (points.at(-1)!.at - from) / most;
  const out: HistoryPoint[] = [];
  let bucket = -1;
  for (const p of points) {
    const b = Math.floor((p.at - from) / step);
    if (b !== bucket || p === points.at(-1)) out.push(p);
    else out[out.length - 1] = p;
    bucket = b;
  }
  return out;
}

/** Round figures across `lo` to `hi`, about three of them. */
function ticks(lo: number, hi: number): number[] {
  const span = hi - lo;
  const step = span > 600 ? 200 : span > 240 ? 100 : span > 100 ? 50 : 25;
  const out: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) out.push(t);
  return out;
}

export function RatingChart({
  points: all,
  peak,
  now,
}: {
  points: readonly HistoryPoint[];
  peak?: TeamPeak;
  now: number;
}) {
  const years = all.length ? (now - all[0]!.at) / YEAR : 0;
  const spans: { value: Span; label: string }[] = [
    { value: "1y", label: "1 year" },
    ...(years > 2 ? [{ value: "5y" as const, label: "5 years" }] : []),
    { value: "all", label: years > 1 ? `All ${Math.ceil(years)}` : "All" },
  ];
  const [span, setSpan] = useState<Span>("all");
  const shown = useMemo(() => {
    const from = span === "1y" ? now - YEAR : span === "5y" ? now - 5 * YEAR : -Infinity;
    return thin(
      all.filter((p) => p.at >= from),
      MOST,
    );
  }, [all, span, now]);
  const [at, setAt] = useState<number | undefined>(undefined);
  const box = useRef<SVGSVGElement>(null);
  const clip = useId();
  if (shown.length < 2) return null;

  const w = 640;
  const h = 180;
  const t0 = shown[0]!.at;
  const t1 = Math.max(shown.at(-1)!.at, t0 + DAY);
  const lo = Math.min(...shown.map((p) => p.rating - p.deviation));
  const hi = Math.max(...shown.map((p) => p.rating + p.deviation));
  const pad = Math.max(12, (hi - lo) * 0.08);
  const yLo = lo - pad;
  const yHi = hi + pad;
  const x = (t: number) => ((t - t0) / (t1 - t0)) * w;
  const y = (v: number) => h - ((v - yLo) / (yHi - yLo)) * h;

  // The line in runs: a stretch without results breaks it, and is drawn dashed.
  const runs: HistoryPoint[][] = [];
  const gaps: [HistoryPoint, HistoryPoint][] = [];
  for (const [i, p] of shown.entries()) {
    const prev = shown[i - 1];
    if (!prev || p.at - prev.at > GAP) {
      if (prev) gaps.push([prev, p]);
      runs.push([p]);
    } else runs.at(-1)!.push(p);
  }
  const path = (list: HistoryPoint[], v: (p: HistoryPoint) => number) =>
    list.map((p) => `${x(p.at).toFixed(1)},${y(v(p)).toFixed(1)}`).join(" ");
  const band = (list: HistoryPoint[]) =>
    `${path(list, (p) => p.rating + p.deviation)} ${path([...list].reverse(), (p) => p.rating - p.deviation)}`;

  // Year marks, or months where the span is short.
  const marks: { at: number; label: string }[] = [];
  const first = new Date(t0);
  if (t1 - t0 > 2 * YEAR) {
    const every = t1 - t0 > 8 * YEAR ? 2 : 1;
    for (let yr = first.getUTCFullYear() + 1; Date.UTC(yr, 0, 1) < t1; yr++)
      if (yr % every === 0) marks.push({ at: Date.UTC(yr, 0, 1), label: String(yr) });
  } else {
    const every = t1 - t0 > YEAR ? 3 : 2;
    for (let m = first.getUTCMonth() + 1, yr = first.getUTCFullYear(); ; m++) {
      const t = Date.UTC(yr, m, 1);
      if (t >= t1) break;
      const month = new Date(t).getUTCMonth();
      if (month % every === 0)
        marks.push({
          at: t,
          label: month === 0 ? String(new Date(t).getUTCFullYear()) : MONTH_FMT.format(t),
        });
    }
  }
  const levels = ticks(yLo, yHi);

  const index = at ?? shown.length - 1;
  const cur = shown[Math.min(index, shown.length - 1)]!;
  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect || !rect.width) return;
    const t = t0 + ((event.clientX - rect.left) / rect.width) * (t1 - t0);
    let best = 0;
    for (let i = 1; i < shown.length; i++)
      if (Math.abs(shown[i]!.at - t) < Math.abs(shown[best]!.at - t)) best = i;
    setAt(best);
  };
  const key = (event: KeyboardEvent) => {
    const step = event.shiftKey ? 10 : 1;
    if (event.key === "ArrowLeft") setAt(Math.max(0, index - step));
    else if (event.key === "ArrowRight") setAt(Math.min(shown.length - 1, index + step));
    else if (event.key === "Home") setAt(0);
    else if (event.key === "End") setAt(shown.length - 1);
    else return;
    event.preventDefault();
  };
  const change = shown.at(-1)!.rating - shown[0]!.rating;

  return (
    <figure className="bx-rc">
      <div className="bx-rc-top">
        <p className="bx-rc-read" aria-live="polite">
          <span>{DAY_FMT.format(cur.at)}</span>
          <b>{cur.rating}</b>
          <small>±{cur.deviation}</small>
          {cur.smoother !== undefined ? (
            <span className="bx-rc-parts">
              <span>
                Teams <b>{cur.smoother}</b>
              </span>
              {cur.elo !== undefined ? (
                <span>
                  Players <b>{cur.elo}</b>
                </span>
              ) : null}
            </span>
          ) : null}
        </p>
        {spans.length > 1 ? (
          <Segmented
            label="How far back"
            options={spans}
            value={spans.some((s) => s.value === span) ? span : "all"}
            onChange={(value) => {
              setSpan(value);
              setAt(undefined);
            }}
          />
        ) : null}
      </div>
      <div className="bx-rc-plot">
        <svg
          ref={box}
          viewBox={`0 0 ${w} ${h}`}
          preserveAspectRatio="none"
          role="img"
          tabIndex={0}
          aria-label={`Rating from ${shown[0]!.rating} on ${DAY_FMT.format(t0)} to ${shown.at(-1)!.rating} on ${DAY_FMT.format(shown.at(-1)!.at)}`}
          onPointerMove={pick}
          onPointerDown={pick}
          onPointerLeave={(event) => event.pointerType === "mouse" && setAt(undefined)}
          onKeyDown={key}
        >
          <clipPath id={clip}>
            <rect width={w} height={h} />
          </clipPath>
          <g clipPath={`url(#${clip})`}>
            {levels.map((v) => (
              <line key={v} x1={0} x2={w} y1={y(v)} y2={y(v)} className="bx-rc-grid" />
            ))}
            {peak && peak.to >= t0 && peak.from <= t1 ? (
              <rect
                className="bx-rc-peak"
                x={x(Math.max(t0, peak.from))}
                width={Math.max(2, x(Math.min(t1, peak.to)) - x(Math.max(t0, peak.from)))}
                y={0}
                height={h}
              />
            ) : null}
            {runs.map((run) => (
              <polygon key={run[0]!.at} points={band(run)} className="bx-rc-band" />
            ))}
            {gaps.map(([a, b]) => (
              <line
                key={a.at}
                x1={x(a.at)}
                y1={y(a.rating)}
                x2={x(b.at)}
                y2={y(b.rating)}
                className="bx-rc-gap"
              />
            ))}
            {runs.map((run) =>
              run.length > 1 ? (
                <polyline
                  key={run[0]!.at}
                  points={path(run, (p) => p.rating)}
                  className="bx-rc-line"
                />
              ) : null,
            )}
            <line x1={x(cur.at)} x2={x(cur.at)} y1={0} y2={h} className="bx-rc-rule" />
          </g>
        </svg>
        {/* Dots and labels outside the stretched drawing, so that they keep their shape. */}
        <i
          className="bx-rc-dot"
          style={{ left: `${(x(cur.at) / w) * 100}%`, top: `${(y(cur.rating) / h) * 100}%` }}
        />
        {levels.map((v) => (
          <span key={v} className="bx-rc-level" style={{ top: `${(y(v) / h) * 100}%` }}>
            {v}
          </span>
        ))}
      </div>
      <div className="bx-rc-axis" aria-hidden>
        {marks.map((m) => (
          <span key={m.at} style={{ left: `${(x(m.at) / w) * 100}%` }}>
            {m.label}
          </span>
        ))}
      </div>
      <figcaption className="bx-rc-cap">
        <span>{DAY_FMT.format(t0)}</span>
        <b data-up={change > 0 ? "" : undefined}>
          {change > 0 ? `+${change}` : change < 0 ? `−${-change}` : "±0"}
        </b>
      </figcaption>
    </figure>
  );
}
