/** What a drawing is drawn in. The plain one is amber; a held key picks another. */
export type Tint = "amber" | "green" | "blue" | "red";

/** An arrow from one square to another, or a mark on one when both are the same. */
export interface Shape {
  from: number;
  to: number;
  tint?: Tint;
}

// An arrow, in squares: how thick its shaft is, how wide and long its head, and how far from
// the middle of the square it leaves from it begins.
const SHAFT = 0.16;
const HEAD_WIDTH = 0.44;
const HEAD_LENGTH = 0.38;
const START = 0.38;

const point = (p: readonly number[]) => p.map((n) => n.toFixed(3)).join(",");

/** An arrow: a shaft and a head, drawn as one so that where they meet is not darker. */
export function Arrow({
  from: [x1, y1],
  to: [x2, y2],
  kind,
  tint = "amber",
}: {
  /** The middles of the two squares, in squares from the top left. */
  from: readonly [number, number];
  to: readonly [number, number];
  kind: "hint" | "drawn";
  tint?: Tint;
}) {
  const [dx, dy] = [x2 - x1, y2 - y1];
  // A knight's move goes the long way first and then round the corner.
  const knight = Math.abs(dx) * Math.abs(dy) === 2;
  const corner: [number, number] | undefined = knight
    ? Math.abs(dx) === 2
      ? [x2, y1]
      : [x1, y2]
    : undefined;
  const [fx, fy]: [number, number] = corner ?? [x1, y1];
  const lastLeg = Math.hypot(x2 - fx, y2 - fy);
  const [ux, uy] = [(x2 - fx) / lastLeg, (y2 - fy) / lastLeg];
  // The first leg's direction, for where the shaft begins.
  const firstLeg = Math.hypot((corner?.[0] ?? x2) - x1, (corner?.[1] ?? y2) - y1);
  const [vx, vy] = [((corner?.[0] ?? x2) - x1) / firstLeg, ((corner?.[1] ?? y2) - y1) / firstLeg];
  const start = [x1 + vx * START, y1 + vy * START];
  const neck = [x2 - ux * HEAD_LENGTH, y2 - uy * HEAD_LENGTH];
  const head = [
    [x2, y2],
    [neck[0]! - uy * (HEAD_WIDTH / 2), neck[1]! + ux * (HEAD_WIDTH / 2)],
    [neck[0]! + uy * (HEAD_WIDTH / 2), neck[1]! - ux * (HEAD_WIDTH / 2)],
  ];
  const shaft = [start, ...(corner ? [corner] : []), [neck[0]! + ux * 0.01, neck[1]! + uy * 0.01]];
  return (
    <g data-kind={kind} data-tint={tint}>
      <polyline points={shaft.map(point).join(" ")} strokeWidth={SHAFT} />
      <polygon points={head.map(point).join(" ")} />
    </g>
  );
}
