import type { Discipline, Player } from "@bearing/domain";
import { DAY } from "@bearing/domain/days";
import type { SeoPage } from "@bearing/domain/seo";
import type { QueryCtx } from "../../_generated/server";
import { Reader } from "../share/reader";

/**
 * What is known of a page: the page; that the store has no such thing; that it has none, but the
 * app puts such a page together itself; or that the store cannot be read just now, which says
 * nothing about the page.
 */
export type Answer =
  | { state: "loading" }
  | { state: "missing" }
  | { state: "app" }
  | {
      state: "ok";
      page: SeoPage;
      /** Whose coming matches belong on the page: the team, or the player and their team. */
      follow?: string[];
      /** A match or an event that has long been over: its page hardly changes any more. */
      settled?: boolean;
    };

export const LOADING = { state: "loading" } as const;

export const MISSING = { state: "missing" } as const;

/** A week: how long after its end the page of a match or an event is taken as settled. */
export const CORRECTED = 7 * DAY;

export async function games(ctx: QueryCtx): Promise<Discipline[]> {
  return (await ctx.db.query("disciplines").take(50)).map((d) => d.doc);
}

/** The players in a team now, a dozen at most. */
export async function playersOf(r: Reader, team: string): Promise<Player[]> {
  const stints = await r.ctx.db
    .query("stints")
    .withIndex("by_doc_teamId", (q) => q.eq("doc.teamId", team))
    .take(60);
  const out: Player[] = [];
  for (const { doc } of stints) {
    if (doc.to || out.length >= 12) continue;
    const c = await r.competitor(doc.playerId);
    if (c?.kind === "player") out.push({ ...c, role: c.role ?? doc.role });
  }
  return out;
}
