import type { Match } from "@bearing/domain";
import { pathOf } from "@bearing/domain/seo";
import { internal } from "../../_generated/api";
import type { ActionCtx } from "../../_generated/server";
import { clockOf } from "./ahead";
import { matchesFrom } from "./front";

/** A match with a page worth finding: between sides that are all known, and not taken out. */
const findable = (m: Match) =>
  !m.withdrawn && m.sides.length >= 2 && m.sides.every((s) => !!s.competitorId);

/**
 * The pages about what is on: the matches being played and those from `back` ago to `ahead`
 * from now, and their events. Null while the store is being loaded.
 */
export async function pagesOfNow(
  ctx: ActionCtx,
  back: number,
  ahead = Infinity,
): Promise<string[] | null> {
  const now = Date.now();
  const base = await ctx.runQuery(internal.seo.base, {});
  if (!base) return null;
  const clock = clockOf(base.sample, now);
  const all = await matchesFrom(ctx, base.sample, now, clock - back);
  const known = [...all.live, ...all.settled].filter(
    (m) => findable(m) && Date.parse(m.scheduledAt) < clock + ahead,
  );
  return [
    ...new Set([
      ...known.map((m) => pathOf("tournament", m.tournamentId)),
      ...known.map((m) => pathOf("match", m.id)),
    ]),
  ];
}
