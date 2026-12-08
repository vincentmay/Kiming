// Every address of the app is answered with the same page, which then draws itself. Here that
// page is first given what it is about, for whatever reads it without running the app (a
// search engine, a preview in a chat, a reader with scripts off):
//
// - its preview: the title, the line and the picture a link to it shows, drawn by the backend
//   (convex/http.ts, /share/) for a match, a team, a player, an event, a club, a comparison, a
//   ranking or a season;
// - its own title and description, its one address, and a description in schema.org's terms;
// - the page's facts written out as plain HTML with links.
//
// All of it comes from the backend in one answer (`convex/seoHttp.ts`, /seo) and is kept at
// Cloudflare's edge, so that the backend is asked once for everyone. The app takes the
// written-out page away once it has drawn the page; everything else is the app, as before.
//
// An address that names something the store does not have is answered "not found" (404), with
// the app's page, which says so in its own frame.
//
// Nobody who opens the app waits for any of this (see `ask`): the app draws the page and says
// its title itself. Only a reader that does not run the app is made to wait for the backend.
//
// _routes.json keeps every other address away from here, so that the site's files are served
// without this step; the data addresses (/data/, see data/) pass through it untouched.
//
// The work done here is waiting, not computing: Cloudflare's free plan allows a few
// milliseconds of CPU for each request, and the pictures are drawn by the backend.

import { SITE } from "@bearing/domain/seo";
import { BROWSER, type Context as Edge, READER, storeOf } from "./_edge.js";

/** What is given here. Without `env` and `waitUntil` nothing is kept, and the backend is asked each time. */
interface Context {
  request: Request;
  next: (input?: Request) => Promise<Response>;
  env?: Edge["env"];
  waitUntil?: Edge["waitUntil"];
}

interface Element {
  setAttribute(name: string, value: string): void;
  setInnerContent(content: string, options?: { html: boolean }): void;
  append(content: string, options?: { html: boolean }): void;
  after(content: string, options?: { html: boolean }): void;
}
declare const HTMLRewriter: {
  new (): {
    on(
      selector: string,
      handlers: { element(element: Element): void },
    ): InstanceType<typeof HTMLRewriter>;
    transform(response: Response): Response;
  };
};

const KINDS = "match|team|player|tournament|org|compare|ranking|season";
const SHARED = /^\/(match|team|player|tournament|org|season|ranking)\/([^/]+)\/?$/;
/** `.jpg`; `.png` is the address pictures had before they were JPEG, and still answers. */
const PICTURE = new RegExp(`^/og/(${KINDS})/([^/]+)\\.(jpg|png)$`);
/** The app's own addresses (see `public/_redirects`). */
const PAGE =
  /^\/(?:|schedule|rankings|compare|search|settings|sign-in|following(?:\/add)?|(?:match|team|player|tournament|ranking|org|season|game|eras)\/[^/]+)\/?$/;

/** A game of the chess archive, by the id the history files give it (as `convex/seoHttp.ts`). */
const ARCHIVED = /^\/game\/[A-Za-z0-9_-]{8,16}\/?$/;

/** The page a shared address is, as the backend names it, and its address without the noise. */
export interface ShareTarget {
  kind: string;
  /** As it goes into an address: escaped where it has to be. */
  id: string;
  canonical: string;
}

/**
 * Which card a page has, if any. Most pages are their path; a comparison is its two sides
 * (`a`, `b`, and `k=org` for two clubs), and a ranking its game with the system or the group of
 * teams it was opened on (`by`, `league`), as the app's routes read them.
 */
export function shareTarget(url: URL): ShareTarget | null {
  const search = url.searchParams;
  if (url.pathname === "/compare" || url.pathname === "/compare/") {
    const a = search.get("a")?.trim();
    const b = search.get("b")?.trim();
    if (!a || !b || a === b) return null;
    const org = search.get("k") === "org";
    const query = new URLSearchParams({ a, b, ...(org ? { k: "org" } : {}) });
    return {
      kind: "compare",
      id: [org ? "org" : "", a, b].filter(Boolean).map(encodeURIComponent).join("~"),
      canonical: `${url.origin}/compare?${query}`,
    };
  }
  const page = url.pathname.match(SHARED);
  if (!page) return null;
  const [, kind, id] = page as unknown as [string, string, string];
  if (kind !== "ranking") return { kind, id, canonical: `${url.origin}/${kind}/${id}` };
  const by = search.get("by");
  const league = search.get("league");
  const group = league && /^(tier:[a-e]|ps-league-\d+)$/.test(league) ? league : undefined;
  const system = !group && (by === "kiming" || by === "official") ? by : undefined;
  const rest = group ?? system;
  const query = group ? `?league=${group}` : system ? `?by=${system}` : "";
  return {
    kind,
    id: rest ? `${id}~${encodeURIComponent(rest)}` : id,
    canonical: `${url.origin}/ranking/${id}${query}`,
  };
}

/** What the backend says of one address (`told` in `convex/seoHttp.ts`). */
interface Told {
  /** The page written out; absent for a page nothing is written out for. */
  page: {
    path: string;
    title: string;
    description: string;
    noindex: boolean;
    html: string;
    data: unknown[];
  } | null;
  /** What a preview of the page says, and its picture; absent where it has no card. */
  share: {
    title?: string;
    description?: string;
    alt?: string;
    type?: string;
    image: string;
  } | null;
}

/** The backend's word on an address: what it says, that there is no such thing, or nothing. */
type Word = Told | "missing" | null;

/** How long the backend's word on a page stays at hand once it is no longer fresh. */
const HELD = 7 * 24 * 60 * 60;
/** How long a reader that does not run the app is made to wait for the backend. */
const PATIENCE = 8000;

/** Until when a kept answer is fresh, in milliseconds, on the answer itself. */
const UNTIL = "X-Fresh-Until";
/** Said on a kept answer that stands for the backend's "there is no such thing". */
const MISSING = "X-Missing";

/** A value made safe to stand inside an attribute written out as HTML. */
function attr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Whether the request is someone opening the app in a browser: it does not name itself a
 * program, and either says that a page is being opened (browsers of the last years do) or,
 * saying nothing of the kind, calls itself a browser (older ones, an iPhone a few years old).
 * Erring this way costs a program the written-out page once, where none is at hand; erring
 * the other way would keep a person waiting.
 */
function inBrowser(request: Request): boolean {
  const agent = request.headers.get("User-Agent") ?? "";
  if (READER.test(agent)) return false;
  const mode = request.headers.get("Sec-Fetch-Mode");
  return mode === "navigate" || (mode === null && BROWSER.test(agent));
}

async function read(answer: Response): Promise<Word> {
  if (answer.headers.has(MISSING)) return "missing";
  const told = (await answer.json().catch(() => null)) as Partial<Told> | null;
  if (!told || (!told.page && !told.share)) return null;
  return { page: told.page ?? null, share: told.share ?? null };
}

/** The questions on their way to the backend, by address: a second reader waits for the first's. */
const asking = new Map<string, Promise<Word | undefined>>();

/**
 * What the backend says of the page at `path`, and of the card `target` names.
 *
 * Its answer is kept at this location: fresh for as long as the backend allows (two minutes for
 * a match being played, a day for one that is over), and at hand for a week after that.
 *
 * - A fresh answer is given to everyone.
 * - Someone opening the app never waits: they are given what is at hand, however old, or
 *   nothing. The written-out page is not what they see, and the app says its own title. The
 *   backend is asked meanwhile, for the next reader.
 * - A reader that runs no script is made to wait for the backend, so that what it reads is
 *   current. Where the backend does not answer it is given the older page; an older "there is
 *   no such thing" is not repeated on the backend's behalf, since the thing may be there by
 *   now: the page then goes out as it is, and the app says what it is.
 */
async function ask(
  context: Context,
  origin: string,
  path: string,
  target: ShareTarget | null,
): Promise<Word> {
  const share = target ? `${target.kind}/${target.id}` : "";
  // Without a place to keep answers (a test, a server that has none), each one is asked for.
  const cache = context.waitUntil ? (caches as unknown as { default: Cache }).default : undefined;
  const address = `${origin}/__seo${path === "/" ? "/index" : path}${share ? `?s=${encodeURIComponent(share)}` : ""}`;
  const key = new Request(address);
  const kept = await cache?.match(key);
  if (kept && Date.now() < Number(kept.headers.get(UNTIL))) return read(kept);

  let fresh = asking.get(address);
  if (!fresh) {
    fresh = (async (): Promise<Word | undefined> => {
      try {
        const answer = await fetch(
          `${storeOf(context.env)}/seo?path=${encodeURIComponent(path)}&origin=${encodeURIComponent(origin)}` +
            (share ? `&share=${encodeURIComponent(share)}` : ""),
          { signal: AbortSignal.timeout(PATIENCE) },
        );
        // Only the backend's own word counts, above all its "there is no such thing": an
        // answer from anything else (a backend without this yet) says nothing about the page.
        if (!answer.headers.has("X-Kiming-Seo")) return undefined;
        const allowed = Number(
          /max-age=(\d+)/.exec(answer.headers.get("Cache-Control") ?? "")?.[1],
        );
        const keep = new Response(answer.body, {
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": `public, max-age=${HELD}`,
            [UNTIL]: String(Date.now() + (allowed || 0) * 1000),
            ...(answer.status === 404 ? { [MISSING]: "1" } : {}),
          },
        });
        if (allowed && cache) context.waitUntil?.(cache.put(key, keep.clone()));
        return await read(keep);
      } catch {
        return undefined;
      } finally {
        asking.delete(address);
      }
    })();
    asking.set(address, fresh);
  }

  if (inBrowser(context.request)) {
    context.waitUntil?.(fresh);
    return kept ? read(kept) : null;
  }
  const word = await fresh;
  if (word !== undefined) return word;
  const older = kept ? await read(kept) : null;
  return older === "missing" ? null : older;
}

export async function onRequest(context: Context): Promise<Response> {
  const { request, next } = context;
  const url = new URL(request.url);

  // The picture, from the backend, kept by Cloudflare's cache for as long as the backend says.
  const picture = url.pathname.match(PICTURE);
  if (picture) {
    const [, kind, id] = picture;
    // The version the page asked for goes along, so that no cache on the way answers with an older one.
    const answer = await fetch(`${storeOf(context.env)}/share/${kind}/${id}.jpg${url.search}`, {
      cf: { cacheEverything: true },
    } as RequestInit);
    if (!answer.ok) return Response.redirect(`${url.origin}/og.png`, 302);
    return new Response(answer.body, {
      headers: {
        "Content-Type": answer.headers.get("Content-Type") ?? "image/jpeg",
        "Cache-Control": answer.headers.get("Cache-Control") ?? "public, max-age=300",
      },
    });
  }

  const head = request.method === "HEAD";
  if (!PAGE.test(url.pathname) || (request.method !== "GET" && !head)) return next();
  // A game of the chess archive is drawn from the history files, and the backend writes nothing
  // out for it (`convex/seoHttp.ts`): it is not asked. Millions of such pages, read by search
  // engines one by one, were each a call to the backend that changed nothing.
  if (ARCHIVED.test(url.pathname)) {
    const response = await next();
    if (url.origin === SITE) return response;
    // A copy of the site (see below) is not to be found beside the real one.
    const headers = new Headers(response.headers);
    headers.set("X-Robots-Tag", "noindex");
    return new Response(response.body, { status: response.status, headers });
  }
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : "/";
  const target = shareTarget(url);

  // The page is asked for whole, whatever copy the reader has: the file it is made from is the
  // same for every address and from one hour to the next, while what is written into it here
  // is not. "Unchanged" would be the wrong answer to a search engine asking whether a match's
  // page still says what it said yesterday.
  const whole = new Headers(request.headers);
  whole.delete("If-None-Match");
  whole.delete("If-Modified-Since");
  const [response, told] = await Promise.all([
    next(new Request(request, { headers: whole })),
    ask(context, url.origin, path, target),
  ]);
  if (!response.headers.get("Content-Type")?.includes("text/html")) return response;

  const headers = new Headers(response.headers);
  // For the same reason the answer does not carry the file's fingerprint or its date.
  headers.delete("ETag");
  headers.delete("Last-Modified");
  // The site answering on another host than the one it is known by (Cloudflare's own address
  // for the project, a preview) is a copy, not to be found beside the real one.
  const copy = url.origin !== SITE;
  if (copy) headers.set("X-Robots-Tag", "noindex");

  if (told === null) return new Response(response.body, { status: response.status, headers });
  if (told === "missing") {
    if (head) return new Response(null, { status: 404, headers });
    return new HTMLRewriter()
      .on("head", {
        element: (el) => el.append('<meta name="robots" content="noindex" />', { html: true }),
      })
      .transform(new Response(response.body, { status: 404, headers }));
  }
  if (head) return new Response(null, { status: response.status, headers });

  const { page, share } = told;
  // What a preview shows is the card's; a page without a card is previewed by its own words.
  const title = page?.title ?? (share?.title ? `${share.title} · Kiming` : "Kiming");
  const description = page?.description ?? share?.description ?? "";
  const shownTitle = share?.title ?? page?.title ?? "Kiming";
  const shownLine = share?.description ?? description;
  const image = share?.image ?? `${url.origin}/og.png`;
  // The one address the page is known by is on the real host, whichever host answered.
  const canonical = page && !page.noindex ? `${SITE}${page.path}` : undefined;
  const set = (value: string) => ({
    element: (element: Element) => element.setAttribute("content", value),
  });
  const data = (page?.data ?? [])
    .map(
      (d) =>
        `<script type="application/ld+json">${JSON.stringify(d).replace(/</g, "\\u003c")}</script>`,
    )
    .join("");
  let rewriter = new HTMLRewriter()
    .on("title", { element: (element) => element.setInnerContent(title) })
    .on('meta[name="description"]', set(description))
    .on('meta[property="og:type"]', set(share?.type === "profile" ? "profile" : "website"))
    .on('meta[property="og:title"]', set(shownTitle))
    .on('meta[property="og:description"]', set(shownLine))
    .on('meta[property="og:image"]', set(image));
  if (share)
    rewriter = rewriter
      .on('meta[property="og:image:type"]', set("image/jpeg"))
      .on('meta[property="og:image:alt"]', set(share.alt ?? shownTitle));
  return (
    rewriter
      .on("head", {
        element: (el) =>
          el.append(
            (canonical ? `<link rel="canonical" href="${attr(canonical)}" />` : "") +
              `<meta property="og:url" content="${attr(target?.canonical ?? canonical ?? url.origin + path)}" />` +
              `<meta name="twitter:title" content="${attr(shownTitle)}" />` +
              `<meta name="twitter:description" content="${attr(shownLine)}" />` +
              `<meta name="twitter:image" content="${attr(image)}" />` +
              (page?.noindex || copy ? '<meta name="robots" content="noindex" />' : "") +
              data,
            { html: true },
          ),
      })
      // The page written out, beside where the app draws itself: read by whatever runs no
      // script, and taken away by the app once it has drawn the page (`src/lib/head.ts`). An
      // app that never gets that far (its code does not load, the backend is not reached)
      // leaves it standing.
      .on("#app", {
        element: (app) => {
          if (page?.html) app.after(`<div class="pre" data-pre>${page.html}</div>`, { html: true });
        },
      })
      .transform(new Response(response.body, { status: response.status, headers }))
  );
}
