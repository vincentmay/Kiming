import type { Organization, Player, Team } from "@bearing/domain";
import { orgPage, SITE } from "@bearing/domain/seo";
import { Reader } from "../share/reader";
import { type Answer, MISSING } from "./answer";

export async function anOrg(r: Reader, id: string): Promise<Answer> {
  const found: Organization | undefined = (await r.ctx.db.query("organizations").take(2000)).find(
    (o) => o.doc.id === id,
  )?.doc;
  if (!found) return MISSING;
  const rows = await r.ctx.db
    .query("competitors")
    .withIndex("by_doc_orgId", (q) => q.eq("doc.orgId", id))
    .take(60);
  const all = rows.map((x) => x.doc);
  return {
    state: "ok",
    page: orgPage(SITE, {
      org: found,
      disciplines: await r.disciplines(),
      teams: all.filter((c): c is Team => c.kind === "team"),
      players: all.filter((c): c is Player => c.kind === "player"),
    }),
  };
}
