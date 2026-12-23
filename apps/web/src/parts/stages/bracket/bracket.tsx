import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { Pool, TreeRead } from "@bearing/domain";
import { useWidth } from "~/ui/width";
import type { Board } from "~/view/board";
import { days, HEAD, type Part } from "./layout";
import { Lines } from "./lines";
import { Plate } from "./plate";
import { type Bracket, drawnIn, readBracket, restOf, roundsIn } from "./read";
import { type Size, sizeOf } from "./size";

/**
 * Elimination, drawn as a tree: the main bracket, beneath it the lower bracket where one defeat
 * is not the end, and the match for third place under the final. The parts share their columns
 * and move sideways together. A line is a winner's way into the next round; whoever arrives any
 * other way (from a defeat, from the other bracket) carries a mark naming the match they came
 * from. A plate opens its match, whole; point at a team and its way through is drawn out, as it
 * is for the one picked on the page to be followed through the whole event.
 */
export function TreeDrawing({
  pool,
  tree,
  board,
  wide,
  focus,
}: {
  pool: Pool;
  tree: TreeRead;
  board: Board;
  wide: boolean;
  /** The competitor being followed through the event, traced while nothing is pointed at. */
  focus?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box);
  const [hovered, setHovered] = useState<string>();
  const timed = pool.matches.some((m) => m.status === "scheduled");
  const size = sizeOf(roundsIn(tree, board), width, wide, timed);
  const bracket = readBracket(pool, tree, board, size);
  const { over, column } = restOf(bracket, focus);
  const { frame, edges, look } = useSideways(size, width, column, over);

  if (!tree.upper.length && !tree.lower.length)
    return <p className="bx-e-empty">The bracket has not been drawn yet.</p>;

  const { count, tileW, gutter, canvas, wider } = size;
  return (
    <div ref={box} className="bx-br" onPointerLeave={() => setHovered(undefined)}>
      <div
        ref={frame}
        className="bx-br-frame"
        data-wider={wider ? "" : undefined}
        data-edges={wider ? edges : undefined}
        onScroll={wider ? look : undefined}
      >
        {width ? (
          <div className="bx-br-all" style={{ width: canvas }}>
            {/* Where the bracket comes to rest when it is moved sideways: at a round's edge. */}
            {wider
              ? Array.from({ length: count }, (_, i) => (
                  <span
                    key={i}
                    className="bx-br-snap"
                    style={{ left: i * (tileW + gutter), width: tileW }}
                  />
                ))
              : null}
            {wider && over ? (
              <span className="bx-br-snap" data-end="" style={{ left: canvas - 1, width: 1 }} />
            ) : null}
            {bracket.parts.map((part, at) => (
              <PartDrawing
                key={at}
                {...{ bracket, size, part, board }}
                name={bracket.nameOf(at)}
                traced={hovered ?? focus}
                onPoint={setHovered}
              />
            ))}
          </div>
        ) : (
          <div style={{ height: 240 }} />
        )}
      </div>
    </div>
  );
}

/** Moves a bracket wider than its room to the round to read it from, and says at which edges
    there is more to see. */
function useSideways(
  { wider, tileW, gutter, canvas }: Size,
  width: number,
  column: number,
  /** The bracket is over: it is not moved past its end. */
  over: boolean,
) {
  const frame = useRef<HTMLDivElement>(null);
  const settled = useRef(false);
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el || !wider) return;
    const end = el.scrollWidth - el.clientWidth;
    const left = Math.min(column * (tileW + gutter), over ? end : Number.MAX_VALUE);
    // At first the bracket simply stands there; a pick made later moves it for the eye to follow.
    const still = !settled.current || matchMedia("(prefers-reduced-motion: reduce)").matches;
    settled.current = true;
    el.scrollTo({ left, behavior: still ? "auto" : "smooth" });
  }, [wider, column, tileW, gutter, over, canvas]);

  const [edges, setEdges] = useState("end");
  const look = useCallback(() => {
    const el = frame.current;
    if (!el) return;
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setEdges(left && right ? "both" : left ? "start" : right ? "end" : "");
  }, []);
  useLayoutEffect(look, [look, width, canvas]);
  return { frame, edges, look };
}

/** One part of it: the main bracket, or the one below. */
function PartDrawing({
  bracket,
  size,
  part,
  name,
  board,
  traced,
  onPoint,
}: {
  bracket: Bracket;
  size: Size;
  part: Part;
  name: string | undefined;
  board: Board;
  traced: string | undefined;
  onPoint: (id: string) => void;
}) {
  const { canvas, tileW, gutter, roomy } = size;
  return (
    <section className="bx-br-part">
      {name ? <h3 className="bx-br-name">{name}</h3> : null}
      <div
        className="bx-br-canvas"
        style={{ width: canvas, height: part.height }}
        data-tracing={traced ? "" : undefined}
      >
        <Lines bracket={bracket} part={part} size={size} traced={traced} />
        {part.rounds.map(({ round, matches }, column) => (
          <h4
            key={round.id}
            className="bx-br-round"
            style={{ left: column * (tileW + gutter), width: tileW }}
          >
            {roomy ? round.name : (bracket.codes.get(round.id) ?? round.short)}
            {/* The days it was played, where the plates below no longer say them. */}
            {roomy && matches.length && matches.every((m) => m.status === "finished") ? (
              <small>{days(matches, board)}</small>
            ) : null}
          </h4>
        ))}
        {part.third ? (
          <h4
            className="bx-br-round"
            data-k="third"
            style={{ left: part.third.x, top: part.third.y - HEAD, width: tileW }}
          >
            Third place
          </h4>
        ) : null}
        {drawnIn(part).map((placed) => (
          <Plate key={placed.match.id} {...{ bracket, size, placed, board, traced, onPoint }} />
        ))}
      </div>
    </section>
  );
}
