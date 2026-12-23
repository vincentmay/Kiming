import type { Competitor, Match, Player } from "@bearing/domain";
import { matchPage, SITE } from "@bearing/domain/seo";
import { Reader } from "../share/reader";
import { stored } from "../store/meetings";
import { type Answer, CORRECTED, MISSING, playersOf } from "./answer";

export async function aMatch(r: Reader, id: string): Promise<Answer> {
  const doc = await r.match(id);
  const event = doc ? await r.tournament(doc.tournamentId) : undefined;
  if (!doc || !event) return MISSING;
  const sides: (Competitor | undefined)[] = [];
  for (const side of doc.sides.slice(0, 8))
    sides.push(side.competitorId ? await r.competitor(side.competitorId) : undefined);
  const rosters: Player[][] = [];
  for (const c of sides)
    rosters.push(c?.kind === "team" && sides.length === 2 ? await playersOf(r, c.id) : []);
  const [a, b] = sides;
  // The latest meetings are what the page lists: no more of the record is read than that.
  const meetings = sides.length === 2 && a && b ? await stored(r.ctx, a.id, b.id, 24) : [];
  // What happened inside each game is the app's to show; the page written out says who won
  // what, which the lighter match already does.
  const light: Match = {
    ...doc,
    games: doc.games.map(({ label, status, scores, points, winner, detail, firstSide }) => ({
      label,
      status,
      scores,
      points,
      winner,
      detail,
      firstSide,
    })),
  };
  return {
    state: "ok",
    page: matchPage(SITE, {
      match: light,
      event,
      disciplines: await r.disciplines(),
      sides,
      rosters,
      meetings: meetings.filter((m) => m.id !== id).slice(0, 20),
    }),
    settled: doc.status === "finished" && Date.parse(doc.scheduledAt) < r.now - CORRECTED,
  };
}
