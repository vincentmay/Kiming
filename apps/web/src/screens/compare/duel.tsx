import type { CSSProperties, ReactNode } from "react";
import { Disc } from "~/parts/marks/disc";
import { AboutRatings } from "~/parts/ratings/about";
import type { Subject } from "./subject";

// ---------------------------------------------------------------------------------------------
// The card

export interface Tally {
  n: number;
  a: number;
  b: number;
  unit: string;
}

/** A bar split between the two by their share, draws in the middle. */
export function Split({ a, b, draw = 0 }: { a: number; b: number; draw?: number }) {
  const all = a + b + draw;
  if (!all) return null;
  return (
    <span className="bx-cmp-split" aria-hidden>
      {a ? <i data-s="a" style={{ flexGrow: a }} /> : null}
      {draw ? <i data-s="d" style={{ flexGrow: draw }} /> : null}
      {b ? <i data-s="b" style={{ flexGrow: b }} /> : null}
    </span>
  );
}

// ---------------------------------------------------------------------------------------------
// Rows that set the two against each other

/**
 * One measure of both: the figures on the outside, a bar growing out from the middle for each,
 * the better one in full colour. `lower` where less is better (deaths, a place).
 */
export function Duel({
  label,
  a,
  b,
  show = (n) => String(n),
  lower,
  plain,
  bare,
  sub,
  none,
}: {
  label: ReactNode;
  a: number | undefined;
  b: number | undefined;
  show?: (n: number) => ReactNode;
  lower?: boolean;
  /** Not a contest (a year of birth): no bars, no one ahead. */
  plain?: boolean;
  /** Figures without bars: a place has no length. */
  bare?: boolean;
  /** Small under each figure: a rank under a rating. */
  sub?: [ReactNode, ReactNode];
  /** Shown with a dash for both where neither has the figure: the label is worth its line. */
  none?: boolean;
}) {
  if (a === undefined && b === undefined && !none) return null;
  const both = a !== undefined && b !== undefined;
  // Two that read the same are level, whatever the decimals left out say.
  const even = both && (a === b || String(show(a)) === String(show(b)));
  const lead = !both || plain || even ? -1 : a! > b! !== !!lower ? 0 : 1;
  // Level: both bars in full colour, so that the same figure is the same bar.
  const level = even && !plain;
  const width = (x: number | undefined) => {
    if (x === undefined || plain) return 0;
    const values = [a, b].filter((v): v is number => v !== undefined);
    if (lower) {
      const best = Math.min(...values);
      return x <= 0 ? 1 : Math.max(0.08, best / x);
    }
    const top = Math.max(...values);
    return top <= 0 ? 0 : Math.max(0.04, x / top);
  };
  return (
    <div className="bx-cmp-duel" data-plain={plain ? "" : undefined}>
      <span className="bx-cmp-fig" data-on={lead === 0 ? "" : undefined}>
        <b>{a === undefined ? "–" : show(a)}</b>
        {sub?.[0] ? <small>{sub[0]}</small> : null}
      </span>
      <span className="bx-cmp-mid">
        <small>{label}</small>
        {plain || bare ? null : (
          <span className="bx-cmp-bars" aria-hidden>
            <i
              data-s="a"
              data-on={lead === 0 || level ? "" : undefined}
              style={{ "--w": width(a) } as CSSProperties}
            />
            <i
              data-s="b"
              data-on={lead === 1 || level ? "" : undefined}
              style={{ "--w": width(b) } as CSSProperties}
            />
          </span>
        )}
      </span>
      <span className="bx-cmp-fig" data-end="" data-on={lead === 1 ? "" : undefined}>
        <b>{b === undefined ? "–" : show(b)}</b>
        {sub?.[1] ? <small>{sub[1]}</small> : null}
      </span>
    </div>
  );
}

/**
 * Kiming's chance for each of the two as one bar shared between them, a draw in the middle: the
 * match page's chance, set between the two ratings it comes from.
 */
export function ChanceRow({
  label,
  win,
  draw,
  rough,
  chess,
}: {
  label: string;
  win: number;
  draw: number;
  rough?: boolean;
  chess?: boolean;
}) {
  // Whole percentages that add up to a hundred.
  const first = Math.round(win * 100);
  const drawn = Math.round(draw * 100);
  const last = 100 - first - drawn;
  return (
    <div className="bx-cmp-duel bx-cmp-odds">
      <span className="bx-cmp-fig" data-on={first > last ? "" : undefined}>
        <b>{first}%</b>
      </span>
      <span className="bx-cmp-mid">
        <small>
          {label}
          <AboutRatings topic={chess ? "chess" : "teams"} on="chance" />
        </small>
        <Split a={first} b={last} draw={drawn} />
        {drawn || rough ? (
          <span className="bx-cmp-sys">
            {drawn ? `Draw ${drawn}%` : "Rough: few matches known"}
          </span>
        ) : null}
      </span>
      <span className="bx-cmp-fig" data-end="" data-on={last > first ? "" : undefined}>
        <b>{last}%</b>
      </span>
    </div>
  );
}

/** A row of the two's last results, mirrored: the latest next to the middle. */
export function FormRow({ label, a, b }: { label: string; a: boolean[]; b: boolean[] }) {
  if (!a.length && !b.length) return null;
  const dots = (list: boolean[], s: "a" | "b") =>
    list.map((won, i) => (
      <i key={i} data-s={s} data-on={won ? "" : undefined} aria-label={won ? "Won" : "Lost"} />
    ));
  return (
    <div className="bx-cmp-form">
      <span
        data-s="a"
        role="img"
        aria-label={`${a.filter(Boolean).length} of the last ${a.length} won`}
      >
        {dots(a, "a")}
      </span>
      <small>{label}</small>
      <span
        data-s="b"
        role="img"
        aria-label={`${b.filter(Boolean).length} of the last ${b.length} won`}
      >
        {dots(b, "b")}
      </span>
    </div>
  );
}

/** The two names over a panel of rows, each in its colour, so that no row needs to say whose. */
export function Heads({ A, B }: { A: Subject; B: Subject }) {
  return (
    <div className="bx-cmp-heads" aria-hidden>
      <span data-s="a">
        <Disc side={A.side} size={22} />
        {A.side.label}
      </span>
      <span data-s="b">
        {B.side.label}
        <Disc side={B.side} size={22} />
      </span>
    </div>
  );
}
