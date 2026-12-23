import type { Discipline } from "../model.ts";
import { pathOf } from "./address.ts";
import { noun, rankingHead, STATIC_HEADS } from "./head.ts";
import { a, article, esc, list, section, trail, ways } from "./html.ts";
import type { SeoPage } from "./site.ts";

interface RankingData {
  discipline: Discipline;
  disciplines: Discipline[];
  tables: {
    title: string;
    unit: string;
    rows: { rank: number; name: string; id?: string; kind: "team" | "player"; points: number }[];
  }[];
}

export function rankingPage(origin: string, data: RankingData): SeoPage {
  const d = data.discipline;
  const path = pathOf("ranking", d.id);
  const head = rankingHead(d);
  const crumbs = trail(origin, [
    { name: "Rankings", path: "/rankings" },
    { name: d.name, path },
  ]);
  const html = article([
    crumbs.html,
    `<h1>${esc(d.name)} ${noun(d)} rankings</h1>`,
    `<p>${esc(head.description)}</p>`,
    ...data.tables.map((t) =>
      section(
        t.title,
        list(
          t.rows.map(
            (r) =>
              `${r.rank}. ${r.id ? a(pathOf(r.kind, r.id), r.name) : esc(r.name)} · ${esc(Math.round(r.points))} ${esc(t.unit)}`,
          ),
        ),
      ),
    ),
    ways(data.disciplines),
  ]);
  const first = data.tables[0];
  return {
    path,
    head,
    html,
    data: [
      ...(first
        ? [
            {
              "@context": "https://schema.org",
              "@type": "ItemList",
              name: `${d.name}: ${first.title}`,
              numberOfItems: first.rows.length,
              itemListElement: first.rows.slice(0, 50).map((r) => ({
                "@type": "ListItem",
                position: r.rank,
                name: r.name,
                ...(r.id ? { url: `${origin}${pathOf(r.kind, r.id)}` } : {}),
              })),
            },
          ]
        : []),
      crumbs.data,
    ],
    keep: 6 * 3600,
  };
}

interface RankingsData {
  disciplines: Discipline[];
  /** Each game's best few, by the table it is best known by. */
  tops: { discipline: Discipline; title: string; rows: RankingData["tables"][number]["rows"] }[];
}

export function rankingsPage(origin: string, data: RankingsData): SeoPage {
  const head = STATIC_HEADS["/rankings"]!;
  const crumbs = trail(origin, [{ name: "Rankings", path: "/rankings" }]);
  const html = article([
    crumbs.html,
    "<h1>Esports and chess rankings</h1>",
    `<p>${esc(head.description)}</p>`,
    ...data.tops.map(
      (t) =>
        `<section><h2>${a(pathOf("ranking", t.discipline.id), `${t.discipline.name} rankings`)}</h2><p>${esc(t.title)}</p>${list(
          t.rows.map((r) => `${r.rank}. ${r.id ? a(pathOf(r.kind, r.id), r.name) : esc(r.name)}`),
        )}</section>`,
    ),
    ways(data.disciplines),
  ]);
  return { path: "/rankings", head, html, data: [crumbs.data], keep: 6 * 3600 };
}
