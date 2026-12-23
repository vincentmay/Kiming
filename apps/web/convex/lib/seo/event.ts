import type { Competitor, Match } from "@bearing/domain";
import { DAY } from "@bearing/domain/days";
import { eventPage, nameOfCompetitor, SITE } from "@bearing/domain/seo";
import { Reader } from "../share/reader";
import { type Answer, CORRECTED, MISSING } from "./answer";

/** How many of an event's matches and of its field a page written out names. */
const EVENT_MATCHES = 40;

const EVENT_FIELD = 64;

export async function anEvent(r: Reader, id: string): Promise<Answer> {
  const doc = await r.tournament(id);
  if (!doc) return MISSING;
  const participants: Competitor[] = [];
  for (const key of doc.participantIds.slice(0, EVENT_FIELD)) {
    const c = await r.competitor(key);
    if (c) participants.push(c);
  }
  // The latest rounds say the most: who is still in it, and who won.
  const ids = doc.stages.flatMap((s) => s.rounds.flatMap((x) => x.matchIds)).slice(-EVENT_MATCHES);
  const matches: Match[] = [];
  for (const key of ids) {
    const m = await r.match(key);
    if (m)
      matches.push({
        ...m,
        games: m.games.map(({ label, status, scores, points, winner }) => ({
          label,
          status,
          scores,
          points,
          winner,
        })),
      });
  }
  const names: Record<string, string> = {};
  for (const c of participants) names[c.id] = nameOfCompetitor(c);
  const wanted = new Set([
    ...matches.flatMap((m) => m.sides.flatMap((s) => (s.competitorId ? [s.competitorId] : []))),
    ...(doc.placements ?? []).flatMap((p) => p.competitorIds),
    ...(doc.standings ?? []).slice(0, 40).map((s) => s.competitorId),
  ]);
  let asked = 0;
  for (const key of wanted) {
    if (names[key] || asked >= 120) continue;
    asked++;
    const c = await r.competitor(key);
    if (c) names[key] = nameOfCompetitor(c);
  }
  const over = Date.parse(doc.end) + DAY;
  return {
    state: "ok",
    settled: over < r.now - CORRECTED,
    page: eventPage(SITE, {
      event: doc,
      disciplines: await r.disciplines(),
      participants,
      more: Math.max(0, doc.participantIds.length - participants.length),
      matches,
      names,
      state: r.now < Date.parse(doc.start) ? "upcoming" : r.now > over ? "final" : "live",
    }),
  };
}
