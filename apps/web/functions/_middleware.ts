// Every address of the app is answered with the same page, which then draws itself. Here that
// page is first given what it is about, for whatever reads it without running the app (a
// search engine, a preview in a chat, a reader with scripts off): its own title and
// description, its one address, its preview picture, a description in schema.org's terms, and
// the page's facts written out as plain HTML with links. All of it comes from the backend
// (`convex/seoHttp.ts`, /seo) and is kept at Cloudflare's edge, so that the backend is asked
// once for everyone. The app replaces the written-out page as soon as it runs; everything else
// about the page is the app, as before.
//
// An address that names something the store does not have is answered "not found" (404), with
// the app's page, which says so in its own frame.
//
// Nobody who opens the app waits for any of this (see `ask`): the app draws the page and says
// its title itself. Only a reader that does not run the app is made to wait for the backend.
//
// _routes.json keeps every other address away from here, so that the site's files are served
// without this step.
//
// The work done here is waiting, not computing: Cloudflare's free plan allows a few
// milliseconds of CPU for each request.

import { SITE } from "@bearing/domain/seo";
import { type Context as Edge, storeOf } from "./_edge.js";

interface Context extends Edge {
  next: (input?: Request) => Promise<Response>;
}

interface Element {
  setAttribute(name: string, value: string): void;
  setInnerContent(content: string, options?: { html: boolean }): void;
  append(content: string, options?: { html: boolean }): void;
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

/** What the backend says of one page (`told` in `convex/seoHttp.ts`). */
interface Told {
  path: string;
  title: string;
  description: string;
  noindex: boolean;
  shareTitle: string;
  shareDescription: string;
  image: string;
  html: string;
  data: unknown[];
}

/** The backend's word on a page: what it says, that there is no such thing, or nothing. */
type Word = Told | "missing" | null;

/** The app's own addresses (see `public/_redirects`). */
const PAGE =
  /^\/(?:|schedule|rankings|compare|search|settings|sign-in|following(?:\/add)?|(?:match|team|player|tournament|ranking|org|season)\/[^/]+)\/?$/;
const PICTURE = /^\/og\/(match|team|player|tournament)\/([^/]+)\.png$/;

/** How long the backend's word on a page stays at hand once it is no longer fresh. */
const HELD = 7 * 24 * 60 * 60;
/** How long a reader that does not run the app is made to wait for the backend. */
const PATIENCE = 4000;
/** How long someone opening the app is, and only where nothing at all is at hand. */
const HURRY = 600;

/** Until when a kept answer is fresh, in milliseconds, on the answer itself. */
const UNTIL = "X-Fresh-Until";
/** Said on a kept answer that stands for the backend's "there is no such thing". */
const MISSING = "X-Missing";

const esc = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Programs that read pages: search engines, previews, tools. */
const READER =
  /bot|crawl|spider|slurp|preview|fetch|scrape|monitor|lighthouse|headless|facebookexternalhit|whatsapp|telegram|discord|slack|embedly|google|bing|yandex|baidu|duckduck|curl|wget|python|node|okhttp|java\b/i;

/**
 * Whether the request is someone opening the app in a browser: it says so itself (browsers of
 * the last years mark a page being opened), and does not name itself a program. Anything that
 * leaves a doubt is taken for a reader that runs no script, and is given the whole page.
 */
function inBrowser(request: Request): boolean {
  return (
    request.headers.get("Sec-Fetch-Mode") === "navigate" &&
    !READER.test(request.headers.get("User-Agent") ?? "")
  );
}

async function read(answer: Response): Promise<Word> {
  if (answer.headers.has(MISSING)) return "missing";
  const told = (await answer.json().catch(() => null)) as (Told & { pass?: boolean }) | null;
  return told && !told.pass && typeof told.title === "string" ? told : null;
}

/**
 * What the backend says of the page at `path`.
 *
 * Its answer is kept at this location: fresh for as long as the backend allows (two minutes for
 * a match being played, a day for one that is over), and at hand for a week after that.
 *
 * - A fresh answer is given to everyone.
 * - A reader that runs no script is otherwise made to wait for the backend, so that what it
 *   reads is current; only where the backend does not answer is it given the older one.
 * - Someone opening the app never waits for an answer that is at hand, however old: the
 *   written-out page is not what they see. The backend is asked meanwhile, for the next
 *   reader. Where nothing is at hand they wait a moment at most.
 */
async function ask(context: Context, origin: string, path: string): Promise<Word> {
  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(`${origin}/__seo${path === "/" ? "/index" : path}`);
  const kept = await cache.match(key);
  if (kept && Date.now() < Number(kept.headers.get(UNTIL))) return read(kept);

  const fresh = (async (): Promise<Word | undefined> => {
    try {
      const answer = await fetch(
        `${storeOf(context.env)}/seo?path=${encodeURIComponent(path)}&origin=${encodeURIComponent(origin)}`,
        { signal: AbortSignal.timeout(PATIENCE) },
      );
      // Only the backend's own word counts, above all its "there is no such thing": an
      // answer from anything else (a backend without this yet) says nothing about the page.
      if (!answer.headers.has("X-Kiming-Seo")) return undefined;
      const allowed = Number(/max-age=(\d+)/.exec(answer.headers.get("Cache-Control") ?? "")?.[1]);
      const keep = new Response(answer.body, {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": `public, max-age=${HELD}`,
          [UNTIL]: String(Date.now() + (allowed || 0) * 1000),
          ...(answer.status === 404 ? { [MISSING]: "1" } : {}),
        },
      });
      if (allowed) context.waitUntil(cache.put(key, keep.clone()));
      return await read(keep);
    } catch {
      return undefined;
    }
  })();

  if (inBrowser(context.request)) {
    context.waitUntil(fresh);
    if (kept) return read(kept);
    const soon = await Promise.race([
      fresh,
      new Promise<undefined>((done) => setTimeout(() => done(undefined), HURRY)),
    ]);
    return soon ?? null;
  }
  const word = await fresh;
  return word !== undefined ? word : kept ? read(kept) : null;
}

export async function onRequest(context: Context): Promise<Response> {
  const { request, next } = context;
  const url = new URL(request.url);

  // The picture, from the backend, kept by Cloudflare's cache for as long as the backend says.
  const picture = url.pathname.match(PICTURE);
  if (picture) {
    const [, kind, id] = picture;
    // The version the page asked for goes along, so that no cache on the way answers with an older one.
    const answer = await fetch(`${storeOf(context.env)}/share/${kind}/${id}.png${url.search}`, {
      cf: { cacheEverything: true },
    } as RequestInit);
    if (!answer.ok) return Response.redirect(`${url.origin}/og.png`, 302);
    return new Response(answer.body, {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": answer.headers.get("Cache-Control") ?? "public, max-age=300",
      },
    });
  }

  const head = request.method === "HEAD";
  if (!PAGE.test(url.pathname) || (request.method !== "GET" && !head)) return next();
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : "/";

  // The page is asked for whole, whatever copy the reader has: the file it is made from is the
  // same for every address and from one hour to the next, while what is written into it here
  // is not. "Unchanged" would be the wrong answer to a search engine asking whether a match's
  // page still says what it said yesterday.
  const whole = new Headers(request.headers);
  whole.delete("If-None-Match");
  whole.delete("If-Modified-Since");
  const [response, told] = await Promise.all([
    next(new Request(request, { headers: whole })),
    ask(context, url.origin, path),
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

  // The one address the page is known by is on the real host, whichever host answered.
  const canonical = `${SITE}${told.path}`;
  const set = (value: string) => ({
    element: (element: Element) => element.setAttribute("content", value),
  });
  const data = told.data
    .map(
      (d) =>
        `<script type="application/ld+json">${JSON.stringify(d).replace(/</g, "\\u003c")}</script>`,
    )
    .join("");
  return (
    new HTMLRewriter()
      .on("title", { element: (element) => element.setInnerContent(told.title) })
      .on('meta[name="description"]', set(told.description))
      .on('meta[property="og:title"]', set(told.shareTitle))
      .on('meta[property="og:description"]', set(told.shareDescription))
      .on('meta[property="og:image"]', set(told.image))
      .on("head", {
        element: (el) =>
          el.append(
            `<link rel="canonical" href="${esc(canonical)}" />` +
              `<meta property="og:url" content="${esc(canonical)}" />` +
              `<meta name="twitter:title" content="${esc(told.shareTitle)}" />` +
              `<meta name="twitter:description" content="${esc(told.shareDescription)}" />` +
              `<meta name="twitter:image" content="${esc(told.image)}" />` +
              (told.noindex || copy ? '<meta name="robots" content="noindex" />' : "") +
              data,
            { html: true },
          ),
      })
      // The page written out, where the app will draw itself: read by whatever runs no script,
      // and gone as soon as the app is there.
      .on("#app", {
        element: (app) => {
          if (told.html) app.append(`<div class="pre" data-pre>${told.html}</div>`, { html: true });
        },
      })
      .transform(new Response(response.body, { status: response.status, headers }))
  );
}
