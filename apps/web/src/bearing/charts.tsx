import { inkFor, signatureOf } from "@bearing/domain";
import { type CSSProperties, type ReactNode, useState } from "react";
import type { Board } from "./board";
import { Go } from "./links";
import { plainName, sideOf, standIn } from "./model";

import type { Form, Place, System } from "./systems";
import { Disc, Meta, fact } from "./ui";

/** "The MongolZ" → "TM", "1win" → "1W": two letters for a disc. */
function initials(name: string): string {
  const words = name
    .replace(/^the\s+/i, "")
    .split(/\s+/)
    .filter(Boolean);
  const two = words.length > 1 ? `${words[0]![0]}${words[1]![0]}` : (words[0] ?? "").slice(0, 2);
  return two.toUpperCase();
}

/**
 * The pictures of the rankings, drawn by hand: each one a single series in the accent, named
 * where it is drawn rather than in a legend, with a line above it that reads out whatever is
 * pointed at, touched or reached by keyboard.
 */

/** A place's name as the screens write it: Kiming's own where it knows the team. */
export function nameOfPlace(board: Board, place: Place): string {
  const known = place.id ? board.atlas.competitor(place.id) : undefined;
  // A chess list names everyone in full, as FIDE does: a player Kiming knows from an event
  // goes by the surname there, which would stand among full names.
  if (known?.kind === "player" && known.discipline === "chess")
    return place.name || known.name || known.handle;
  return known ? plainName(board.atlas, known.id) : place.name;
}

/** A team's or player's mark, or a plain disc for someone Kiming does not know. */
export function Mark({ place, board, size }: { place: Place; board: Board; size: number }) {
  const known = place.id ? board.atlas.competitor(place.id) : undefined;
  if (known) return <Disc side={sideOf(board.atlas, known.id)} size={size} />;
  if (place.id && place.kind === "player") {
    // A player in no event at hand: their picture, else their monogram, in the colour they
    // have everywhere else, which comes from their id and country.
    const pair = signatureOf({ id: place.id, country: place.country ?? "" });
    return (
      <Disc
        side={{
          ...standIn({ name: place.name, image: place.image, person: true }),
          id: place.id,
          short: initials(place.name),
          color: pair.primary,
          ink: inkFor(pair.primary),
          own: pair.primary,
          mono: pair.primary,
        }}
        size={size}
      />
    );
  }
  // One Kiming does not know by its name in this list: its first letters on a quiet disc, not
  // an empty circle that reads as a picture that failed to load.
  return (
    <Disc
      side={{
        ...standIn({
          name: place.name,
          short: initials(place.name),
          image: undefined,
          person: false,
        }),
        color: "var(--sunk)",
        ink: "var(--ink2)",
      }}
      size={size}
    />
  );
}

/** A picture with its heading and the line that reads out what is pointed at. */
function Figure({
  title,
  sub,
  label,
  read,
  children,
}: {
  title: string;
  sub?: ReactNode;
  label: string;
  read: ReactNode;
  children: ReactNode;
}) {
  return (
    <figure className="bx-viz" aria-label={label}>
      <figcaption>
        <b>{title}</b>
        {sub ? <small>{sub}</small> : null}
      </figcaption>
      <p className="bx-viz-read" aria-live="polite">
        {read}
      </p>
      {children}
    </figure>
  );
}

/** Round figures that span `lo` to `hi`, about four of them. */
function ticksOf(lo: number, hi: number): { lo: number; hi: number; ticks: number[] } {
  const span = hi - lo;
  const step = span > 500 ? 200 : span > 200 ? 100 : span > 80 ? 50 : 25;
  const from = Math.floor(lo / step) * step;
  const to = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let t = from; t <= to; t += step) ticks.push(t);
  return { lo: from, hi: to, ticks };
}

/**
 * The best-rated of a game on one scale: each rating as a dot, and as a line through it the
 * stretch it may well be off by, so that a gap that is smaller than the doubt shows as one.
 */
export function RatingRange({
  system,
  board,
  count = 15,
}: {
  system: System;
  board: Board;
  count?: number;
}) {
  const places = system.places.slice(0, count);
  const [at, setAt] = useState(0);
  if (places.length < 3) return null;
  const lowOf = (p: Place) => p.value - (p.deviation ?? 0);
  const highOf = (p: Place) => p.value + (p.deviation ?? 0);
  const scale = ticksOf(Math.min(...places.map(lowOf)), Math.max(...places.map(highOf)));
  const x = (v: number) => ((v - scale.lo) / (scale.hi - scale.lo)) * 100;
  const shown = places[at] ?? places[0]!;
  const sure = shown.deviation !== undefined;
  return (
    <Figure
      title="How close the top is"
      sub={<Meta facts={[fact.lead(system.tab), `Top ${places.length}`]} />}
      label={`${system.tab} of the top ${places.length}, each with the range it may be off by`}
      read={
        <>
          <b>{nameOfPlace(board, shown)}</b>
          <Meta
            facts={[
              fact.num(`${shown.value}${sure ? ` ± ${shown.deviation}` : ""}`),
              shown.series ? `${shown.series} series` : null,
            ]}
          />
        </>
      }
    >
      <div className="bx-span" style={{ "--rows": places.length } as CSSProperties}>
        <div className="bx-span-grid" aria-hidden>
          {scale.ticks.map((t) => (
            <i key={t} style={{ left: `${x(t)}%` }}>
              <span>{t}</span>
            </i>
          ))}
        </div>
        {places.map((p, i) => (
          <button
            key={p.id || p.name}
            type="button"
            className="bx-span-row"
            aria-pressed={i === at}
            aria-label={`${p.rank}. ${nameOfPlace(board, p)}: ${p.value}${
              p.deviation ? `, between ${lowOf(p)} and ${highOf(p)}` : ""
            }`}
            onPointerEnter={(event) => event.pointerType === "mouse" && setAt(i)}
            onFocus={() => setAt(i)}
            onClick={() => setAt(i)}
          >
            <span className="bx-span-n">{p.rank}</span>
            <span className="bx-span-name">{nameOfPlace(board, p)}</span>
            <span className="bx-span-track">
              {p.deviation ? (
                <i style={{ left: `${x(lowOf(p))}%`, width: `${x(highOf(p)) - x(lowOf(p))}%` }} />
              ) : null}
              <b style={{ left: `${x(p.value)}%` }} />
            </span>
          </button>
        ))}
      </div>
    </Figure>
  );
}

/** A team's name with the words that differ between sources taken out, to match it by. */
function keyOf(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(team|esports?|gaming|club|gg)\b/g, "")
    .replace(/[^a-z0-9]/g, "");
}

/** A name cut to fit beside a picture: SVG text does not end itself with an ellipsis. */
function cut(name: string, room: number): string {
  return name.length > room ? `${name.slice(0, room - 1).trimEnd()}…` : name;
}

/**
 * Two systems side by side: the first's top places on the left, where each stands in the second
 * on the right, and a line between. Flat lines are agreement; steep ones are where the two part.
 */
export function SideBySide({
  left,
  right,
  board,
  count = 15,
}: {
  left: System;
  right: System;
  board: Board;
  count?: number;
}) {
  const [at, setAt] = useState<number | null>(null);
  // The same team, by its id, or else by its name: two sources do not always agree on which
  // of a team's ids is the one ("Aurora" and "Aurora Gaming").
  const byId = new Map(right.places.map((p) => [p.id, p]));
  const byName = new Map<string, Place>();
  for (const p of right.places)
    for (const name of [p.name, nameOfPlace(board, p)]) if (name) byName.set(keyOf(name), p);
  const find = (p: Place) =>
    (p.id ? byId.get(p.id) : undefined) ??
    byName.get(keyOf(nameOfPlace(board, p))) ??
    byName.get(keyOf(p.name));
  const rows = left.places.slice(0, count).map((p) => ({ p, there: find(p) }));
  const both = rows.filter((r) => r.there).sort((a, b) => a.there!.rank - b.there!.rank);
  if (both.length < 3) return null;
  const order = new Map(both.map((r, i) => [r.p.id, i]));
  const ROW = 26;
  const TOP = 30;
  const height = TOP + rows.length * ROW;
  const L = 150;
  const R = 210;
  const y = (i: number) => TOP + i * ROW + ROW / 2;
  const shown = at === null ? undefined : rows[at];
  const leftName = left.tab.replace(/\s*(ranking|rating)$/i, "");
  const rightName = right.tab.replace(/\s*(ranking|rating)$/i, "");
  return (
    <Figure
      title={`${leftName} and ${rightName}`}
      sub={`${leftName}'s top ${rows.length}`}
      label={`Where ${leftName}'s top ${rows.length} stand in ${right.tab}`}
      read={
        shown ? (
          <>
            <b>{nameOfPlace(board, shown.p)}</b>
            <Meta
              facts={[
                <>
                  {leftName} <b>#{shown.p.rank}</b>
                </>,
                <>
                  {rightName} {shown.there ? <b>#{shown.there.rank}</b> : "not placed"}
                </>,
              ]}
            />
          </>
        ) : (
          <span>
            {both.length} of {rows.length} in both
          </span>
        )
      }
    >
      <svg
        className="bx-slope"
        viewBox={`0 0 360 ${height}`}
        role="group"
        onPointerLeave={(event) => event.pointerType === "mouse" && setAt(null)}
      >
        <text x={L} y={14} textAnchor="end" className="bx-slope-head">
          {leftName}
        </text>
        <text x={R} y={14} className="bx-slope-head">
          {rightName}
        </text>
        {rows.map((r, i) => {
          const j = order.get(r.p.id);
          const on = at === i;
          const away = at !== null && !on;
          return (
            <g
              key={r.p.id || r.p.name}
              className="bx-slope-row"
              data-on={on ? "" : undefined}
              data-away={away ? "" : undefined}
              data-gone={j === undefined ? "" : undefined}
              tabIndex={0}
              role="button"
              aria-pressed={on}
              aria-label={`${nameOfPlace(board, r.p)}: ${leftName} ${r.p.rank}, ${rightName} ${
                r.there ? r.there.rank : "not placed"
              }`}
              onPointerEnter={(event) => event.pointerType === "mouse" && setAt(i)}
              onFocus={() => setAt(i)}
              onClick={() => setAt(i)}
            >
              {/* Where the team stands on each side is the place to point at: its row on the
                  left and its row on the right, which are not the same row. */}
              <rect x={0} y={TOP + i * ROW} width={L + 10} height={ROW} className="bx-slope-hit" />
              {j !== undefined ? (
                <rect
                  x={R - 10}
                  y={TOP + j * ROW}
                  width={360 - R + 10}
                  height={ROW}
                  className="bx-slope-hit"
                />
              ) : null}
              <text x={L - 10} y={y(i)} dy="0.35em" textAnchor="end">
                <tspan className="bx-slope-n">{r.p.rank} </tspan>
                {cut(nameOfPlace(board, r.p), 15)}
              </text>
              <circle cx={L} cy={y(i)} r={3.5} />
              {j !== undefined ? (
                <>
                  <line x1={L} y1={y(i)} x2={R} y2={y(j)} />
                  <circle cx={R} cy={y(j)} r={3.5} />
                  <text x={R + 10} y={y(j)} dy="0.35em">
                    <tspan className="bx-slope-n">{r.there!.rank} </tspan>
                    {cut(nameOfPlace(board, r.p), 15)}
                  </text>
                </>
              ) : null}
            </g>
          );
        })}
      </svg>
    </Figure>
  );
}

/** How far down a ranking moves are looked for. */
const TOP_MOVES = 30;

/** Who climbed and who fell most at a system's last update: one bar each, from the middle. */
export function Movers({
  system,
  board,
  count = 5,
}: {
  system: System;
  board: Board;
  count?: number;
}) {
  // Among the places that matter: far down, a team new to the list climbs a long way at once.
  const moved = system.places.filter((p) => p.change && p.rank <= TOP_MOVES);
  const up = moved
    .filter((p) => p.change! > 0)
    .sort((a, b) => b.change! - a.change! || a.rank - b.rank)
    .slice(0, count);
  const down = moved
    .filter((p) => p.change! < 0)
    .sort((a, b) => a.change! - b.change! || a.rank - b.rank)
    .slice(0, count)
    .reverse();
  const rows = [...up, ...down];
  if (!rows.length) return null;
  const most = Math.max(...rows.map((p) => Math.abs(p.change!)));
  return (
    <section className="bx-viz" aria-label={`Biggest moves in ${system.title}`}>
      <div className="bx-viz-cap">
        <b>Moved most</b>
        <small>
          <Meta facts={[fact.lead(system.tab), `Top ${TOP_MOVES}, since the update before`]} />
        </small>
      </div>
      <div className="bx-mvs">
        {rows.map((p) => {
          const known = p.id ? board.atlas.competitor(p.id) : undefined;
          const body = (
            <>
              <span className="bx-mvs-name">
                <Mark place={p} board={board} size={22} />
                <b>{nameOfPlace(board, p)}</b>
              </span>
              <span className="bx-mvs-bar" data-up={p.change! > 0 ? "" : undefined}>
                <i style={{ width: `${(Math.abs(p.change!) / most) * 100}%` }} />
              </span>
              <span className="bx-mvs-v" data-up={p.change! > 0 ? "" : undefined}>
                {p.change! > 0 ? `▲ ${p.change}` : `▼ ${-p.change!}`}
                <small>#{p.rank}</small>
              </span>
            </>
          );
          return known ? (
            <Go key={p.id} to={{ kind: known.kind, id: known.id }} className="bx-mvs-row">
              {body}
            </Go>
          ) : (
            <div key={p.id || p.name} className="bx-mvs-row">
              {body}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** The latest results as a row of marks: a win filled, a draw half, a loss hollow. */
function Streak({ recent }: { recent: Form["recent"] }) {
  return (
    <span className="bx-frm-dots" aria-hidden>
      {[...recent].reverse().map((r, i) => (
        <i key={i} data-r={r} />
      ))}
    </span>
  );
}

/** Who won most lately, with their record and their latest results. */
export function FormLeaders({
  forms,
  board,
  days,
  count = 6,
}: {
  forms: Form[];
  board: Board;
  days: number;
  count?: number;
}) {
  const rows = forms.slice(0, count);
  if (rows.length < 3) return null;
  return (
    <section className="bx-viz" aria-label={`Most wins in the last ${days} days`}>
      <div className="bx-viz-cap">
        <b>Most wins</b>
        <small>Last {days} days</small>
      </div>
      <div className="bx-frm">
        {rows.map((f) => {
          const known = board.atlas.competitor(f.id);
          if (!known) return null;
          const record = f.draws ? `${f.wins}–${f.draws}–${f.losses}` : `${f.wins}–${f.losses}`;
          return (
            <Go key={f.id} to={{ kind: known.kind, id: known.id }} className="bx-frm-row">
              <Disc side={sideOf(board.atlas, known.id)} size={26} />
              <b>{plainName(board.atlas, known.id)}</b>
              <Streak recent={f.recent} />
              <span
                className="bx-frm-rec"
                aria-label={`${f.wins} won${f.draws ? `, ${f.draws} drawn` : ""}, ${f.losses} lost`}
              >
                {record}
              </span>
            </Go>
          );
        })}
      </div>
    </section>
  );
}

/**
 * A strength week by week, as a line with no axes: where it went over the half year, at a
 * glance. The last week ends in a dot. Nothing is drawn for fewer than two weeks.
 */
export function Spark({
  values,
  width = 52,
  height = 20,
  label,
}: {
  values: readonly number[] | undefined;
  width?: number;
  height?: number;
  label?: string;
}) {
  if (!values || values.length < 2) return <span className="bx-spark" aria-hidden />;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  // A flat line sits in the middle; any change fills the height, but no less than 40 points
  // span it, so that a wobble of a point or two does not look like a climb.
  const span = Math.max(hi - lo, 40);
  const mid = (hi + lo) / 2;
  const pad = 2.5;
  const x = (i: number) => pad + (i / (values.length - 1)) * (width - 2 * pad);
  const y = (v: number) => height / 2 - ((v - mid) / span) * (height - 2 * pad);
  const line = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const first = values[0]!;
  const last = values.at(-1)!;
  return (
    <svg
      className="bx-spark"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={
        label ??
        `${last > first ? "Up" : last < first ? "Down" : "Level"} ${Math.abs(last - first)} over ${values.length} weeks`
      }
    >
      <polyline points={line} />
      <circle cx={x(values.length - 1)} cy={y(last)} r={2.2} />
    </svg>
  );
}

/**
 * A rating and how far it may be off, on a scale shared by every row of a table: the stretch
 * as a bar, the rating as a mark on it. Rows whose bars overlap are closer than their places say.
 */
export function RangeBar({
  value,
  deviation,
  lo,
  hi,
}: {
  value: number;
  deviation: number;
  lo: number;
  hi: number;
}) {
  const x = (v: number) => Math.min(100, Math.max(0, ((v - lo) / (hi - lo || 1)) * 100));
  return (
    <span className="bx-range" aria-hidden>
      <i
        style={{
          left: `${x(value - deviation)}%`,
          width: `${x(value + deviation) - x(value - deviation)}%`,
        }}
      />
      <b style={{ left: `${x(value)}%` }} />
    </span>
  );
}

/** The scale a table's range bars share: from the lowest reach of its rows to the highest. */
export function rangeOf(places: readonly Place[]): { lo: number; hi: number } | undefined {
  const sure = places.filter((p) => p.deviation);
  if (sure.length < 2) return undefined;
  return {
    lo: Math.min(...sure.map((p) => p.value - p.deviation!)),
    hi: Math.max(...sure.map((p) => p.value + p.deviation!)),
  };
}
