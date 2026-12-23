import { type Infer, v } from "convex/values";
import { DAY, isoDay } from "@bearing/domain/days";
import {
  bestTeam,
  changesUrl,
  isTeam,
  type LpChange,
  type LpSpan,
  nameKey,
  readSpans,
  spansUrl,
} from "@bearing/domain/leaguepedia";
import { pageKey } from "@bearing/domain/leaguepedia-career";
import { internal } from "../../_generated/api";
import type { ActionCtx } from "../../_generated/server";
import { ask } from "../league/leaguepedia";
import { pause } from "../wait";

/** Leaguepedia: requests in one run, and teams asked about in one request. */
const WIKI_REQUESTS = 5;

/** Four teams' unbroken stretches, staff included, are some 350 rows: one answer holds them. */
const TEAMS_PER_REQUEST = 4;

/**
 * The teams asked about. Renamed on 2026-11-29, when the stretches came from `TenuresUnbroken`
 * instead of `Tenures`: every team is asked again, twenty-four a day.
 */
export const TEAM_ASKED = "lpteam2:";

export const BREATH = 3000;

// ---------------------------------------------------------------------------------------------
// Leaguepedia

export const teamRef = v.object({ id: v.string(), name: v.string(), short: v.string() });

/** A team with its page on the wiki. */
export const wikiTeam = teamRef.extend({ wiki: v.string() });

export type WikiTeam = Infer<typeof wikiTeam>;

/**
 * The pages of the players the wiki's changes name (`pageKey`), for their careers to be asked
 * again, and the teams those changes touched, for their squads (`squads.ts`).
 */
export async function fromWiki(ctx: ActionCtx): Promise<{ pages: string[]; teams: WikiTeam[] }> {
  const today = isoDay(Date.now());
  const state = await ctx.runQuery(internal.rosters.wikiState, {});
  const since = state.since ?? isoDay(Date.now() - 30 * DAY);
  const changes = await ask<LpChange>(changesUrl(since));
  // The wiki did not answer: another day.
  if (!changes) return { pages: [], teams: [] };
  const roles = new Map<string, string>();
  for (const c of changes)
    if (c.role && !roles.has(nameKey(c.player))) roles.set(nameKey(c.player), c.role);
  const touched = [...new Set(changes.map((c) => c.team).filter(Boolean))];
  const matched = touched.length
    ? await ctx.runQuery(internal.rosters.teamsNamed, { names: touched })
    : [];
  const queue = [
    ...matched,
    ...state.waiting
      .filter((t) => !matched.some((m) => m.id === t.id))
      .map((t) => ({ ...t, wiki: t.name })),
  ];
  const done: { team: string; dated: ReturnType<typeof readSpans> }[] = [];
  for (let requests = 1; requests < WIKI_REQUESTS && queue.length; requests++) {
    const batch = queue.splice(0, TEAMS_PER_REQUEST);
    await pause(BREATH);
    const rows = await ask<LpSpan>(spansUrl(batch.map((t) => t.wiki)));
    if (!rows) break;
    // A full answer may end part of the way through a team: those after it wait for a run of
    // their own.
    const full = rows.length >= 500 && batch.length > 1;
    const cut = full ? rows.at(-1)?.team : undefined;
    for (const t of batch) {
      const mine = rows.filter((r) => bestTeam(r.team, batch) === t);
      if (full && (!mine.length || (cut && isTeam(cut, t)))) continue;
      done.push({ team: t.id, dated: readSpans(mine, t, roles) });
    }
  }
  await ctx.runMutation(internal.rosters.putDated, { teams: done, since: today });
  return {
    pages: [...new Set(changes.map((c) => pageKey(c.player)).filter(Boolean))],
    teams: matched,
  };
}
