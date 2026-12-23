import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { longDay } from "~/view/history-days";
import { half, type Met } from "./meetings";
import type { Subject } from "./subject";

/**
 * The point of a drawing that is pointed at, touched, or reached with the arrow keys: its index,
 * and what the drawing needs to follow. `height` counts where points stand over one another.
 */
function usePointed(points: { x: number; y?: number }[]) {
  const [at, setAt] = useState<number | undefined>();
  const near = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const [x, y] = [event.clientX - box.left, event.clientY - box.top];
    const off = (p: { x: number; y?: number }) =>
      Math.hypot(p.x - x, p.y === undefined ? 0 : (p.y - y) / 2);
    let best = 0;
    for (let i = 1; i < points.length; i++) if (off(points[i]!) < off(points[best]!)) best = i;
    setAt(best);
  };
  return {
    at: at !== undefined && at < points.length ? at : undefined,
    follow: {
      tabIndex: 0,
      onPointerMove: near,
      onPointerDown: near,
      onPointerLeave: (event: PointerEvent) => event.pointerType === "mouse" && setAt(undefined),
      onBlur: () => setAt(undefined),
      onKeyDown: (event: KeyboardEvent) => {
        const to = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (!to) return;
        event.preventDefault();
        setAt((i) =>
          Math.min(points.length - 1, Math.max(0, i === undefined ? points.length - 1 : i + to)),
        );
      },
    },
  };
}

/** What the point says, over the drawing: the day, then each side's figure in its colour. */
function Tip({ at, children }: { at: number; children: ReactNode }) {
  return (
    <span className="bx-cmp-tip" style={{ "--at": at } as CSSProperties} role="status">
      {children}
    </span>
  );
}

/** The width an element is drawn at, kept as it changes. */
function useWidth(): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const seen = new ResizeObserver(() => setWidth(el.clientWidth));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return [ref, width];
}

/**
 * Every meeting on a line through the years: the first's wins above it, the second's below, a
 * draw on it. Where results are hidden, only when they met.
 */
export function Timeline({
  met,
  hide,
  now,
  A,
  B,
}: {
  met: Met[];
  hide: boolean;
  now: number;
  A: Subject;
  B: Subject;
}) {
  const [ref, width] = useWidth();
  const H = 132;
  const mid = 60;
  const r = 5.5;
  const left = 12;
  const right = 12;
  const first = Date.parse(`${met.at(-1)!.at.slice(0, 4)}-01-01T00:00:00Z`);
  const last = Math.max(now, Date.parse(met[0]!.at));
  const x = (t: number) =>
    left + ((t - first) / Math.max(1, last - first)) * (width - left - right);
  // Dots that would lie on one another climb away from the line.
  const placed: { cx: number; cy: number; s: "a" | "b" | "d"; m: Met }[] = [];
  const reach = { a: [] as number[], b: [] as number[], d: [] as number[] };
  for (const m of [...met].reverse()) {
    const s = hide || m.winner === undefined ? "d" : m.winner === 0 ? "a" : "b";
    const cx = x(Date.parse(m.at));
    const lane = reach[s];
    let level = lane.findIndex((end) => cx - end >= r * 2 + 1);
    if (level < 0) level = lane.length;
    if (level > 3) level = 3;
    lane[level] = cx;
    const step = level * (r * 2 + 1.5);
    const cy =
      s === "a"
        ? mid - 14 - step
        : s === "b"
          ? mid + 14 + step
          : mid - (s === "d" && hide ? 0 : 0) - step;
    placed.push({ cx, cy, s, m });
  }
  const { at, follow } = usePointed(placed.map((p) => ({ x: p.cx, y: p.cy })));
  const told = at === undefined ? undefined : placed[at]!;
  const years: number[] = [];
  for (let y = new Date(first).getUTCFullYear(); y <= new Date(last).getUTCFullYear(); y++)
    years.push(y);
  const yearX = (y: number) => x(Date.parse(`${y}-01-01T00:00:00Z`));
  const gap = years.length > 1 ? yearX(years[1]!) - yearX(years[0]!) : width;
  const every = Math.max(1, Math.ceil(40 / Math.max(1, gap)));
  return (
    <div ref={ref} className="bx-cmp-tl">
      {width ? (
        <svg
          width={width}
          height={H}
          viewBox={`0 0 ${width} ${H}`}
          role="img"
          aria-label="Meetings over the years"
          {...follow}
        >
          <line x1={left} x2={width - right} y1={mid} y2={mid} className="bx-cmp-axis" />
          {years.map((y, i) => (
            <g key={y}>
              <line x1={yearX(y)} x2={yearX(y)} y1={mid - 4} y2={mid + 4} className="bx-cmp-axis" />
              {i % every === 0 ? (
                <text
                  x={Math.min(width - right - 14, yearX(y) + 2)}
                  y={H - 4}
                  className="bx-cmp-tick"
                >
                  {y}
                </text>
              ) : null}
            </g>
          ))}
          {placed.map((p, i) => (
            <circle
              key={i}
              cx={p.cx}
              cy={p.cy}
              r={i === at ? r + 2 : r}
              className="bx-cmp-dot"
              data-s={p.s}
            />
          ))}
        </svg>
      ) : null}
      {told ? (
        <Tip at={told.cx / width}>
          {longDay(told.m.at.slice(0, 10))}
          {hide || !told.m.score.length ? null : (
            <b>
              {told.s === "d" ? "" : `${(told.s === "a" ? A : B).side.label} `}
              {(told.s === "b" ? [...told.m.score].reverse() : told.m.score)
                .map((n) => half(n ?? 0))
                .join("–")}
            </b>
          )}
        </Tip>
      ) : null}
    </div>
  );
}
