import type { Infer } from "convex/values";
import type { Doc } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { alertSwitches } from "../validators";

export type Switches = Infer<typeof alertSwitches>;

export type Kind = keyof Switches;

/**
 * What following a team, a player or an organisation sends until the account says otherwise:
 * everything about them, one alert as each match begins, its result, and who joins or leaves.
 * "Starts soon" would be a second alert for the same match, so it is asked for.
 */
export const PEOPLE: Switches = { soon: false, live: true, result: true, moves: true };

/** An event has many matches: each is said as it begins, and nothing more unless asked for. */
export const EVENTS: Switches = { soon: false, live: true, result: false, moves: false };

/** The shape of `alertDefaults` rows this code writes; older rows are read as the defaults. */
export const VERSION = 2;

/**
 * An account's defaults: for teams, players and organisations; for events; and whether it hides
 * scores. `hide` is null until one of its devices has said: Hide scores is chosen on a device,
 * and a result is held back until the account's choice is known.
 */
export interface Defaults {
  people: Switches;
  events: Switches;
  hide: boolean | null;
}

export const switchesOf = (s: Switches): Switches => ({
  soon: s.soon,
  live: s.live,
  result: s.result,
  moves: s.moves ?? false,
});

export async function defaultsRow(ctx: QueryCtx | MutationCtx, user: string) {
  return ctx.db
    .query("alertDefaults")
    .withIndex("by_user", (q) => q.eq("user", user))
    .first();
}

export async function defaultsOf(ctx: QueryCtx | MutationCtx, user: string): Promise<Defaults> {
  const row = await defaultsRow(ctx, user);
  if (!row) return { people: PEOPLE, events: EVENTS, hide: null };
  if (row.v !== VERSION) {
    // Saved before teams and events had defaults of their own: one set for every follow. Its
    // "starts soon" and "live" were chosen and still hold; result and moves are the new ones.
    const kept = { soon: row.soon, live: row.live };
    return { people: { ...PEOPLE, ...kept }, events: { ...EVENTS, ...kept }, hide: null };
  }
  return {
    people: switchesOf(row),
    events: row.events ? { ...switchesOf(row.events), moves: false } : EVENTS,
    hide: row.hide ?? null,
  };
}

/** Which defaults a follow of this kind takes; none for a game, which sends nothing. */
export function groupOf(kind: Doc<"follows">["kind"]): "people" | "events" | null {
  return kind === "discipline" ? null : kind === "tournament" ? "events" : "people";
}
