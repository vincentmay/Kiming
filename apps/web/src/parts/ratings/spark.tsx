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
