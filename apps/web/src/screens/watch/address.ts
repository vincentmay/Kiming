import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import type { Atlas, Match } from "@bearing/domain";

/** What the multi-view's address says of what is shown. */
export interface WatchSearch {
  /** One event: its live games and the boards of the round under way. */
  e?: string;
  /** The games the viewer chose to see, by id, in place of all of them. */
  m?: string;
  /** Games added to those shown by themselves (a board beyond the top ones), by id. */
  a?: string;
  /** Games taken off the screen, by id. */
  x?: string;
  /** The game in focus. */
  f?: string;
  /** "live": the games that are over are left out. */
  only?: "live";
}

/** A list as an address writes it. */
export const listOf = (s: string | undefined) => (s ? s.split(",").filter(Boolean) : []);

/** The same without one of its entries. */
export const without = (list: string[], id: string) =>
  list.filter((x) => x !== id).join(",") || undefined;

/** Whether the viewer changed what is shown by itself. */
export const isChosen = ({ m, a, x }: WatchSearch) => !!(m || a || x);

/** The games last chosen for the wall of everything, for as long as the tab is open. */
const WALL = "kiming.wall.v1";

type Wall = Pick<WatchSearch, "m" | "a" | "x" | "only">;

function readWall(): Wall | undefined {
  try {
    const kept = JSON.parse(sessionStorage.getItem(WALL) ?? "null") as Wall | null;
    return kept && Object.values(kept).some(Boolean) ? kept : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Coming back to the wall by its plain address finds it as it was left. Of games that are gone
 * by then nothing is asked: an exact list of which none is left is dropped.
 */
export function useWallKept(search: WatchSearch, candidates: Match[], atlas: Atlas) {
  const { e, m, a, x, only } = search;
  const navigate = useNavigate();
  const chosen = isChosen(search);
  const settled = useRef(false);
  useEffect(() => {
    if (e || !candidates.length) return;
    if (!settled.current) {
      settled.current = true;
      const kept = chosen || only ? undefined : readWall();
      const left = kept?.m ? listOf(kept.m).filter((id) => atlas.match(id)) : [];
      if (kept && (!kept.m || left.length)) {
        void navigate({
          to: "/watch",
          search: (s: WatchSearch) => ({ ...s, ...kept, ...(kept.m && { m: left.join(",") }) }),
          replace: true,
        });
        return;
      }
    }
    try {
      sessionStorage.setItem(WALL, JSON.stringify({ m, a, x, only }));
    } catch {
      // Private windows keep nothing: the wall then starts over.
    }
  }, [e, m, a, x, only, chosen, candidates.length, atlas, navigate]);
}
