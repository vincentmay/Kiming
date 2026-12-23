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
import { eventsSince, matchSpans, matchesSince } from "@bearing/domain/freshness";
import { SEASONS } from "@bearing/domain/seasons";
import {
  type FrontData,
  type SeoPage,
  type SeoRow,
  SITE,
  UPCOMING_MARK,
  cleanPath,
  homePage,
  partsOf,
  pathOf,
  plainPage,
  rowOf,
  schedulePage,
  sitemapIndexOf,
  sitemapOf,
  upcomingSection,
} from "@bearing/domain/seo";
import { PAGE_KEPT, SHARE_KINDS, type ShareKind } from "@bearing/domain/share";
import { api, internal } from "./_generated/api";
import { type ActionCtx, httpAction } from "./_generated/server";
import { LOOK_AGAIN, clockOf, isPage } from "./seo";
import { LATE, type ShareCard, TICK, previewOf } from "./lib/share/card";
import { DAY, isoDay } from "@bearing/domain/days";

/**
 * Where the site answered from, as it says: the address it is known by, or a copy of it on
 * Cloudflare's own addresses for the project or on a developer's machine. It is used for one
 * thing, the address of a preview's standing picture, which a copy serves itself. Any other name is
 * taken for the site's own: the pages are written with the site's address whoever asks, so a
 * made-up name has nothing worked out for it.
 */
function originOf(url: URL): string {
  const given = url.searchParams.get("origin") ?? "";
  return /^https:\/\/([a-z0-9-]+\.)?bearing-1ev\.pages\.dev$/.test(given) ||
    /^http:\/\/(localhost|127\.0\.0\.1):\d{2,5}$/.test(given)
    ? given
    : SITE;
}

function json(body: unknown, status: number, keep: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": keep > 0 ? `public, max-age=${keep}` : "no-store",
      // Said on every answer from here: a "not found" without it is not this code speaking (a
      // backend that does not have it yet), and says nothing about the page.
      "X-Kiming-Seo": "1",
    },
  });
}

/** The store cannot be read just now: said so that nothing keeps the answer. */
const later = () =>
  new Response("Kiming is being updated. Ask again in a moment.", {
    status: 503,
    headers: { "Retry-After": "30", "Cache-Control": "no-store" },
  });

/** What a preview of the page says, and its picture. */
type Preview = ReturnType<typeof previewOf>;

/**
 * The card the site names (`share=<kind>/<id>`, the id as it stands in an address). A comparison
 * and a ranking opened on one of its tables have a card of their own, which the page's path does
 * not say; so the site says which card it means.
 */
function shareOf(url: URL): { kind: ShareKind; id: string } | undefined {
  const given = url.searchParams.get("share") ?? "";
  const cut = given.indexOf("/");
  const kind = given.slice(0, cut) as ShareKind;
  const raw = given.slice(cut + 1);
  if (cut < 1 || !SHARE_KINDS.includes(kind) || !raw || raw.length > 300 || raw.includes("/"))
    return undefined;
  try {
    return { kind, id: decodeURIComponent(raw) };
  } catch {
    return undefined;
  }
}

/**
 * What the site is given for one address: the page written out, its preview, or both. A page
 * that hardly changes any more (`settled`) may be kept for weeks, any other for as long as the
 * shorter of the two allows.
 */
function told(page: SeoPage | null, preview: Preview | null, settled = false): Response {
  const { keep: previewKeep, ...share } = preview ?? { keep: Infinity };
  // An event is described with its picture: its source's, else the one of its preview.
  const image = (d: Record<string, unknown>) =>
    d["@type"] === "SportsEvent" &&
    preview &&
    (!d.image || String(d.image).startsWith(`${SITE}/share/`))
      ? { ...d, image: preview.image }
      : d;
  const body = {
    page: page && {
      path: page.path,
      title: page.head.title,
      description: page.head.description,
      noindex: !!page.head.noindex,
      html: page.html,
      data: page.data.map(image),
    },
    share: preview ? share : null,
  };
  return json(body, 200, settled ? PAGE_KEPT : Math.min(page?.keep ?? 3600, previewKeep));
}

/**
 * The matches being played, and those from `since` on that are not: the same parts of the
 * world's snapshot every screen is given, so the store answers from what it has kept.
 */
async function matchesFrom(
  ctx: ActionCtx,
  sample: number | null,
  now: number,
  since: number,
): Promise<{ live: Match[]; settled: Match[] }> {
  const live = ctx.runQuery(api.world.live, {});
  if (sample !== null) {
    const clock = clockOf(sample, now);
    const settled = await ctx.runQuery(api.world.settled, { since: matchesSince(clock) });
    return { live: await live, settled: settled.filter((m) => Date.parse(m.scheduledAt) >= since) };
  }
  const spans = matchSpans(matchesSince(now), now).filter((s) => (s.to ?? Infinity) > since);
  const parts = await Promise.all(spans.map((s) => ctx.runQuery(internal.world.matchSpan, s)));
  const seen = new Set<string>();
  const settled = parts.flat().filter((m) => {
    if (seen.has(m.id) || Date.parse(m.scheduledAt) < since) return false;
    seen.add(m.id);
    return true;
  });
  return { live: await live, settled };
}

/** Still to come: not begun, not taken out of its event. */
const coming = (clock: number) => (m: Match) =>
  m.status === "scheduled" && !m.withdrawn && !m.lapsed && Date.parse(m.scheduledAt) > clock;

/** An event as a line of a match names it. */
type Named = { id: string; name: string; discipline: string };

/**
 * The events every screen reads at once that are under way or still to come: the same part of
 * the world's snapshot the edge is given (`lib/world/snapshot.ts`), so the store answers from what it kept.
 * None on the sample, whose events are read with its matches' names.
 */
async function openEvents(ctx: ActionCtx, sample: number | null, now: number) {
  if (sample !== null) return [];
  return ctx.runQuery(internal.world.frameEvents, {
    since: eventsSince(now),
    today: isoDay(Math.floor(now / DAY) * DAY),
    open: true,
  });
}

/**
 * Matches as lines, with the names of who plays and of the event each belongs to. The events
 * are the ones given, already at hand; only an event not among them is read, and a whole
 * event is a large row.
 */
async function rows(
  ctx: ActionCtx,
  matches: Match[],
  games: Map<string, string>,
  known: Named[],
): Promise<SeoRow[]> {
  if (!matches.length) return [];
  const events = new Map<string, Named>(known.map((e) => [e.id, e]));
  const competitors = [
    ...new Set(
      matches.flatMap((m) => m.sides.flatMap((s) => (s.competitorId ? [s.competitorId] : []))),
    ),
  ].sort();
  const tournaments = [...new Set(matches.map((m) => m.tournamentId))]
    .filter((id) => !events.has(id))
    .sort()
    .slice(0, 12);
  const details = await ctx.runQuery(internal.calendars.details, { competitors, tournaments });
  const names = Object.fromEntries(details.names.map((n) => [n.id, n.name]));
  for (const e of details.events) events.set(e.id, e);
  return matches.map((m) => {
    const event = events.get(m.tournamentId);
    return rowOf(
      m,
      names,
      event ? { id: event.id, name: event.name } : undefined,
      event ? games.get(event.discipline) : undefined,
    );
  });
}

const gamesOf = (disciplines: { id: string; name: string }[]) =>
  new Map(disciplines.map((d) => [d.id, d.name]));

/** The first page or the schedule: what is on, and what comes in the next days. */
async function front(ctx: ActionCtx, path: "/" | "/schedule"): Promise<Response> {
  const now = Date.now();
  const base = await ctx.runQuery(internal.seo.base, {});
  if (!base) return later();
  const clock = clockOf(base.sample, now);
  const [days, most] = path === "/" ? [3, 60] : [10, 250];
  const [all, open] = await Promise.all([
    matchesFrom(ctx, base.sample, now, clock),
    openEvents(ctx, base.sample, now),
  ]);
  const next = all.settled
    .filter(coming(clock))
    .filter((m) => Date.parse(m.scheduledAt) < clock + days * DAY)
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
    .slice(0, most);
  const playing = all.live.slice(0, 40);
  const games = gamesOf(base.disciplines);
  const lines = await rows(ctx, [...playing, ...next], games, open);
  const today = isoDay(clock);
  const data: FrontData = {
    disciplines: base.disciplines,
    live: lines.slice(0, playing.length),
    upcoming: lines.slice(playing.length),
    events: open
      .filter((t) => t.end >= today)
      .sort((a, b) => a.start.localeCompare(b.start))
      .slice(0, 40)
      .map((t) => ({
        id: t.id,
        name: t.name,
        start: t.start,
        end: t.end,
        game: games.get(t.discipline),
      })),
  };
  return told(path === "/" ? homePage(SITE, data) : schedulePage(SITE, data), null);
}

/** The matches still to come, as they were last read, or read anew where that is long ago. */
async function ahead(ctx: ActionCtx, now: number) {
  const kept = await ctx.runQuery(internal.seo.coming, {});
  return kept && kept.at <= now - LOOK_AGAIN ? ctx.runMutation(internal.seo.look, { now }) : kept;
}

/** The first of the coming matches that one of `follow` plays, put into their page. */
async function withUpcoming(
  ctx: ActionCtx,
  page: SeoPage,
  follow: string[],
  next: Match[],
  disciplines: { id: string; name: string }[],
): Promise<SeoPage> {
  if (!page.html.includes(UPCOMING_MARK)) return page;
  const mine = next.filter((m) => playsIn(m, follow)).slice(0, 8);
  const section = upcomingSection(await rows(ctx, mine, gamesOf(disciplines), []));
  // Put in as it is: a name with a "$" in it is not a pattern.
  return { ...page, html: page.html.replace(UPCOMING_MARK, () => section) };
}

const playsIn = (m: Match, ids: string[]) =>
  m.sides.some((s) => s.competitorId && ids.includes(s.competitorId));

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

function xml(body: string, keep: number): Response {
  return new Response(body, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": `public, max-age=${keep}`,
    },
  });
}

/** A match with a page worth finding: between sides that are all known, and not taken out. */
const findable = (m: Match) =>
  !m.withdrawn && m.sides.length >= 2 && m.sides.every((s) => !!s.competitorId);

/**
 * The pages about what is on: the matches being played and those from `back` ago to `ahead`
 * from now, and their events. Null while the store is being loaded.
 */
export async function pagesOfNow(
  ctx: ActionCtx,
  back: number,
  ahead = Infinity,
): Promise<string[] | null> {
  const now = Date.now();
  const base = await ctx.runQuery(internal.seo.base, {});
  if (!base) return null;
  const clock = clockOf(base.sample, now);
  const all = await matchesFrom(ctx, base.sample, now, clock - back);
  const known = [...all.live, ...all.settled].filter(
    (m) => findable(m) && Date.parse(m.scheduledAt) < clock + ahead,
  );
  return [
    ...new Set([
      ...known.map((m) => pathOf("tournament", m.tournamentId)),
      ...known.map((m) => pathOf("match", m.id)),
    ]),
  ];
}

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
