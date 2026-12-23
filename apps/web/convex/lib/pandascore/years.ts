import { PANDA_GAMES } from "@bearing/domain/pandascore";
import { internal } from "../../_generated/api";
import type { ActionCtx } from "../../_generated/server";
import { Allowance, get } from "./requests";

/** The first year asked for; PandaScore's records begin some years later. */
export const FLOOR = 2012;

const RANK = ["s", "a", "b", "c", "d"];

/** An edition as `/{game}/series/past` lists it: only what the history needs. */
interface PastSerie {
  id: number;
  tournaments?: { tier?: string | null; has_bracket?: boolean | null }[];
}

/** An edition waiting to be read: its id, its tier (0 is S) and what reading it costs. */
type Waiting = [id: number, rank: number, cost: number];

/** One game's year: the editions still to be read, in order, and when the list was made. */
export interface Year {
  at: number;
  items: Waiting[];
  /** Nothing listed for this year: PandaScore reaches no further back for this game. */
  end?: boolean;
}

/**
 * A year's editions in the order they are read: the top tier first; within a tier, as listed
 * (the latest first). What reading one costs is known from the listing: its stages, one request
 * for each roster and each bracket, one for its matches.
 */
export function yearOf(series: PastSerie[], at: number): Year {
  const items = series.map((s): Waiting => {
    const stages = s.tournaments ?? [];
    const ranks = stages.map((t) => RANK.indexOf(t.tier ?? "")).filter((r) => r >= 0);
    const rank = ranks.length ? Math.min(...ranks) : RANK.length - 1;
    const brackets = stages.filter((t) => t.has_bracket !== false).length;
    return [s.id, rank, 2 + stages.length + brackets];
  });
  return { at, items: items.sort((a, b) => a[1] - b[1]) };
}

export function parseYear(hash: string | undefined): Year | undefined {
  try {
    const year = JSON.parse(hash ?? "") as Year;
    return Array.isArray(year.items) ? year : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The next editions to read, across every game: the newest year that has any left, and in it
 * the top tier first. Editions the hourly sync follows are left until it no longer does.
 */
export function nextUp(
  years: Map<string, Year>,
  followed: Set<number>,
  year: number,
): { game: string; id: number; cost: number }[] {
  const out: { game: string; id: number; cost: number; rank: number }[] = [];
  for (const game of PANDA_GAMES) {
    const list = years.get(`${game.slug}:${year}`);
    for (const [id, rank, cost] of list?.items ?? [])
      if (!followed.has(id)) out.push({ game: game.slug, id, cost, rank });
  }
  return out.sort((a, b) => a.rank - b.rank).map(({ game, id, cost }) => ({ game, id, cost }));
}

/** Every edition of one game's year, a hundred to a page, those already read left out. */
export async function listYear(
  ctx: ActionCtx,
  key: string,
  game: string,
  year: number,
  allowance: Allowance,
): Promise<Year> {
  const series: PastSerie[] = [];
  for (let page = 1; page <= 40; page++) {
    const batch = await get<PastSerie[]>(
      `/${game}/series/past?filter[year]=${year}&sort=-begin_at&per_page=100&page=${page}`,
      key,
      allowance,
    );
    series.push(...(batch ?? []));
    if (!batch || batch.length < 100) break;
  }
  if (!series.length) return { at: Date.now(), items: [], end: true };
  const read = new Set<number>(
    await ctx.runQuery(internal.pandascore.historyRead, { ids: series.map((s) => s.id) }),
  );
  return yearOf(
    series.filter((s) => !read.has(s.id)),
    Date.now(),
  );
}
