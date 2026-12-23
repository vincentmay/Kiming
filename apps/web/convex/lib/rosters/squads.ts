import { type Infer, v } from "convex/values";
import type { Squad, SquadMember, SquadMove } from "@bearing/domain";
import { isoDay } from "@bearing/domain/days";
import { nameKey } from "@bearing/domain/leaguepedia";
import {
  changesUrl,
  contractsUrl,
  type LpContract,
  type LpNow,
  type LpNowChange,
  nowUrl,
  readSquad,
  SQUAD_TEAMS,
  squadSince,
} from "@bearing/domain/leaguepedia-roster";
import { internal } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import type { ActionCtx, MutationCtx, QueryCtx } from "../../_generated/server";
import { competitorOf } from "../rows";
import { ask } from "../sources/leaguepedia";
import { squad, squadMember, squadMove } from "../validators";
import { pause } from "../wait";

const BREATH = 3000;

/** Batches of `SQUAD_TEAMS` teams asked in one run. */
const BATCHES = 3;

/** A team the wiki's changes have not touched is asked again after a week. */
export const STALE_DAYS = 7;

/** The day each team was last asked, by Kiming's id. */
export const ASKED = "lpsquad:";

export const teamRef = v.object({
  id: v.string(),
  name: v.string(),
  short: v.string(),
  wiki: v.string(),
});

export type TeamRef = Infer<typeof teamRef>;

/** Kiming's ids for the people a squad names: the team's own players first, then by name. */
export async function withIds(ctx: MutationCtx, s: Squad): Promise<Squad> {
  const stints = await ctx.db
    .query("stints")
    .withIndex("by_doc_teamId", (q) => q.eq("doc.teamId", s.team))
    .take(150);
  const byName = new Map<string, string>();
  for (const id of new Set(stints.map((r) => r.doc.playerId))) {
    const c = await competitorOf(ctx, id);
    if (c?.kind === "player") byName.set(nameKey(c.handle), id);
  }
  const names = [...new Set([...s.members, ...s.moves].map((x) => nameKey(x.name)))];
  for (const name of names.filter((n) => !byName.has(n)).slice(0, 30)) {
    const found = await ctx.db
      .query("competitors")
      .withSearchIndex("search_doc_handle", (q) => q.search("doc.handle", name))
      .take(8);
    // Another League player of the same name would make it a guess: only one will do.
    const hits = found.filter(
      (r) =>
        r.doc.kind === "player" && r.doc.discipline === "lol" && nameKey(r.doc.handle) === name,
    );
    if (hits.length === 1) byName.set(name, hits[0]!.key);
  }
  const id = <T extends SquadMember | SquadMove>(x: T): T => {
    const player = byName.get(nameKey(x.name));
    return player ? { ...x, player } : x;
  };
  return { ...s, members: s.members.map(id), moves: s.moves.map(id) };
}

/** Every row of a question, reading on past 500 rows, three answers at most; null if the wiki failed. */
async function askAll<T>(address: (offset: number) => string): Promise<T[] | null> {
  const out: T[] = [];
  for (let page = 0; page < 3; page++) {
    if (page) await pause(BREATH);
    const rows = await ask<T>(address(page * 500));
    if (!rows) return null;
    out.push(...rows);
    if (rows.length < 500) return out;
  }
  return out;
}

/**
 * The squads of up to three batches of League teams, those the wiki's changes touched first
 * (`touched`). A batch whose three answers did not all come is left for another day.
 */
export async function squadsFromWiki(ctx: ActionCtx, touched: TeamRef[]): Promise<void> {
  const today = isoDay(Date.now());
  const since = squadSince(today);
  const queue: TeamRef[] = await ctx.runQuery(internal.squads.squadState, {
    touched,
    count: BATCHES * SQUAD_TEAMS,
    today,
  });
  for (let i = 0; i < queue.length; i += SQUAD_TEAMS) {
    const batch = queue.slice(i, i + SQUAD_TEAMS);
    const names = [...new Set(batch.map((t) => t.wiki))];
    await pause(BREATH);
    const now = await askAll<LpNow>(() => nowUrl(names, since));
    if (!now) return;
    await pause(BREATH);
    const contracts = await askAll<LpContract>((offset) => contractsUrl(names, offset));
    if (!contracts) return;
    await pause(BREATH);
    const changes = await askAll<LpNowChange>(() => changesUrl(names, since));
    if (!changes) return;
    await ctx.runMutation(internal.squads.putSquads, {
      squads: batch.map((t) => readSquad(t, { now, contracts, changes }, since)),
      asked: batch.map((t) => t.id),
      today,
    });
  }
}

// ---------------------------------------------------------------------------------------------
// What the screens read

/** A team's squad as the screens get it, or null where the wiki has none. */
export const squadView = v.union(v.null(), squad);

/** The squad of one team, without the database's own fields. */
export async function squadOf(ctx: QueryCtx, team: string): Promise<Squad | null> {
  const row = await ctx.db
    .query("squads")
    .withIndex("by_team", (q) => q.eq("team", team))
    .first();
  if (!row) return null;
  return { team: row.team, page: row.page, members: row.members, moves: row.moves };
}

/** One person's place in squads: where they are now, and what was announced of them. */
export const squadPlace = v.object({
  team: v.string(),
  page: v.string(),
  member: v.optional(squadMember),
  moves: v.array(squadMove),
});

/** Where a player stands in the squads of these teams, as the wiki has it. */
export async function placesOf(
  ctx: QueryCtx,
  player: string,
  teams: string[],
): Promise<Infer<typeof squadPlace>[]> {
  const out: Infer<typeof squadPlace>[] = [];
  for (const team of teams.slice(0, 8)) {
    const s: Doc<"squads"> | null = await ctx.db
      .query("squads")
      .withIndex("by_team", (q) => q.eq("team", team))
      .first();
    if (!s) continue;
    const member = s.members.find((m) => m.player === player);
    const moves = s.moves.filter((m) => m.player === player);
    if (member || moves.length) out.push({ team, page: s.page, ...(member && { member }), moves });
  }
  return out;
}
