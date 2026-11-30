import type { Atlas } from "@bearing/domain";
import { seasonById } from "@bearing/domain/seasons";
import { BRAND, SITE, cleanPath, headOf } from "@bearing/domain/seo";
import { orgById } from "../bearing/orgs";

/**
 * What the page says of itself in the browser: its title (in the tab, the history, a bookmark),
 * its description and its one address. The site writes the same into the page it answers with
 * (`functions/_middleware.ts`); here they follow the viewer from page to page, worked out by
 * the same rules (`headOf`), so that a reader of the page as drawn finds what a reader of the
 * page as sent does.
 */

/** The address the app was opened at: what the site wrote into the page is about this one. */
const opened = cleanPath(location.pathname);

function meta(selector: string, make: () => HTMLElement): HTMLElement {
  const found = document.head.querySelector<HTMLElement>(selector);
  if (found) return found;
  const made = make();
  document.head.append(made);
  return made;
}

function named(name: string): HTMLElement {
  return meta(`meta[name="${name}"]`, () => {
    const el = document.createElement("meta");
    el.setAttribute("name", name);
    return el;
  });
}

export function sayHead(atlas: Atlas, path: string): void {
  // The app has drawn the page: the page the site wrote out beside it has done its part.
  document.querySelector("[data-pre]")?.remove();
  const clean = cleanPath(path);
  const head = headOf(clean, {
    discipline: (id) =>
      (atlas.world.allDisciplines ?? atlas.world.disciplines).find((d) => d.id === id),
    competitor: (id) => atlas.competitor(id),
    tournament: (id) => atlas.tournament(id),
    match: (id) => atlas.match(id),
    organization: (id) => orgById(atlas, id),
    season: (id) => seasonById(id),
  });
  // Something not read yet: on the page the app was opened at, what the site wrote stands;
  // on any other, nothing is known but the name of the app.
  if (!head && clean === opened) return;

  document.title = head?.title ?? BRAND;
  if (head) named("description").setAttribute("content", head.description);
  const canonical = meta('link[rel="canonical"]', () => {
    const el = document.createElement("link");
    el.setAttribute("rel", "canonical");
    return el;
  });
  canonical.setAttribute("href", `${SITE}${clean}`);
  document.head
    .querySelector('meta[property="og:url"]')
    ?.setAttribute("content", `${SITE}${clean}`);

  // Whether the page is one to be found. A copy of the site on another host never is, and the
  // site has said so itself.
  const robots = document.head.querySelector('meta[name="robots"]');
  if (location.origin === SITE) {
    if (head?.noindex) named("robots").setAttribute("content", "noindex");
    else robots?.remove();
  }

  // The description of the page the app was opened at says nothing of the page shown now.
  if (clean !== opened)
    for (const data of document.head.querySelectorAll('script[type="application/ld+json"]'))
      data.remove();
}
