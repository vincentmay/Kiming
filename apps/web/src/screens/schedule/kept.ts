import { useMemo } from "react";
import type { Atlas } from "@bearing/domain";
import type { Times } from "~/view/time";
import { ownOf } from "./own";

/** The matches kept in the browser, by the day they are on: all of them, or only the viewer's. */
export function useKept(atlas: Atlas, times: Times, now: number, mineOnly: boolean) {
  const own = useMemo(() => ownOf(atlas), [atlas]);
  // Every match the choice of what to show leaves, with the day it is on.
  const wanted = useMemo(
    () =>
      atlas.world.matches
        .filter((m) => !mineOnly || own.yours(m))
        .map((match) => ({ match, on: times.dayKey(match.scheduledAt) })),
    [atlas, own, mineOnly, times],
  );
  const counts = useMemo(() => {
    const all = new Map<string, number>();
    const yours = new Map<string, number>();
    for (const { match, on } of wanted) {
      all.set(on, (all.get(on) ?? 0) + 1);
      if (own.yours(match)) yours.set(on, (yours.get(on) ?? 0) + 1);
    }
    return { all, own: yours };
  }, [wanted, own]);
  /** The days with a match, in order. */
  const played = [...counts.all.keys()].sort();
  const matchesOn = (is: (on: string) => boolean) =>
    wanted
      .filter((w) => is(w.on))
      .map((w) => w.match)
      .sort((x, y) => x.scheduledAt.localeCompare(y.scheduledAt));
  // The browser holds the matches of the last weeks: of a day before the first of them nothing
  // is known here, which is not the same as nothing played.
  const heldFrom = useMemo(() => {
    const starts = atlas.world.matches.map((m) => m.scheduledAt);
    return times.dayKey(starts.reduce((a, b) => (b < a ? b : a), new Date(now).toISOString()));
  }, [atlas, now, times]);
  return { own, wanted, counts, played, matchesOn, heldFrom };
}
