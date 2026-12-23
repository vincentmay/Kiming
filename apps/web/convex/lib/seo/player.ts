import type { Team } from "@bearing/domain";
import { playerPage, SITE } from "@bearing/domain/seo";
import { Reader } from "../share/reader";
import { type Answer, MISSING } from "./answer";

export async function aPlayer(r: Reader, id: string): Promise<Answer> {
  const doc = await r.competitor(id);
  if (!doc || doc.kind !== "player") return MISSING;
  const stints = await r.ctx.db
    .query("stints")
    .withIndex("by_doc_playerId", (q) => q.eq("doc.playerId", id))
    .take(30);
  const teams: { team: Team; role?: string; from?: string; to?: string }[] = [];
  for (const { doc: stint } of stints) {
    const c = await r.competitor(stint.teamId);
    if (c?.kind === "team")
      teams.push({ team: c, role: stint.role || undefined, from: stint.from, to: stint.to });
  }
  // The team of now first, then the latest left.
  teams.sort((x, y) => Number(!!x.to) - Number(!!y.to) || (y.to ?? "").localeCompare(x.to ?? ""));
  return {
    state: "ok",
    page: playerPage(SITE, {
      player: doc,
      disciplines: await r.disciplines(),
      teams,
      events: [],
    }),
    follow: [id, ...teams.filter((t) => !t.to).map((t) => t.team.id)],
  };
}
