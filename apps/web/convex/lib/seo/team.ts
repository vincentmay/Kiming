import { SITE, teamPage } from "@bearing/domain/seo";
import { rowOf } from "../rows";
import { Reader } from "../share/reader";
import { type Answer, MISSING, playersOf } from "./answer";

export async function aTeam(r: Reader, id: string): Promise<Answer> {
  const doc = await r.competitor(id);
  if (!doc || doc.kind !== "team") return MISSING;
  const [history, rating, rankings] = await Promise.all([
    rowOf(r.ctx, "histories", id),
    r.rating(id),
    r.rankings(),
  ]);
  const table = rankings.find(
    (x) => x.discipline === doc.discipline && x.entries.some((e) => e.competitorId === id),
  );
  const at = table?.entries.findIndex((e) => e.competitorId === id) ?? -1;
  const entry = at >= 0 ? table!.entries[at]! : undefined;
  return {
    state: "ok",
    page: teamPage(SITE, {
      team: doc,
      disciplines: await r.disciplines(),
      players: await playersOf(r, id),
      history: (history?.games ?? []).slice(0, 40),
      rating: rating ? { rating: rating.rating, rank: rating.rank } : undefined,
      ranked:
        table && entry
          ? { title: table.title, rank: entry.rank ?? at + 1, points: entry.points }
          : undefined,
      events: [],
    }),
    follow: [id],
  };
}
