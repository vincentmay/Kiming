/**
 * What a page of Kiming says of itself to something that reads it without running the app: a
 * search engine, a preview, a reader with scripts switched off.
 *
 * Two halves. The head (`headOf`): a page's title and description, worked out the same way by
 * the app in the browser and by the backend, so that both say the same. And the page written
 * out (`matchPage`, `teamPage`, …): the same facts the app's screen shows, as plain HTML with
 * links, and as schema.org data. The backend builds those from the store (`convex/seo.ts`) and
 * the site puts them into the page it answers with (`functions/_middleware.ts`).
 *
 * Every kind of page has its file (`match-page.ts`, …), written with the parts in `html.ts`,
 * `rows.ts` and `schema.ts`.
 *
 * Nothing here reads a clock or a store: every function is given what it writes about.
 */
export { addressOf, cleanPath, partsOf, pathOf } from "./address.ts";
export { eventPage } from "./event-page.ts";
export { type FrontData, homePage, plainPage, schedulePage } from "./front-pages.ts";
export { headOf, nameOfCompetitor } from "./head.ts";
export { matchPage } from "./match-page.ts";
export { orgPage } from "./org-page.ts";
export { playerPage } from "./player-page.ts";
export { rankingPage, rankingsPage } from "./ranking-pages.ts";
export { rowOf, type SeoRow, UPCOMING_MARK, upcomingSection } from "./rows.ts";
export { seasonPage } from "./season-page.ts";
export { BRAND, type SeoPage, SITE, WRITING } from "./site.ts";
export { sitemapIndexOf, sitemapOf } from "./sitemap.ts";
export { teamPage } from "./team-page.ts";
