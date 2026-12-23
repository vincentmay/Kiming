import { type Infer, v } from "convex/values";
import type { Tenure } from "@bearing/domain";
import type { QueryCtx } from "../../_generated/server";
import { competitorOf } from "../rows";
import { competitor, tenure } from "../validators";
import { bare } from "./history";
import { squadPlace, squadView } from "./squads";

// ---------------------------------------------------------------------------------------------
// What the screens read

/**
 * A team's stretches, the players' others around them, and the teams and players they name. A
 * League team's page also gets its squad as Leaguepedia has it now (`squad`), and a player's
 * page where the player stands in the squads of their teams (`places`).
 */
export const bundle = v.object({
  main: v.array(tenure),
  around: v.array(tenure),
  competitors: v.array(competitor),
  squad: v.optional(squadView),
  places: v.optional(v.array(squadPlace)),
});

type Bundle = Infer<typeof bundle>;

export const EMPTY: Bundle = { main: [], around: [], competitors: [] };

/** Stretches of one team, as far back as the store has them. */
export const TEAM_TENURES = 400;

/** Players of a team whose other stretches are read, the latest to move first. */
export const NEIGHBOURS = 40;

/** Teams and players read by name for one answer. */
export const PEOPLE = 300;

/** The latest day a stretch speaks of. */
export const latest = (t: Tenure) => t.to ?? t.from ?? "";

export async function withPeople(
  ctx: QueryCtx,
  main: Tenure[],
  around: Tenure[],
  more: string[] = [],
): Promise<Bundle> {
  const ids = [
    ...new Set([...more, ...[...main, ...around].flatMap((t) => [t.player, t.team])]),
  ].slice(0, PEOPLE);
  const competitors = [];
  for (const id of ids) {
    const doc = await competitorOf(ctx, id);
    if (doc) competitors.push(doc);
  }
  return { main, around, competitors };
}

/** Every other stretch of these players, outside the stretches already had. */
export async function aroundOf(ctx: QueryCtx, players: string[], had: Set<string>, each: number) {
  const out: Tenure[] = [];
  for (const player of players) {
    const rows = await ctx.db
      .query("tenures")
      .withIndex("by_player_and_from", (q) => q.eq("player", player))
      .take(each);
    for (const row of rows) if (!had.has(row.id)) out.push(bare(row));
  }
  return out;
}
