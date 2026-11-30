// The addresses the site asks for a page written out and for the sitemaps (see `seo.ts`):
//
//   /seo?path=/team/<id>&origin=https://…   what the page at that address says of itself
//   /sitemap/index.xml?origin=…             the list of the sitemaps
//   /sitemap/<name>.xml?origin=…            one sitemap
//
// Asked by the app's own server at Cloudflare (`functions/_middleware.ts`), which keeps each
// answer for as long as `Cache-Control` here says.
import { DAY, eventsSince } from "@bearing/domain/freshness";
import { SAMPLE_NOW } from "@bearing/domain/sample";
import { SEASONS } from "@bearing/domain/seasons";
import {
  type FrontData,
  type SeoPage,
  type SeoRow,
  UPCOMING_MARK,
  cleanPath,
  homePage,
  partsOf,
  pathOf,
  plainPage,
  schedulePage,
  sitemapIndexOf,
  sitemapOf,
  upcomingSection,
} from "@bearing/domain/seo";
import type { FunctionReturnType } from "convex/server";
import { internal } from "./_generated/api";
import { type ActionCtx, httpAction } from "./_generated/server";

type Fixture = NonNullable<FunctionReturnType<typeof internal.calendars.fixtures>>[number];
type Found = FunctionReturnType<typeof internal.seo.match>;

/** The site's own address as it gave it: nothing but a scheme and a host is taken. */
function originOf(url: URL): string | null {
  const given = url.searchParams.get("origin") ?? "";
  return /^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(given) ? given : null;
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

/** What the site is given for one page. */
function told(
  origin: string,
  page: SeoPage,
  share?: { title: string; description: string; hash: string },
) {
  const { kind, id } = partsOf(page.path);
  return {
    path: page.path,
    title: page.head.title,
    description: page.head.description,
    noindex: !!page.head.noindex,
    shareTitle: share?.title ?? page.head.title,
    shareDescription: share?.description ?? page.head.description,
    image: share
      ? `${origin}/og/${kind}/${encodeURIComponent(id)}.png?v=${share.hash}`
      : `${origin}/og.png`,
    html: page.html,
    data: page.data,
  };
}

/** The store's own clock: the sample lives at its pinned moment, moved on since it was loaded. */
function clockOf(sample: number | null, now: number): number {
  return sample === null ? now : Date.parse(SAMPLE_NOW) + (now - sample);
}

/** Fixtures as lines, with the names of who plays and of the event each belongs to. */
async function rows(ctx: ActionCtx, fixtures: Fixture[], live: Set<string>): Promise<SeoRow[]> {
  if (!fixtures.length) return [];
  const competitors = [
    ...new Set(
      fixtures.flatMap((f) => f.sides.flatMap((s) => (s.competitorId ? [s.competitorId] : []))),
    ),
  ].sort();
  const tournaments = [...new Set(fixtures.map((f) => f.tournamentId))].sort();
  const details = await ctx.runQuery(internal.calendars.details, { competitors, tournaments });
  const names = new Map(details.names.map((n) => [n.id, n.name]));
  const events = new Map(details.events.map((e) => [e.id, e]));
  return fixtures.map((f) => {
    const event = events.get(f.tournamentId);
    return {
      id: f.id,
      at: f.scheduledAt,
      names: f.sides.map((s) =>
        s.competitorId
          ? (names.get(s.competitorId) ?? "To be decided")
          : (s.placeholder ?? "To be decided"),
      ),
      event: event ? { id: event.id, name: event.name } : undefined,
      bestOf: f.bestOf,
      live: live.has(f.id),
    };
  });
}

/** The matches not being played around today, and those being played. Null while loading. */
async function around(ctx: ActionCtx, now: number) {
  const today = Math.floor(now / DAY) * DAY;
  const [fixtures, playing] = await Promise.all([
    ctx.runQuery(internal.calendars.fixtures, { today }),
    ctx.runQuery(internal.calendars.playing, {}),
  ]);
  return fixtures ? { fixtures, playing } : null;
}

/** The first page or the schedule: what is on, and what comes in the next `days`. */
async function front(ctx: ActionCtx, origin: string, path: "/" | "/schedule"): Promise<Response> {
  const now = Date.now();
  const base = await ctx.runQuery(internal.seo.base, {});
  const all = base ? await around(ctx, now) : null;
  if (!base || !all) return later();
  const clock = clockOf(base.sample, now);
  // Only the events every screen reads at once: the lower tiers have their own pages.
  const open =
    base.sample === null
      ? await ctx.runQuery(internal.world.frameEvents, {
          since: eventsSince(now),
          today: new Date(Math.floor(now / DAY) * DAY).toISOString().slice(0, 10),
          open: true,
        })
      : null;
  const major = open ? new Set(open.map((t) => t.id)) : null;
  const wanted = (f: Fixture) => !major || major.has(f.tournamentId);
  const [days, most] = path === "/" ? [3, 60] : [10, 250];
  const until = clock + days * DAY;
  const coming = all.fixtures
    .filter(
      (f) => wanted(f) && Date.parse(f.scheduledAt) > clock && Date.parse(f.scheduledAt) < until,
    )
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
    .slice(0, most);
  const playing = all.playing.filter(wanted).slice(0, 40);
  const lines = await rows(ctx, [...playing, ...coming], new Set(playing.map((f) => f.id)));
  const games = new Map(
    (base.disciplines as { id: string; name: string }[]).map((d) => [d.id, d.name]),
  );
  const today = new Date(clock).toISOString().slice(0, 10);
  const data: FrontData = {
    disciplines: base.disciplines,
    live: lines.slice(0, playing.length),
    upcoming: lines.slice(playing.length),
    events: (open ?? [])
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
  const page = path === "/" ? homePage(origin, data) : schedulePage(origin, data);
  return json(told(origin, page), 200, page.keep);
}

/** A team's or a player's coming matches put into their page, where it has a place for them. */
async function withUpcoming(ctx: ActionCtx, page: SeoPage, follow: string[]): Promise<SeoPage> {
  if (!page.html.includes(UPCOMING_MARK)) return page;
  const now = Date.now();
  const [base, all] = await Promise.all([ctx.runQuery(internal.seo.base, {}), around(ctx, now)]);
  let section = "";
  if (base && all) {
    const clock = clockOf(base.sample, now);
    const mine = (f: Fixture) =>
      f.sides.some((s) => s.competitorId && follow.includes(s.competitorId));
    const playing = all.playing.filter(mine).slice(0, 3);
    const coming = all.fixtures
      .filter((f) => mine(f) && Date.parse(f.scheduledAt) > clock)
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
      .slice(0, 8);
    section = upcomingSection(
      await rows(ctx, [...playing, ...coming], new Set(playing.map((f) => f.id))),
    );
  }
  return { ...page, html: page.html.replace(UPCOMING_MARK, section) };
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
  if (!origin || !path.startsWith("/") || path.length > 300) return json({ missing: true }, 404, 0);

  if (path === "/" || path === "/schedule") return front(ctx, origin, path);
  const fixed = plainPage(path);
  if (path === "/rankings") {
    const found: Found = await ctx.runQuery(internal.seo.rankings, { origin });
    if (found.state === "loading") return later();
    if (found.state === "ok") return json(told(origin, found.page), 200, found.page.keep);
  }
  if (fixed) return json(told(origin, fixed), 200, fixed.keep);

  const { kind, id } = partsOf(path);
  const query = QUERIES[kind as keyof typeof QUERIES];
  if (!query || !id || path.split("/").length !== 3) return json({ missing: true }, 404, 3600);
  const found: Found = await ctx.runQuery(query, { origin, id });
  if (found.state === "loading") return later();
  if (found.state === "missing") {
    // A chess player the store has in no event is still a page: the app looks them up in
    // FIDE's list. Nothing is added to that page, and nothing says it is not there.
    // So is an organisation the app puts together from its teams' names.
    if ((kind === "player" && /^fide-\d+$/.test(id)) || kind === "org")
      return json({ pass: true }, 200, 3600);
    return json({ missing: true }, 404, 600);
  }
  const whole = found.follow ? await withUpcoming(ctx, found.page, found.follow) : found.page;
  return json(told(origin, whole, found.share), 200, whole.keep);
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

export const sitemap = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const origin = originOf(url);
  const name = url.pathname.match(/^\/sitemap\/([a-z0-9-]+)\.xml$/)?.[1];
  if (!origin || !name) return new Response("Not found", { status: 404 });

  if (name === "index") {
    const lists = await ctx.runQuery(internal.seo.lists, {});
    return xml(
      sitemapIndexOf(origin, [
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
      sitemapOf(origin, [
        ...STATIC_PATHS,
        ...others.games.map((g) => `/ranking/${g}`),
        ...SEASONS.map((s) => `/season/${encodeURIComponent(s.id)}`),
        ...others.orgs.map((o) => `/org/${encodeURIComponent(o)}`),
      ]),
      86_400,
    );
  }
  // What is on: the matches of the last two weeks and the coming two months that two known
  // sides play, before they are old enough for the lists that are kept.
  if (name === "now") {
    const all = await around(ctx, Date.now());
    if (!all) return later();
    const known = [...all.playing, ...all.fixtures].filter(
      (f) => f.sides.length >= 2 && f.sides.every((s) => !!s.competitorId),
    );
    return xml(sitemapOf(origin, [...new Set(known.map((f) => pathOf("match", f.id)))]), 3600);
  }
  const part = name.match(/^(match|team|player|tournament)-(\d{1,4})$/);
  if (!part) return new Response("Not found", { status: 404 });
  const kind = part[1] as "match" | "team" | "player" | "tournament";
  const ids = await ctx.runQuery(internal.seo.shard, { kind, n: Number(part[2]) });
  if (!ids) return new Response("Not found", { status: 404 });
  return xml(
    sitemapOf(
      origin,
      ids.map((id) => pathOf(kind, id)),
    ),
    6 * 3600,
  );
});
