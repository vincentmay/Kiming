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
// The matches being played and still to come are not read for this: they are the parts of the
// world's snapshot (`world.live`, `world.matchSpan`, see `edge.ts`) that the store already
// works out for every screen and keeps, asked for here by the same names. They hold the events
// every screen reads at once (tiers S to B); a team that plays only below them has its page
// without its coming matches.
import type { Match } from "@bearing/domain";
import { DAY, eventsSince, matchSpans, matchesSince } from "@bearing/domain/freshness";
import { SAMPLE_NOW } from "@bearing/domain/sample";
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
import type { FunctionReturnType } from "convex/server";
import { api, internal } from "./_generated/api";
import { type ActionCtx, httpAction } from "./_generated/server";
import {
  type ShareCard,
  type ShareKind,
  SHARE_KINDS,
  TICK,
  previewAge,
  previewOf,
} from "./shareCard";

type Found = FunctionReturnType<typeof internal.seo.match>;

/**
 * Where the site answered from, as it says: the address it is known by, or a copy of it on
 * Cloudflare's own addresses for the project or on a developer's machine. It is used for one
 * thing, the address of a preview's picture, which a copy serves itself. Any other name is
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
type Preview = ReturnType<typeof previewOf> & { image: string; keep: number };

/**
 * The preview of the page the site names (`share=<kind>/<id>`, the id as it stands in an
 * address): the same card the picture is drawn from (`share.ts`). A comparison and a ranking
 * opened on one of its tables have a card of their own, which the page's path does not say;
 * so the site says which card it means.
 */
async function previewFor(ctx: ActionCtx, origin: string, url: URL): Promise<Preview | null> {
  const given = url.searchParams.get("share") ?? "";
  const cut = given.indexOf("/");
  const kind = given.slice(0, cut) as ShareKind;
  const raw = given.slice(cut + 1);
  if (cut < 1 || !SHARE_KINDS.includes(kind) || !raw || raw.length > 300 || raw.includes("/"))
    return null;
  let id: string;
  try {
    id = decodeURIComponent(raw);
  } catch {
    return null;
  }
  const now = Math.floor(Date.now() / TICK) * TICK;
  const found = await ctx.runQuery(internal.share.card, { kind, id, now });
  if (!found) return null;
  const card = found.card as ShareCard;
  return {
    ...previewOf(card, found.hash),
    image: `${origin}/og/${kind}/${raw}.jpg?v=${found.hash}`,
    keep: previewAge(card),
  };
}

/** What the site is given for one address: the page written out, its preview, or both. */
function told(page: SeoPage | null, preview: Preview | null): Response {
  const { keep: previewKeep, ...share } = preview ?? { keep: Infinity };
  const body = {
    page: page && {
      path: page.path,
      title: page.head.title,
      description: page.head.description,
      noindex: !!page.head.noindex,
      html: page.html,
      // An event is described with its picture, which is the page's preview.
      data: page.data.map((d) =>
        d["@type"] === "SportsEvent" && !d.image && preview ? { ...d, image: preview.image } : d,
      ),
    },
    share: preview ? share : null,
  };
  return json(body, 200, Math.min(page?.keep ?? 3600, previewKeep));
}

/** The store's own clock: the sample lives at its pinned moment, moved on since it was loaded. */
function clockOf(sample: number | null, now: number): number {
  return sample === null ? now : Date.parse(SAMPLE_NOW) + (now - sample);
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
 * the world's snapshot the edge is given (`edge.ts`), so the store answers from what it kept.
 * None on the sample, whose events are read with its matches' names.
 */
async function openEvents(ctx: ActionCtx, sample: number | null, now: number) {
  if (sample !== null) return [];
  return ctx.runQuery(internal.world.frameEvents, {
    since: eventsSince(now),
    today: new Date(Math.floor(now / DAY) * DAY).toISOString().slice(0, 10),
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
  const today = new Date(clock).toISOString().slice(0, 10);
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

/** A team's or a player's coming matches put into their page, where it has a place for them. */
async function withUpcoming(ctx: ActionCtx, page: SeoPage, follow: string[]): Promise<SeoPage> {
  if (!page.html.includes(UPCOMING_MARK)) return page;
  const now = Date.now();
  const base = await ctx.runQuery(internal.seo.base, {});
  let section = "";
  if (base) {
    const clock = clockOf(base.sample, now);
    const [all, open] = await Promise.all([
      matchesFrom(ctx, base.sample, now, clock),
      openEvents(ctx, base.sample, now),
    ]);
    const mine = (m: Match) =>
      m.sides.some((s) => s.competitorId && follow.includes(s.competitorId));
    const next = all.settled
      .filter(coming(clock))
      .filter(mine)
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
      .slice(0, 8);
    const lines = [...all.live.filter(mine).slice(0, 3), ...next];
    section = upcomingSection(await rows(ctx, lines, gamesOf(base.disciplines), open));
  }
  // Put in as it is: a name with a "$" in it is not a pattern.
  return { ...page, html: page.html.replace(UPCOMING_MARK, () => section) };
}

/** For how long an event's page may be kept: briefly while it runs, a day once it is over. */
function eventKeep(span: { start: string; end: string }, now: number): number {
  if (now < Date.parse(span.start)) return 3600;
  return now > Date.parse(span.end) + DAY ? 86_400 : 900;
}

const QUERIES = {
  match: internal.seo.match,
  team: internal.seo.team,
  player: internal.seo.player,
  tournament: internal.seo.event,
  ranking: internal.seo.ranking,
  org: internal.seo.org,
  season: internal.seo.season,
} as const;

export const page = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const origin = originOf(url);
  const path = cleanPath(url.searchParams.get("path") ?? "");
  if (!path.startsWith("/") || path.length > 300) return json({ missing: true }, 404, 0);

  if (path === "/" || path === "/schedule") return front(ctx, path);
  if (path === "/rankings") {
    const found: Found = await ctx.runQuery(internal.seo.rankings, {});
    return found.state === "ok" ? told(found.page, null) : later();
  }
  const fixed = plainPage(path);
  if (fixed) {
    // A comparison is the one such page with a card: it is titled by who is compared.
    const card = await previewFor(ctx, origin, url);
    const head = card?.title
      ? { ...fixed.head, title: `${card.title} · Kiming`, description: card.description ?? "" }
      : fixed.head;
    return told({ ...fixed, head }, card);
  }

  const { kind, id } = partsOf(path);
  // A game of the chess archive is a page the app reads from the history files (R2), not from
  // the store: nothing is written out for it, and nothing says it is not there.
  if (kind === "game" && /^[A-Za-z0-9_-]{8,16}$/.test(id ?? "") && path.split("/").length === 3)
    return json({ page: null, share: null }, 200, 86_400);
  // So is a game's eras, for a game Kiming follows.
  if (kind === "eras" && id && path.split("/").length === 3) {
    const known = await ctx.runQuery(internal.seo.followed, { id });
    if (known === "loading") return later();
    return known ? json({ page: null, share: null }, 200, 3600) : json({ missing: true }, 404, 600);
  }
  // Only a kind of page there is: not whatever else an object answers to by name.
  const query = Object.hasOwn(QUERIES, kind) ? QUERIES[kind as keyof typeof QUERIES] : undefined;
  if (!query || !id || path.split("/").length !== 3) return json({ missing: true }, 404, 3600);
  const found: Found = await ctx.runQuery(query, { id });
  if (found.state === "loading") return later();
  if (found.state === "missing") {
    // A chess player the store has in no event is still a page: the app looks them up in
    // FIDE's list. So is a club the app puts together from its teams' names. Nothing is
    // written out for such a page, and nothing says it is not there; it may have a preview.
    if ((kind === "player" && /^fide-\d+$/.test(id)) || kind === "org") {
      const only = await previewFor(ctx, origin, url);
      return only ? told(null, only) : json({ page: null, share: null }, 200, 3600);
    }
    return json({ missing: true }, 404, 600);
  }
  const [whole, preview] = await Promise.all([
    found.follow ? withUpcoming(ctx, found.page, found.follow) : found.page,
    previewFor(ctx, origin, url),
  ]);
  return told(found.span ? { ...whole, keep: eventKeep(found.span, Date.now()) } : whole, preview);
});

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
        ...lists.flatMap((l) => Array.from({ length: l.count }, (_, n) => `${l.kind}-${n}`)),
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
