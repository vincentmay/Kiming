// The addresses the site asks for a page written out and for the sitemaps (see `seo.ts`):
//
//   /seo?path=/team/<id>&origin=https://…&share=team/<id>
//                                           what the page at that address says of itself
//   /sitemap/index.xml                      the list of the sitemaps
//   /sitemap/<name>.xml                     one sitemap
//
// Asked by the app's own server at Cloudflare (`functions/_middleware.ts`), which keeps each
// answer for as long as `Cache-Control` here says.
//
// The matches being played and still to come, for the first page, the schedule and the sitemap
// of what is on, are the parts of the world's snapshot (`world.live`, `world.matchSpan`) that
// the store works out and keeps for every screen, asked for here by the same names. A team's or
// a player's page needs a few of those to come and is asked for far more often: it takes them
// from a small row of their own (`seo.coming`). Both hold the events every screen reads at once
// (tiers S to B); a team that plays only below them has its page without its coming matches.
import type { Match } from "@bearing/domain";
import { DAY } from "@bearing/domain/days";
import { SEASONS } from "@bearing/domain/seasons";
import {
  cleanPath,
  partsOf,
  pathOf,
  plainPage,
  type SeoPage,
  SITE,
  sitemapIndexOf,
  sitemapOf,
} from "@bearing/domain/seo";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { clockOf } from "./lib/seo/ahead";
import { ahead, front, playsIn, withUpcoming } from "./lib/seo/front";
import { pagesOfNow } from "./lib/seo/now";
import { isPage } from "./lib/seo/pages";
import { json, later, originOf, shareOf, told, xml } from "./lib/seo/site";
import { previewOf } from "./lib/share/card";
import { LATE } from "./lib/share/reader";
import { type ShareCard, TICK } from "./lib/share/types";

export const page = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const origin = originOf(url);
  const path = cleanPath(url.searchParams.get("path") ?? "");
  if (!path.startsWith("/") || path.length > 300) return json({ missing: true }, 404, 0);

  if (path === "/" || path === "/schedule") return front(ctx, path);
  const share = shareOf(url);
  const clock = Date.now();
  const now = Math.floor(clock / TICK) * TICK;
  const fixed = path === "/rankings" ? null : plainPage(path);
  if (fixed) {
    // A comparison is the one such page with a card: it is titled by who is compared.
    if (!share) return told(fixed, null);
    const { found, card } = await ctx.runQuery(internal.seo.page, { share, now });
    if (found?.state === "loading") return later();
    const preview = card && previewOf(card as ShareCard, origin, share.id);
    const head = preview?.title
      ? {
          ...fixed.head,
          title: `${preview.title} · Kiming`,
          description: preview.description ?? "",
        }
      : fixed.head;
    return told({ ...fixed, head }, preview);
  }

  const parts = path.split("/").length;
  const { kind, id } = path === "/rankings" ? { kind: "rankings", id: "all" } : partsOf(path);
  // A game of the chess archive is a page the app reads from the history files (R2), not from
  // the store: nothing is written out for it, and nothing says it is not there.
  if (kind === "game" && /^[A-Za-z0-9_-]{8,16}$/.test(id ?? "") && parts === 3)
    return json({ page: null, share: null }, 200, 86_400);
  // Only a kind of page there is: not whatever else an object answers to by name.
  if (!isPage(kind) || !id || (parts !== 3 && path !== "/rankings"))
    return json({ missing: true }, 404, 3600);

  const next = kind === "team" || kind === "player" ? await ahead(ctx, clock) : undefined;
  if (next === null) return later();
  const at = next ? clockOf(next.sample, clock) : 0;
  const after = (time: number) =>
    ((next?.matches ?? []) as Match[]).filter((m) => Date.parse(m.scheduledAt) > time);
  const { found, card, picture } = await ctx.runQuery(internal.seo.page, {
    page: { kind, id },
    share,
    now,
    // A team's own only, so that the store's answer for a page does not hang on all the others.
    ahead: kind === "team" ? after(at).filter((m) => playsIn(m, [id])) : undefined,
  });
  if (!found || found.state === "loading") return later();
  if (found.state === "missing") return json({ missing: true }, 404, 600);
  const preview = card && share ? previewOf(card as ShareCard, origin, share.id, picture) : null;
  // Nothing is written out for a page the app makes up itself; it may have a preview.
  if (found.state === "app")
    return preview ? told(null, preview) : json({ page: null, share: null }, 200, 3600);
  const whole =
    found.follow && next
      ? // One that began a while ago may still be on.
        await withUpcoming(ctx, found.page, found.follow, after(at - LATE), next.disciplines)
      : (found.page as SeoPage);
  return told(whole, preview, found.settled);
});

/**
 * How many lists of matches the sitemap names: the latest, some twenty thousand matches. The
 * older ones are still reached by the links from the pages of teams, players and events; named
 * here, a hundred thousand old matches would be most of what a search engine comes to read.
 */
const MATCH_LISTS = 4;

const STATIC_PATHS = ["/", "/schedule", "/rankings"];

export const sitemap = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const name = url.pathname.match(/^\/sitemap\/([a-z0-9-]+)\.xml$/)?.[1];
  if (!name) return new Response("Not found", { status: 404 });

  if (name === "index") {
    const lists = await ctx.runQuery(internal.seo.lists, {});
    return xml(
      sitemapIndexOf(SITE, [
        "pages",
        "now",
        ...lists.flatMap((l) =>
          Array.from({ length: l.count }, (_, n) => `${l.kind}-${n}`).slice(
            l.kind === "match" ? -MATCH_LISTS : 0,
          ),
        ),
      ]),
      6 * 3600,
    );
  }
  if (name === "pages") {
    const others = await ctx.runQuery(internal.seo.others, {});
    return xml(
      sitemapOf(SITE, [
        ...STATIC_PATHS,
        ...others.games.map((g) => `/ranking/${g}`),
        ...SEASONS.map((s) => `/season/${encodeURIComponent(s.id)}`),
        ...others.orgs.map((o) => `/org/${encodeURIComponent(o)}`),
      ]),
      86_400,
    );
  }
  if (name === "now") {
    const paths = await pagesOfNow(ctx, 14 * DAY);
    return paths ? xml(sitemapOf(SITE, paths), 3600) : later();
  }
  const part = name.match(/^(match|team|player|tournament)-(\d{1,4})$/);
  if (!part) return new Response("Not found", { status: 404 });
  const kind = part[1] as "match" | "team" | "player" | "tournament";
  const ids = await ctx.runQuery(internal.seo.shard, { kind, n: Number(part[2]) });
  if (!ids) return new Response("Not found", { status: 404 });
  return xml(
    sitemapOf(
      SITE,
      ids.map((id) => pathOf(kind, id)),
    ),
    6 * 3600,
  );
});
