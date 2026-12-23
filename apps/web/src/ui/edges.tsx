import { ChevronLeft, ChevronRight } from "lucide-react";
import { type RefObject, useEffect, useLayoutEffect, useState } from "react";

/**
 * Which ends of a row that is pushed sideways have more beyond them: "start", "end", "both", or
 * nothing where it all fits. The row fades out at those ends, so that a name cut off at the edge
 * reads as more to come and not as a mistake.
 */
export function useEdges(ref: RefObject<HTMLElement | null>): string | undefined {
  const [edges, setEdges] = useState<string>();
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const look = () => {
      const left = box.scrollLeft > 2;
      const right = box.scrollLeft + box.clientWidth < box.scrollWidth - 2;
      setEdges(left && right ? "both" : left ? "start" : right ? "end" : undefined);
    };
    look();
    box.addEventListener("scroll", look, { passive: true });
    const watch = new ResizeObserver(look);
    watch.observe(box);
    return () => {
      box.removeEventListener("scroll", look);
      watch.disconnect();
    };
  }, [ref]);
  return edges;
}

/** With a mouse, a row pushed sideways has a button at each end that has more beyond it. */
export function Nudges({ of, edges }: { of: RefObject<HTMLElement | null>; edges?: string }) {
  const push = (way: 1 | -1) =>
    of.current?.scrollBy({ left: way * of.current.clientWidth * 0.7, behavior: "smooth" });
  return (
    <>
      {edges === "start" || edges === "both" ? (
        <button
          type="button"
          className="bx-nudge"
          data-at="start"
          aria-label="Earlier"
          onClick={() => push(-1)}
        >
          <ChevronLeft size={18} aria-hidden />
        </button>
      ) : null}
      {edges === "end" || edges === "both" ? (
        <button
          type="button"
          className="bx-nudge"
          data-at="end"
          aria-label="Later"
          onClick={() => push(1)}
        >
          <ChevronRight size={18} aria-hidden />
        </button>
      ) : null}
    </>
  );
}

/**
 * On a narrow screen a row of picks is pushed along: it starts at the one being looked at, and
 * again once the lettering has loaded, which is wider or narrower than the one before it.
 */
export function useCentred(ref: RefObject<HTMLElement | null>, chosen: unknown) {
  useLayoutEffect(() => {
    let on = true;
    const box = ref.current;
    const centre = () => {
      const at = box?.querySelector<HTMLElement>("[aria-pressed='true'], [aria-current]");
      if (!on || !box || !at || box.scrollWidth <= box.clientWidth) return;
      const [inner, outer] = [at.getBoundingClientRect(), box.getBoundingClientRect()];
      box.scrollLeft += inner.left - outer.left - outer.width / 2 + inner.width / 2;
    };
    centre();
    // Names take their width with the font, and tiles say more once the matches are here: it is
    // centred again as they grow, until the viewer moves the line.
    const grown = new ResizeObserver(centre);
    for (const tile of box?.children ?? []) grown.observe(tile);
    const stop = () => {
      on = false;
      grown.disconnect();
    };
    const moves = ["pointerdown", "wheel", "touchstart"] as const;
    for (const move of moves) box?.addEventListener(move, stop, { passive: true, once: true });
    return () => {
      stop();
      for (const move of moves) box?.removeEventListener(move, stop);
    };
  }, [ref, chosen]);
}
