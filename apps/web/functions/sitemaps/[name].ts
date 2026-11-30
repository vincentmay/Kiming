// GET /sitemaps/<name>.xml: one sitemap: the fixed pages, the matches around today, or one of
// the kept lists of teams, players, events and settled matches (`convex/seoHttp.ts`).

import type { Context } from "../_edge.js";
import { sitemapAnswer } from "../sitemap.xml.js";

export function onRequestGet(context: Context): Promise<Response> {
  const name = String(context.params.name ?? "").match(/^([a-z0-9-]{1,40})\.xml$/)?.[1];
  if (!name) return Promise.resolve(new Response("Not found", { status: 404 }));
  return sitemapAnswer(context, name);
}
