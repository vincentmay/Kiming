import type { Discipline } from "../model.ts";
import { pathOf } from "./address.ts";
import { seasonHead } from "./head.ts";
import { article, esc, list, section, trail, ways } from "./html.ts";
import { eventLines } from "./rows.ts";
import type { SeoPage } from "./site.ts";

interface SeasonData {
  season: { id: string; name: string; year: number; steps: { name: string }[]; rules?: string };
  disciplines: Discipline[];
  events: { id: string; name: string; start: string; end: string }[];
}

export function seasonPage(origin: string, data: SeasonData): SeoPage {
  const { season } = data;
  const path = pathOf("season", season.id);
  const head = seasonHead(season);
  const crumbs = trail(origin, [{ name: season.name, path }]);
  const html = article([
    crumbs.html,
    `<h1>${esc(season.name)}</h1>`,
    `<p>${esc(head.description)}</p>`,
    section(
      "Steps",
      list(
        season.steps.map((s) => esc(s.name)),
        true,
      ),
    ),
    section("Events", eventLines(data.events)),
    ways(data.disciplines),
  ]);
  return { path, head, html, data: [crumbs.data], keep: 86_400 };
}
