import { EyeOff } from "lucide-react";
import type { ReactNode } from "react";
import { Spark } from "~/parts/ratings/spark";
import type { Place, System } from "~/view/ranking/system";
import { DAY, noonOf } from "@bearing/domain/days";

/** The month of a day, for a list that comes out once a month: "December 2026". */
export function monthOf(day: string): string {
  return new Date(noonOf(day)).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** A place's figure: a rating is a figure, points are counted. */
function amount(value: number, system: System): string {
  return system.unit === "rating" ? String(value) : value.toLocaleString("en");
}

/** Places gained or lost since the last update: up in the accent, down quietly. */
function Move({ change }: { change?: number }) {
  if (!change) return <span className="bx-mv" />;
  return (
    <span
      className="bx-mv"
      data-up={change > 0 ? "" : undefined}
      aria-label={change > 0 ? `up ${change}` : `down ${-change}`}
    >
      {change > 0 ? `▲ ${change}` : `▼ ${-change}`}
    </span>
  );
}

/** Weeks back a Kiming rating's change is counted over, where its weeks are kept. */
const CHANGE_WEEKS = 4;

/** A rating's change over the last weeks, from its line; undefined where no line is kept. */
function changeOf(place: Place, now: number): number | "new" | undefined {
  const trend = place.trend;
  if (!trend?.length) return undefined;
  // Rated for less time than that: a change from its first rating would be of another length.
  if (trend.length <= CHANGE_WEEKS) return "new";
  // Without a match in that time only the others moved: that is no change of theirs.
  if (place.lastPlayed && now - place.lastPlayed > CHANGE_WEEKS * 7 * DAY) return 0;
  return place.value - trend.at(-1 - CHANGE_WEEKS)!;
}

/** Points gained or lost, signed: up in the accent, down quietly, level as a dash. */
function Change({ by }: { by: number | "new" | undefined }) {
  // Not read yet, or no line kept: a dash would say that nothing changed.
  if (by === undefined) return <span className="bx-rr-q" />;
  if (by === "new")
    return (
      <span className="bx-rr-c" title={`Rated for less than ${CHANGE_WEEKS} weeks`}>
        New
      </span>
    );
  return (
    <span className="bx-rr-c" data-up={by > 0 ? "" : undefined}>
      {by > 0 ? `+${by}` : by < 0 ? `−${-by}` : "–"}
    </span>
  );
}

/**
 * A figure of someone with a result kept from the viewer: it moved with that result, and would
 * tell it. A quiet sign, not the blur a press reveals: there is no one result to show here.
 */
function Withheld() {
  return (
    <span
      className="bx-rr-hid"
      role="img"
      aria-label="Hidden with your scores"
      title="Hidden with your scores"
    >
      <EyeOff size={15} aria-hidden />
    </span>
  );
}

/** The game's other ranking: whose it is, and the place it gives a team of this table. */
export interface Beside {
  name: string;
  /** How many places are known, where the list goes on after them. */
  known?: number;
  of: (place: Place) => number | undefined;
}

/** One column of a table after the names: its heading and what a place shows in it. */
interface Column {
  key: string;
  head: ReactNode;
  /** `wide`: left out on a phone, where the names need the room. */
  wide?: boolean;
  width: number;
  /** Narrower on a phone, where a rating goes without how far it may be off. */
  phone?: number;
  cell: (place: Place) => ReactNode;
}

/**
 * The columns a system's table has, each under its own heading, the figure it is sorted by
 * last but for what is measured from it. Kiming's rating: its change over four weeks and its
 * half year as a line, where the weeks are kept. Somebody else's ranking: places moved, where
 * it says. Kiming's live chess rating: FIDE's list, the live rating, and what the rounds since
 * the list added.
 */
export function columnsOf(
  system: System,
  shown: Place[],
  full: boolean,
  about: ReactNode,
  now: number,
  beside: Beside | undefined,
): Column[] {
  const live = shown.some((p) => p.fide !== undefined);
  const rating = system.unit === "rating";
  // Kiming's own table in full has its two columns from the start: the half years come a moment
  // after the ratings, and the rows would move aside for them.
  const own = full && system.id === "kiming" && shown.some((p) => !p.kept);
  const weeks = Math.max(...shown.map((p) => p.trend?.length ?? 0));
  // All six-month lines of a table share one scale: the steepest climb fills the height.
  const steepest = Math.max(
    40,
    ...shown.map((p) => (p.trend?.length ? Math.max(...p.trend) - Math.min(...p.trend) : 0)),
  );
  const out: Column[] = [];
  if (system.moves)
    out.push({
      key: "moved",
      head: (
        <>
          Moved
          <small>last update</small>
        </>
      ),
      width: 66,
      phone: 58,
      cell: (p) => (p.change ? <Move change={p.change} /> : <span className="bx-rr-q">–</span>),
    });
  if (beside)
    out.push({
      key: "beside",
      head: (
        <>
          {beside.name}
          <small>place</small>
        </>
      ),
      wide: true,
      width: 96,
      cell: (p) => {
        const there = beside.of(p);
        const beyond = beside.known ? `${beside.known}+` : "–";
        return <span className="bx-rr-q">{there ? `#${there}` : beyond}</span>;
      },
    });
  if (shown.some((p) => p.overall !== undefined))
    out.push({
      key: "overall",
      head: (
        <>
          Place
          <small>all leagues</small>
        </>
      ),
      wide: true,
      width: 66,
      cell: (p) => <span className="bx-rr-q">{p.overall ? `#${p.overall}` : ""}</span>,
    });
  if (shown.some((p) => p.parts))
    for (const [key, head] of [
      ["standard", "Classical"],
      ["rapid", "Rapid"],
      ["blitz", "Blitz"],
    ] as const)
      out.push({
        key,
        head,
        wide: true,
        width: 74,
        cell: (p) =>
          p.kept ? <Withheld /> : <span className="bx-rr-q">{p.parts?.[key] ?? "–"}</span>,
      });
  if (live)
    out.push({
      key: "fide",
      head: "FIDE",
      wide: true,
      width: 50,
      cell: (p) => <span className="bx-rr-q">{p.fide ?? ""}</span>,
    });
  if (own || (!live && shown.some((p) => !p.kept && changeOf(p, now) !== undefined))) {
    if (own)
      out.push({
        key: "trend",
        head: "6 months",
        wide: true,
        width: 200,
        cell: (p) =>
          p.kept ? (
            <Withheld />
          ) : (
            <Spark values={p.trend} of={weeks} range={steepest} width={160} height={26} />
          ),
      });
    out.push({
      key: "change",
      head: (
        <>
          Change
          <small>{CHANGE_WEEKS} weeks</small>
        </>
      ),
      width: 96,
      phone: 44,
      cell: (p) => (p.kept ? <Withheld /> : <Change by={changeOf(p, now)} />),
    });
  }
  out.push({
    key: "value",
    head: (
      <>
        {live
          ? "Live"
          : rating
            ? system.keeper === "FIDE"
              ? "FIDE"
              : system.speed === "overall"
                ? "Overall"
                : "Rating"
            : "Points"}
        {about}
      </>
    ),
    width: full && shown.some((p) => p.deviation) ? 116 : 90,
    // The heading and its (i) side by side.
    phone: about ? 64 : 50,
    cell: (p) =>
      p.kept ? (
        <Withheld />
      ) : (
        <span className="bx-rr-v">
          {amount(p.value, system)}
          {full && p.deviation && !p.unsure && !(p.idle && p.lastPlayed) ? (
            <small aria-label={`give or take ${p.deviation}`}>±{p.deviation}</small>
          ) : null}
        </span>
      ),
  });
  if (live && shown.some((p) => !p.kept))
    out.push({
      key: "since",
      head: (
        <>
          Change
          <small>vs FIDE</small>
        </>
      ),
      width: 64,
      phone: 54,
      cell: (p) => (p.kept ? <Withheld /> : <Change by={p.delta} />),
    });
  return out;
}
