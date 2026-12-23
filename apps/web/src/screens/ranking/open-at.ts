import { useRouterState } from "@tanstack/react-router";
import { useEffect } from "react";

/** The visits whose table has been opened at the row asked for already. */
const SHOWN = new Set<string>();

/** Whatever the viewer moves the page by. */
const MOVES = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

/**
 * A link from a team's place opens the table at its row, the first time this visit is shown;
 * coming back to it goes to where the viewer was instead. `ready`: the row is in the table.
 */
export function useOpenAtRow(ready: boolean) {
  const visit = useRouterState({ select: (s) => s.location.state.__TSR_key ?? "" });
  useEffect(() => {
    if (!ready || SHOWN.has(visit)) return;
    const show = () => {
      SHOWN.add(visit);
      const row = document.querySelector(".bx-rr-row[data-at]");
      const y = row?.getBoundingClientRect().y ?? 0;
      if (row && (y < 80 || y > window.innerHeight - 120)) row.scrollIntoView({ block: "center" });
    };
    // A moment later, as arriving on a page puts it at its top first; and again while the rows
    // above it are still coming in, unless the viewer has begun to move.
    const timers = [80, 400, 1000].map((ms) => setTimeout(show, ms));
    const stop = () => timers.forEach(clearTimeout);
    for (const move of MOVES) addEventListener(move, stop, { passive: true, once: true });
    return () => {
      stop();
      for (const move of MOVES) removeEventListener(move, stop);
    };
  }, [ready, visit]);
}
