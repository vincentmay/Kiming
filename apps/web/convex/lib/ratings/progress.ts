import { DAY } from "@bearing/domain/days";
import { REACH } from "@bearing/domain/predict";

export const PER_PAGE = 100;

/**
 * Each look at what is new reads back a little past where the last one began, for the matches
 * that ended in the meantime but were listed late.
 */
const OVERLAP = DAY;

/**
 * Where a game's reading stands. A pass reads pages from the newest until it reaches `mark`,
 * the oldest end it still wants; `top` is the newest end it has seen, where the next pass will
 * stop. The first pass's mark is two years back, so it is the backfill; every pass after it
 * reads only what is new.
 */
export interface Progress {
  page: number;
  mark: number;
  top: number;
}

export function progressOf(hash: string | undefined, now: number): Progress {
  const floor = now - REACH;
  try {
    const p = JSON.parse(hash ?? "") as Partial<Progress>;
    if (typeof p.page === "number" && typeof p.mark === "number" && typeof p.top === "number")
      return { page: p.page, mark: Math.max(p.mark, floor), top: p.top };
  } catch {
    // Nothing kept yet, or something that is not ours: begin a first pass.
  }
  return { page: 1, mark: floor, top: 0 };
}

/**
 * Where a game's reading stands after one more page: the next page of the same pass, or, when
 * the page was the last there is or reached back past the mark, the first page of a new pass
 * that stops where this one began. `ends` are when the page's matches began, newest first;
 * null for a page that PandaScore would not give, which ends the pass too.
 */
export function nextProgress(
  progress: Progress,
  ends: number[] | null,
  /** How many matches the page had, dated or not; a short page is the last. */
  count = ends?.length ?? 0,
): { progress: Progress; over: boolean } {
  const top = Math.max(progress.top, ...(ends ?? []));
  const oldest = ends?.length ? Math.min(...ends) : undefined;
  const over = !ends || count < PER_PAGE || (oldest !== undefined && oldest < progress.mark);
  if (!over) return { progress: { ...progress, page: progress.page + 1, top }, over };
  return {
    progress: { page: 1, mark: top ? top - OVERLAP : progress.mark, top: 0 },
    over,
  };
}
