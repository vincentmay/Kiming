import type { Atlas } from "@bearing/domain";
import { seasonById } from "@bearing/domain/seasons";
import { BRAND, SITE, addressOf, headOf } from "@bearing/domain/seo";
import { useEffect } from "react";
import { orgById } from "../bearing/orgs";

/**
 * What the page says of itself in the browser: its title (in the tab, the history, a bookmark),
 * its description and its one address. The site writes the same into the page it answers with
 * (`functions/_middleware.ts`); here they follow the viewer from page to page, worked out by
 * the same rules (`headOf`), so that a reader of the page as drawn finds what a reader of the
 * page as sent does.
 */

/** The address the app was opened at: what the site wrote into the page is about this one. */
const opened = addressOf(location.pathname);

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

/** What a page that only itself knows the name of (a game of the archive) is called. */
let own: string | undefined;

export function useOwnTitle(title: string | undefined): void {
  useEffect(() => {
    own = title && `${title} · ${BRAND}`;
    if (own) document.title = own;
    return () => {
      own = undefined;
    };
  }, [title]);
}

export function sayHead(atlas: Atlas, path: string): void {
  const address = addressOf(path);
  const first = address === opened;
  const head = headOf(address, {
    discipline: (id) =>
      (atlas.world.allDisciplines ?? atlas.world.disciplines).find((d) => d.id === id),
    competitor: (id) => atlas.competitor(id),
    tournament: (id) => atlas.tournament(id),
    match: (id) => atlas.match(id),
    organization: (id) => orgById(atlas, id),
    season: (id) => seasonById(id),
  });
  // Something not read yet: on the page the app was opened at, what the site wrote stands,
  // the written-out page with it; on any other, nothing is known but the name of the app.
  if (!head && first) return;
  // The app knows what the page is about and is drawing it: the page the site wrote out
  // beside it has done its part.
  document.querySelector("[data-pre]")?.remove();

  document.title = head?.title ?? own ?? BRAND;
  if (head) named("description").setAttribute("content", head.description);

  // The page's one address. On the page the app was opened at the site has said it, and it is
  // left as the site said it; a page that is nobody's search result has none.
  const canonical = document.head.querySelector('link[rel="canonical"]');
  if (!head || head.noindex) canonical?.remove();
  else if (!first || !canonical) {
    const link =
      canonical ??
      meta('link[rel="canonical"]', () => {
        const el = document.createElement("link");
        el.setAttribute("rel", "canonical");
        return el;
      });
    link.setAttribute("href", `${SITE}${address}`);
  }
  if (!first)
    document.head
      .querySelector('meta[property="og:url"]')
      ?.setAttribute("content", `${SITE}${address}`);

  // Whether the page is one to be found. A copy of the site on another host never is, and the
  // site has said so itself.
  if (location.origin === SITE) {
    if (head?.noindex) named("robots").setAttribute("content", "noindex");
    else document.head.querySelector('meta[name="robots"]')?.remove();
  }

  // The description of the page the app was opened at says nothing of the page shown now.
  if (!first)
    for (const data of document.head.querySelectorAll('script[type="application/ld+json"]'))
      data.remove();
}
