import { seasonById } from "@bearing/domain/seasons";
import { seasonPage, SITE } from "@bearing/domain/seo";
import { rowOf } from "../rows";
import { Reader } from "../share/reader";
import { type Answer, MISSING } from "./answer";

export async function aSeason(r: Reader, id: string): Promise<Answer> {
  const rules = seasonById(id);
  if (!rules) return MISSING;
  const row = await rowOf(r.ctx, "seasons", id);
  const events = [];
  for (const { tournament: key } of (row?.events ?? []).slice(-12)) {
    const t = await r.tournament(key);
    if (t) events.push({ id: t.id, name: t.name, start: t.start, end: t.end });
  }
  return {
    state: "ok",
    page: seasonPage(SITE, {
      season: {
        id: rules.id,
        name: rules.name,
        year: rules.year,
        steps: rules.steps.map((s) => ({ name: s.name })),
        rules: rules.rules,
      },
      disciplines: await r.disciplines(),
      events,
    }),
  };
}
