import { PANDA_GAMES } from "@bearing/domain/pandascore";

export const PER_PAGE = 100;

/** The first year asked about; PandaScore's records begin some years later. */
export const FLOOR = 2010;

/** Requests an hour, unless `KIMING_BACKFILL_BUDGET` says otherwise, and never more than MOST. */
export const BUDGET = 210;

const MOST = 400;

/** A calendar year as PandaScore's range filter takes it. */
export function yearRange(year: number): string {
  return `range[begin_at]=${year}-01-01T00:00:00Z,${year}-12-31T23:59:59Z`;
}

/** Where one game's reading stands. */
export interface Cursor {
  /** The year being read, and its next page. */
  year: number;
  page: number;
  /** The year's count of series, as PandaScore gave it with the first page. */
  total?: number;
  /** The oldest year that had any series. */
  first?: number;
  /** Years in a row that had none: two end the game. */
  empty?: number;
  done?: boolean;
  /** Series new or changed in the store, all years together. */
  written?: number;
  /** Failed answers for the page in a row; three skip it. */
  failed?: number;
  /** When the last page was written. */
  at?: number;
}

export function cursorOf(hash: string | undefined, thisYear: number): Cursor {
  try {
    const c = JSON.parse(hash ?? "") as Partial<Cursor>;
    if (typeof c.year === "number" && typeof c.page === "number") return c as Cursor;
  } catch {
    // Nothing kept yet: begin with this year.
  }
  return { year: thisYear, page: 1 };
}

/**
 * The cursor after a page: the next page of the year, or the year before once this one is
 * read (a short page, or as many as the year's count), or the end after two empty years.
 */
export function nextCursor(c: Cursor, listed: number, total: number | undefined): Cursor {
  const count = total ?? c.total;
  const more = listed >= PER_PAGE && (count === undefined || c.page * PER_PAGE < count);
  if (more) return { ...c, page: c.page + 1, total: count, failed: undefined };
  const had = (count ?? 0) > 0 || listed > 0 || c.page > 1;
  const first = had ? c.year : c.first;
  const empty = had ? 0 : (c.empty ?? 0) + 1;
  const base = { ...c, first, empty, total: undefined, failed: undefined };
  if (empty >= 2 || c.year - 1 < FLOOR) return { ...base, page: 1, done: true };
  return { ...base, year: c.year - 1, page: 1 };
}

/** The game to read next: the one whose cursor is at the newest year, so they go together. */
export function nextGame(cursors: Map<string, Cursor>): string | undefined {
  let best: string | undefined;
  for (const { discipline } of PANDA_GAMES) {
    const c = cursors.get(discipline);
    if (!c || c.done) continue;
    if (best === undefined || c.year > cursors.get(best)!.year) best = discipline;
  }
  return best;
}

/** The hour's share: `KIMING_BACKFILL_BUDGET` where set, never more than MOST. */
export function budgetOf(asked?: number): number {
  const set = Number(process.env.KIMING_BACKFILL_BUDGET);
  const hour = Number.isFinite(set) && set > 0 ? set : BUDGET;
  return Math.max(0, Math.min(asked ?? hour, hour, MOST));
}

export type Census = Record<string, Record<string, number>>;

export function parseCensus(hash: string | undefined): Census | undefined {
  try {
    const c = JSON.parse(hash ?? "") as Census;
    return c && typeof c === "object" ? c : undefined;
  } catch {
    return undefined;
  }
}

/** Pages a game has left to read, from the census's count per year. */
export function pagesLeft(c: Cursor, years: Record<string, number>): number {
  if (c.done) return 0;
  let left = 0;
  for (const [y, n] of Object.entries(years)) {
    const year = Number(y);
    const pages = Math.ceil(n / PER_PAGE);
    if (year < c.year) left += pages;
    else if (year === c.year) left += Math.max(0, pages - (c.page - 1));
  }
  return left;
}
