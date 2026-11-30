// GET /sitemap.xml: the list of the sitemaps, which between them name every page worth finding
// (`convex/seoHttp.ts`). Asked of the backend once in six hours at each Cloudflare location.

import { SITE } from "@bearing/domain/seo";
import { type Context, kept, storeOf } from "./_edge.js";

const KEEP = 6 * 60 * 60;

export function sitemapAnswer(context: Context, name: string): Promise<Response> {
  const origin = new URL(context.request.url).origin;
  return kept(
    context,
    `${origin}/__sitemap/${name}.xml`,
    { keep: KEEP, missing: true },
    // The addresses a sitemap lists are always on the host the site is known by.
    () =>
      fetch(`${storeOf(context.env)}/sitemap/${name}.xml?origin=${encodeURIComponent(SITE)}`, {
        signal: AbortSignal.timeout(20_000),
      }),
    () => ({ "Cache-Control": "public, max-age=3600" }),
  );
}

export function onRequestGet(context: Context): Promise<Response> {
  return sitemapAnswer(context, "index");
}
