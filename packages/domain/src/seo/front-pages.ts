import type { Discipline } from "../model.ts";
import { STATIC_HEADS } from "./head.ts";
import { article, day, esc, list, section, trail, ways, when } from "./html.ts";
import { type EventLine, eventLines, rowHtml, type SeoRow } from "./rows.ts";
import { BRAND, type SeoPage } from "./site.ts";

export interface FrontData {
  disciplines: Discipline[];
  live: SeoRow[];
  /** What is still to come, in order of time. */
  upcoming: SeoRow[];
  /** The events under way or about to begin. */
  events: EventLine[];
}

/** The matches of each day under the day's name. */
function byDay(rows: SeoRow[]): string {
  const days = new Map<string, SeoRow[]>();
  for (const row of rows) {
    const key = row.at.slice(0, 10);
    days.set(key, [...(days.get(key) ?? []), row]);
  }
  return [...days]
    .map(([key, on]) => `<h3>${when(key, day(key))}</h3>${list(on.map((r) => rowHtml(r)))}`)
    .join("");
}

/** The first page: what is on now and next. */
export function homePage(origin: string, data: FrontData): SeoPage {
  const head = STATIC_HEADS["/"]!;
  const html = article([
    `<h1>${BRAND}: esports and chess, in your time</h1>`,
    `<p>${esc(head.description)}</p>`,
    section("Live now", list(data.live.map((r) => rowHtml(r)))),
    section("Coming up", byDay(data.upcoming)),
    section("Events", eventLines(data.events)),
    ways(data.disciplines),
  ]);
  return {
    path: "/",
    head,
    html,
    data: [
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        name: BRAND,
        url: `${origin}/`,
        description: head.description,
        inLanguage: "en",
      },
    ],
    keep: 1800,
  };
}

export function schedulePage(origin: string, data: FrontData): SeoPage {
  const head = STATIC_HEADS["/schedule"]!;
  const crumbs = trail(origin, [{ name: "Schedule", path: "/schedule" }]);
  const html = article([
    crumbs.html,
    "<h1>Esports and chess schedule</h1>",
    `<p>${esc(head.description)}</p>`,
    section("Live now", list(data.live.map((r) => rowHtml(r)))),
    section("Upcoming matches", byDay(data.upcoming)),
    section("Events", eventLines(data.events)),
    ways(data.disciplines),
  ]);
  return { path: "/schedule", head, html, data: [crumbs.data], keep: 1800 };
}

/** A page that is the same for everyone and says nothing the store holds. */
export function plainPage(path: string): SeoPage | null {
  const head = STATIC_HEADS[path];
  return head ? { path, head, html: "", data: [], keep: 86_400 } : null;
}
