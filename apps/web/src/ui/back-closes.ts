import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

/** How many things that Back closes are open now. */
let shown = 0;

/** An entry left behind (a link inside was followed, then Back) leads on to the page under it. */
if (typeof window !== "undefined")
  window.addEventListener("popstate", (event) => {
    if ((event.state as { over?: boolean } | null)?.over && !shown) window.history.back();
  });

/**
 * Search on a phone fills the screen as a page does, and a sheet lies over one: Back closes
 * them and leaves the page under them as it was. The entry is put into the browser's own history
 * past the router, for which nothing has moved. Returns what to call before something inside
 * replaces that entry.
 */
export function useBackCloses(open: boolean, close: () => void): () => void {
  const router = useRouter();
  const kept = useRef(false);
  // The step back that closing takes, put off for a moment: where it closes only to open
  // again at once (React does so in development), its entry stays.
  const step = useRef<number | undefined>(undefined);
  const shut = useRef(close);
  shut.current = close;
  useEffect(() => {
    if (!open) return;
    kept.current = false;
    shown++;
    if (step.current === undefined)
      History.prototype.pushState.call(window.history, { ...window.history.state, over: true }, "");
    window.clearTimeout(step.current);
    step.current = undefined;
    const pop = () => {
      kept.current = true;
      shut.current();
    };
    window.addEventListener("popstate", pop);
    return () => {
      shown--;
      window.removeEventListener("popstate", pop);
      if (kept.current) return;
      step.current = window.setTimeout(() => {
        step.current = undefined;
        // Followed by a link inside, the page has its own entry on top: there is nothing to undo.
        if ((window.history.state as { over?: boolean } | null)?.over) window.history.back();
      });
    };
  }, [open]);
  return () => {
    kept.current = true;
    // The router counts no step for the entry it is about to replace: told here, the page opened
    // is one step on from the one it was opened over, and its way back names that page.
    const here = router.history.location.state as { __TSR_index?: number };
    if ((window.history.state as { over?: boolean } | null)?.over)
      here.__TSR_index = (here.__TSR_index ?? 0) + 1;
  };
}
