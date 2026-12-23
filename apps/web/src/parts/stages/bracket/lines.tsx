import { decided, type Feed, type Placed } from "./feeds";
import { PAD, type Part, ROW } from "./layout";
import { type Bracket, drawnIn } from "./read";
import type { Size } from "./size";

interface Way {
  feed: Feed;
  to: Placed;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Which of the lines down the same stretch it is. */
  lane: number;
}

/** The winners' ways into the next round, within one part. */
const waysIn = (b: Bracket, part: Part, tileW: number): Way[] =>
  drawnIn(part).flatMap((to) =>
    (b.feeds.get(to.match.id) ?? [])
      .filter((feed) => feed.drawn && feed.row >= 0)
      .map((feed) => ({
        feed,
        to,
        x1: feed.from.x + tileW,
        y1: feed.from.y + PAD + ROW,
        x2: to.x,
        y2: to.y + PAD + ROW / 2 + b.rowOf(to.match, feed.row) * ROW,
        lane: 0,
      })),
  );

/**
 * Two lines that would run down the same stretch between two rounds stand side by side, or
 * nobody could tell which winner went where. Whoever sets out furthest from where it leads
 * turns last, so that the lines do not cross. Says how many lanes each stretch has, by where it
 * begins.
 */
function setLanes(ways: Way[]): Map<number, number> {
  const between = new Map<number, Way[]>();
  for (const way of ways) between.set(way.x1, [...(between.get(way.x1) ?? []), way]);
  const lanes = new Map<number, number>();
  const far = (w: Way) => (w.y2 > w.y1 ? w.y1 : -w.y1);
  for (const [x, all] of between) {
    const set: Way[] = [];
    for (const way of [...all].sort((a, b) => far(a) - far(b))) {
      const meets = (o: Way) =>
        Math.max(Math.min(way.y1, way.y2), Math.min(o.y1, o.y2)) <
        Math.min(Math.max(way.y1, way.y2), Math.max(o.y1, o.y2));
      while (set.some((o) => o.lane === way.lane && meets(o))) way.lane += 1;
      set.push(way);
    }
    lanes.set(x, Math.max(0, ...all.map((w) => w.lane)) + 1);
  }
  return lanes;
}

/** Across, down with rounded corners, and across again. */
function pathOf({ x1, y1, x2, y2, lane }: Way, lanes: number, gutter: number): string {
  if (Math.abs(y2 - y1) < 1) return `M${x1},${y1}H${x2}`;
  const mid = x1 + (gutter * (lanes - lane)) / (lanes + 1);
  const r = Math.min(8, Math.abs(y2 - y1) / 2, gutter / (lanes + 1));
  const dir = y2 > y1 ? 1 : -1;
  return `M${x1},${y1}H${mid - r}Q${mid},${y1} ${mid},${y1 + dir * r}V${y2 - dir * r}Q${mid},${y2} ${mid + r},${y2}H${x2}`;
}

/** The lines of one part, with the way of whoever is traced picked out. */
export function Lines({
  bracket: b,
  part,
  size,
  traced,
}: {
  bracket: Bracket;
  part: Part;
  size: Size;
  traced: string | undefined;
}) {
  const ways = waysIn(b, part, size.tileW);
  const lanes = setLanes(ways);
  const lines = ways.map((way) => {
    const { from, team } = way.feed;
    const { match } = way.to;
    return {
      key: `${from.match.id}-${match.id}`,
      d: pathOf(way, lanes.get(way.x1) ?? 1, size.gutter),
      // A result kept to watch later leaves the line as it stood before the match.
      done: decided(from.match),
      on: !!traced && team === traced && match.sides.some((s) => s.competitorId === traced),
      champ: !!b.champ && team === b.champ,
    };
  });
  return (
    <svg width={size.canvas} height={part.height} aria-hidden>
      {/* The champion's way last, so that it lies over the others where they meet. */}
      {lines
        .sort((a, z) => Number(a.champ || a.on) - Number(z.champ || z.on))
        .map((line) => (
          <path
            key={line.key}
            d={line.d}
            data-done={line.done ? "" : undefined}
            data-on={line.on ? "" : undefined}
            data-champ={line.champ ? "" : undefined}
          />
        ))}
    </svg>
  );
}
