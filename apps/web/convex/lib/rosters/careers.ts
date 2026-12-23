import { isoDay } from "@bearing/domain/days";
import type { LpSpan } from "@bearing/domain/leaguepedia";
import {
  careerPlacesUrl,
  careerSpansUrl,
  careerStatsUrl,
  type LpCareerPlace,
  type LpCareerStats,
  type LpRename,
  pageKey,
  PLACES_PLAYERS,
  readCareerEvents,
  readCareerSpans,
  renamesUrl,
  STATS_PLAYERS,
  teamIdIn,
} from "@bearing/domain/leaguepedia-career";
import { internal } from "../../_generated/api";
import type { ActionCtx } from "../../_generated/server";
import { ask } from "../league/leaguepedia";
import { pause } from "../wait";
import { BREATH } from "./wiki";

/** A player's wiki page, by Kiming's id (`lppage:<id>`), and the day they were last asked (`lpcareer:<id>`). */
export const PAGE = "lppage:";

export const CAREER = "lpcareer:";

/** Every row of a question, reading on past 500 rows, three answers at most; null if the wiki failed. */
async function askAll<T>(address: (offset: number) => string): Promise<T[] | null> {
  const out: T[] = [];
  for (let page = 0; page < 3; page++) {
    await pause(BREATH);
    const rows = await ask<T>(address(page * 500));
    if (!rows) return null;
    out.push(...rows);
    if (rows.length < 500) return out;
  }
  return out;
}

/**
 * The careers of up to `count` League players: their stretches, the renames of their teams,
 * the sums of their games at every event, and their events' final places. About seven
 * questions for ten players, three seconds apart. A player whose answers did not all come is
 * left for another day; the others are written.
 */
export async function careersFromWiki(
  ctx: ActionCtx,
  moved: string[],
  count: number,
): Promise<void> {
  const today = isoDay(Date.now());
  const wanted = await ctx.runQuery(internal.rosters.careerState, { moved, count, today });
  if (!wanted.length) return;
  const pages = wanted.map((w) => w.page);
  const spanRows = await askAll<LpSpan>((offset) => careerSpansUrl(pages, offset));
  if (!spanRows) return;
  const teamNames = [...new Set(spanRows.map((r) => r.team).filter(Boolean))];
  await pause(BREATH);
  const renames = teamNames.length ? await ask<LpRename>(renamesUrl(teamNames.slice(0, 80))) : [];
  if (!renames) return;
  const stats: LpCareerStats[] = [];
  const statsDone = new Set<string>();
  for (let i = 0; i < pages.length; i += STATS_PLAYERS) {
    const chunk = pages.slice(i, i + STATS_PLAYERS);
    const rows = await askAll<LpCareerStats>((offset) => careerStatsUrl(chunk, offset));
    if (!rows) break;
    stats.push(...rows);
    for (const p of chunk) statsDone.add(pageKey(p));
  }
  const places: LpCareerPlace[] = [];
  const placesDone = new Set<string>();
  for (let i = 0; i < pages.length; i += PLACES_PLAYERS) {
    const chunk = pages.slice(i, i + PLACES_PLAYERS);
    const rows = await askAll<LpCareerPlace>((offset) => careerPlacesUrl(chunk, offset));
    if (!rows) break;
    places.push(...rows);
    for (const p of chunk) placesDone.add(pageKey(p));
  }
  // Kiming's ids for the teams the wiki names, where it has them.
  const named = [...new Set([...teamNames, ...stats.map((s) => s.team)])].slice(0, 60);
  const teams = named.length
    ? await ctx.runQuery(internal.rosters.teamsNamed, { names: named })
    : [];
  const teamId = teamIdIn(teams);
  const spans = readCareerSpans(spanRows, renames, teamId);
  const events = readCareerEvents(stats, places, teamId);
  for (const w of wanted) {
    const key = pageKey(w.page);
    if (!statsDone.has(key) || !placesDone.has(key)) continue;
    await ctx.runMutation(internal.rosters.putCareer, {
      player: w.player,
      page: w.page,
      spans: spans.get(key) ?? [],
      events: events.get(key) ?? [],
      today,
    });
  }
}
