import { useSyncExternalStore } from "react";

const ROOM = "(min-width: 1100px) and (min-height: 720px)";

/** True when the window has room for the large card: wide enough, and not short. */
export function useRoom(): boolean {
  return useSyncExternalStore(
    (listener) => {
      const query = window.matchMedia(ROOM);
      query.addEventListener("change", listener);
      return () => query.removeEventListener("change", listener);
    },
    () => window.matchMedia(ROOM).matches,
    () => false,
  );
}
