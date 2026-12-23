import { Undo2 } from "lucide-react";
import { type RefObject, useEffect, useRef, useState } from "react";
import { MARKS } from "./judge";
import type { Judged } from "./judged";
import { type Walk, numbered } from "./walk";

/**
 * Keeps the move being shown (`aria-current`) in sight within its list, without moving the page;
 * again when the list changes its size, as it does once the engine's panel over it is filled,
 * and when what is written in it does (`content`).
 */
function useInSight(list: RefObject<HTMLOListElement | null>, at: number, content: string) {
  const [size, setSize] = useState(0);
  useEffect(() => {
    const box = list.current;
    if (!box) return;
    const measure = () => setSize(box.clientHeight + box.clientWidth + box.scrollWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    // The moves grow as the font and the engine's marks arrive, and push the last one out.
    if (box.firstElementChild) observer.observe(box.firstElementChild);
    return () => observer.disconnect();
  }, [list]);
  const placed = useRef(false);
  useEffect(() => {
    const box = list.current;
    const el = box?.querySelector<HTMLElement>("[aria-current]");
    // Before the first move the list stands at its start.
    if (box && !el && at === 0) box.scrollTo({ top: 0, left: 0, behavior: "smooth" });
    if (!el || !box) return;
    const [inner, outer] = [el.getBoundingClientRect(), box.getBoundingClientRect()];
    // Opened at its move, not on the way to it: only a step taken by the viewer glides.
    const behavior = placed.current ? "smooth" : "auto";
    const timer = setTimeout(() => (placed.current = true), 1500);
    if (inner.top < outer.top || inner.bottom > outer.bottom)
      box.scrollTo({
        top: box.scrollTop + inner.top - outer.top - outer.height / 2,
        behavior,
      });
    if (inner.left < outer.left || inner.right > outer.right)
      box.scrollTo({
        left: box.scrollLeft + inner.left - outer.left - outer.width / 2,
        behavior,
      });
    return () => clearTimeout(timer);
  }, [list, at, size, content]);
}

/** The game's moves in two columns, with what each gave away and the first that was new. */
export function MoveList({
  walk,
  marks,
  opening,
  novelty,
  noveltySaid,
}: {
  walk: Walk;
  marks: Judged["marks"];
  opening?: string;
  /** The move no game before had made, counted from one. */
  novelty?: number;
  noveltySaid: string;
}) {
  const { plies, own, base, go } = walk;
  const list = useRef<HTMLOListElement>(null);
  useInSight(list, base, `${marks.filter(Boolean).length}|${novelty}`);
  const code = opening && /^[A-E]\d\d /.test(opening) ? opening.slice(0, 3) : undefined;
  return (
    <>
      <div className="bx-cap" data-part="moves">
        <span>Moves</span>
        {opening ? (
          <span className="bx-chess-opening" title={opening}>
            {code ? <i>{code}</i> : null}
            {code ? opening.slice(4) : opening}
          </span>
        ) : null}
      </div>
      <ol className="bx-moves" data-part="moves" ref={list} data-dim={own ? "" : undefined}>
        {Array.from({ length: Math.ceil(plies.length / 2) }, (_, n) => (
          <li key={n}>
            <i className="bx-num">{n + 1}</i>
            {[0, 1].map((half) => {
              const index = n * 2 + half;
              const ply = plies[index];
              const mark = marks[index];
              return ply ? (
                <button
                  key={half}
                  type="button"
                  aria-current={!own && base === index + 1 ? "step" : undefined}
                  data-branch={own && own.from === index + 1 ? "" : undefined}
                  onClick={() => go(index + 1)}
                >
                  {ply.san}
                  {novelty === index + 1 ? (
                    <sup className="bx-novelty" title={noveltySaid}>
                      N
                    </sup>
                  ) : null}
                  {mark ? (
                    <em data-mark={mark} title={MARKS[mark]}>
                      {mark}
                    </em>
                  ) : null}
                </button>
              ) : (
                <span key={half} />
              );
            })}
          </li>
        ))}
      </ol>
    </>
  );
}

/** The viewer's own line, move by move, and the way back to the game. */
export function OwnLine({ walk, live }: { walk: Walk; live: boolean }) {
  const { own, plies, goOwn } = walk;
  if (!own) return null;
  return (
    <>
      <div className="bx-cap" data-part="own">
        <span>Your line</span>
      </div>
      <div className="bx-ownline" data-part="own">
        <div>
          {own.plies.map((ply, i) => (
            <button
              key={i}
              type="button"
              aria-current={own.at === i + 1 ? "step" : undefined}
              onClick={() => goOwn(i + 1)}
            >
              <i>{numbered(own.from + i, i === 0)}</i>
              {ply.san}
            </button>
          ))}
        </div>
        {/* In a game being played, "Back to live" on the board is already the way back. */}
        {live && own.from >= plies.length ? null : (
          <button type="button" className="bx-ownline-back" onClick={() => goOwn()}>
            <Undo2 size={14} />
            Back to the game
          </button>
        )}
      </div>
    </>
  );
}
