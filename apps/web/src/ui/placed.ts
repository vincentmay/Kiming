import { useLayoutEffect } from "react";

/**
 * A pane of glass put at the foot of the page, placed under the button that opens it: its right
 * edge on the button's, and never past the side of the screen. The top cards that such buttons
 * mostly sit in cut off whatever reaches past their edge, so the pane cannot sit inside them.
 */
export function usePlaced(
  shown: boolean,
  button: { current: HTMLElement | null },
  menu: { current: HTMLElement | null },
) {
  useLayoutEffect(() => {
    const pane = menu.current;
    const anchor = button.current;
    if (!shown || !pane || !anchor) return;
    const place = () => {
      const r = anchor.getBoundingClientRect();
      // Measured from the left, against the width the page shows: a page that is a little too
      // wide for a phone makes the window wider than what is seen of it.
      const room = document.documentElement.clientWidth - pane.offsetWidth - 16;
      // Above the button where there is no room under it, and room over it.
      const up =
        r.bottom + 10 + pane.offsetHeight > innerHeight - 16 &&
        r.top - 10 - pane.offsetHeight >= 16;
      pane.style.top = `${up ? r.top - 10 - pane.offsetHeight : r.bottom + 10}px`;
      pane.style.transformOrigin = up ? "calc(100% - 16px) 100%" : "";
      // Under its button's right edge; for a button near the left side, under its left edge.
      const right = r.right - pane.offsetWidth;
      pane.style.left = `${Math.max(16, Math.min(right >= 16 ? right : r.left, room))}px`;
      pane.style.right = "auto";
    };
    place();
    addEventListener("resize", place);
    addEventListener("scroll", place, true);
    return () => {
      removeEventListener("resize", place);
      removeEventListener("scroll", place, true);
    };
  }, [shown, button, menu]);
}
