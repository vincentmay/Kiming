import { inkFor, signatureOf } from "@bearing/domain";
import type { Board } from "~/view/board";
import { plainName, sideOf, standIn } from "~/view/side";

import type { Place } from "~/view/ranking-systems";
import { Disc } from "~/parts/marks/disc";

/** "The MongolZ" → "TM", "1win" → "1W": two letters for a disc. */
function initials(name: string): string {
  const words = name
    .replace(/^the\s+/i, "")
    .split(/\s+/)
    .filter(Boolean);
  const two = words.length > 1 ? `${words[0]![0]}${words[1]![0]}` : (words[0] ?? "").slice(0, 2);
  return two.toUpperCase();
}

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

/**
 * A strength week by week, as a line with no axes: where it went over the half year, at a
 * glance. The last week ends in a dot. Nothing is drawn for fewer than two weeks.
 */
export function Spark({
  values,
  of = values?.length ?? 0,
  width = 52,
  height = 20,
  range = 40,
  label,
}: {
  values: readonly number[] | undefined;
  /** The points the whole height stands for at least: one figure for all lines of a table. */
  range?: number;
  /** The weeks the width stands for: a line known for fewer begins further to the right. */
  of?: number;
  width?: number;
  height?: number;
  label?: string;
}) {
  if (!values || values.length < 2) return <span className="bx-spark" aria-hidden />;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  // A flat line sits in the middle; any change fills the height, but no less than `range` points
  // span it, so that a wobble of a point or two does not look like a climb.
  const span = Math.max(hi - lo, range);
  const mid = (hi + lo) / 2;
  const pad = 2.5;
  const weeks = Math.max(of, values.length);
  const x = (i: number) => pad + ((weeks - values.length + i) / (weeks - 1)) * (width - 2 * pad);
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
