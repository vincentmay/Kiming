import type { Discipline } from "@bearing/domain";
import { nameOfCompetitor, rankingPage, rankingsPage, SITE } from "@bearing/domain/seo";
import { Reader } from "../share/reader";
import { type Answer, MISSING } from "./answer";

type Row = { rank: number; name: string; id?: string; kind: "team" | "player"; points: number };

/** One game's tables: the ranking somebody else keeps, and Kiming's own rating of its teams. */
async function tablesOf(r: Reader, d: Discipline, most: number) {
  const tables: { title: string; unit: string; rows: Row[] }[] = [];
  for (const doc of await r.rankings()) {
    if (doc.discipline !== d.id) continue;
    const rows: Row[] = [];
    for (const [i, e] of doc.entries.slice(0, most).entries()) {
      const c = e.competitorId ? await r.competitor(e.competitorId) : undefined;
      const name = c ? nameOfCompetitor(c) : e.name;
      if (!name) continue;
      rows.push({
        rank: e.rank ?? i + 1,
        name,
        id: c?.id,
        kind: c?.kind ?? d.competitor,
        points: e.points,
      });
    }
    if (rows.length) tables.push({ title: doc.title, unit: "points", rows });
  }
  // Chess: FIDE's top players by standard, rapid and blitz rating, as Kiming last put the lists
  // together (`fide.ts`).
  const fide =
    d.id === "chess"
      ? await r.ctx.db
          .query("fide")
          .withIndex("by_kind", (q) => q.eq("kind", "top"))
          .first()
      : null;
  if (fide?.kind === "top") {
    const names = new Map(fide.players.map((p) => [p.id, p.name]));
    for (const [title, places] of [
      ["FIDE rating", fide.standard],
      ["FIDE rapid rating", fide.rapid],
      ["FIDE blitz rating", fide.blitz],
    ] as const)
      if (places.length)
        tables.push({
          title,
          unit: "",
          rows: places.slice(0, most).map((p) => ({
            rank: p.rank,
            name: names.get(p.id) ?? p.id,
            id: p.id,
            kind: "player" as const,
            points: p.rating,
          })),
        });
  }
  const rated = await r.ctx.db
    .query("ratings")
    .withIndex("by_game_and_rank", (q) => q.eq("game", d.id).gte("rank", 1))
    .take(most);
  if (rated.length)
    tables.push({
      title: "Kiming rating",
      unit: "",
      rows: rated.map((x, i) => ({
        rank: x.rank ?? i + 1,
        name: x.name,
        id: x.team,
        kind: "team" as const,
        points: x.rating,
      })),
    });
  return tables;
}

export async function aRanking(r: Reader, id: string): Promise<Answer> {
  const disciplines = await r.disciplines();
  const d = disciplines.find((x) => x.id === id);
  if (!d) return MISSING;
  return {
    state: "ok",
    page: rankingPage(SITE, {
      discipline: d,
      disciplines,
      tables: await tablesOf(r, d, 50),
    }),
  };
}

/** A game's eras, for a game Kiming follows: a page the app reads from its history files (R2). */
export async function eras(r: Reader, id: string): Promise<Answer> {
  return (await r.discipline(id)) ? { state: "app" } : MISSING;
}

export async function everyRanking(r: Reader): Promise<Answer> {
  const disciplines = await r.disciplines();
  const tops = [];
  for (const d of disciplines) {
    const [first] = await tablesOf(r, d, 10);
    if (first) tops.push({ discipline: d, title: first.title, rows: first.rows });
  }
  return { state: "ok", page: rankingsPage(SITE, { disciplines, tops }) };
}
