// Every address of the app is answered with the same page, which then draws itself. Here that
// page is first given what it is about, for whatever reads it without running the app (a
// search engine, a preview in a chat, a reader with scripts off): its own title and
// description, its one address, its preview picture, a description in schema.org's terms, and
// the page's facts written out as plain HTML with links. All of it comes from the backend
// (`convex/seoHttp.ts`, /seo) and is kept at Cloudflare's edge for as long as the backend says,
// so that the backend is asked once for everyone. The app replaces the written-out page as soon
// as it runs; everything else about the page is the app, as before.
//
// An address that names something the store does not have is answered "not found" (404), with
// the app's page, which says so in its own frame.
//
// _routes.json keeps every other address away from here, so that the site's files are served
// without this step.
//
// The work done here is waiting, not computing: Cloudflare's free plan allows a few
// milliseconds of CPU for each request.

import { SITE } from "@bearing/domain/seo";
import { type Context as Edge, storeOf } from "./_edge.js";

interface Context extends Edge {
  next: () => Promise<Response>;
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

/** The app's own addresses (see `public/_redirects`). */
const PAGE =
  /^\/(?:|schedule|rankings|compare|search|settings|sign-in|following(?:\/add)?|(?:match|team|player|tournament|ranking|org|season)\/[^/]+)\/?$/;
const PICTURE = /^\/og\/(match|team|player|tournament)\/([^/]+)\.png$/;

const esc = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * What the backend says of the page at `path`: kept at this location's cache for as long as
 * the backend's answer allows. "missing" where the backend says there is no such thing; null
 * where it could not be asked, or has nothing to add.
 */
async function ask(
  context: Context,
  origin: string,
  path: string,
): Promise<Told | "missing" | null> {
  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(`${origin}/__seo${path === "/" ? "/index" : path}`);
  let answer = await cache.match(key);
  if (!answer) {
    try {
      const fresh = await fetch(
        `${storeOf(context.env)}/seo?path=${encodeURIComponent(path)}&origin=${encodeURIComponent(origin)}`,
        { signal: AbortSignal.timeout(4000) },
      );
      // Only the backend's own word counts, above all its "there is no such thing": an
      // answer from anything else (a backend without this yet) says nothing about the page.
      if (!fresh.headers.has("X-Kiming-Seo")) return null;
      answer = new Response(fresh.body, {
        status: fresh.status,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": fresh.headers.get("Cache-Control") ?? "public, max-age=300",
        },
      });
      if (!/no-store/.test(answer.headers.get("Cache-Control") ?? ""))
        context.waitUntil(cache.put(key, answer.clone()));
    } catch {
      return null;
    }
  }
  if (answer.status === 404) return "missing";
  const told = (await answer.json().catch(() => null)) as (Told & { pass?: boolean }) | null;
  return told && !told.pass && typeof told.title === "string" ? told : null;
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

  if (!PAGE.test(url.pathname) || request.method !== "GET") return next();
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") : "/";
  const [response, told] = await Promise.all([next(), ask(context, url.origin, path)]);
  if (!response.headers.get("Content-Type")?.includes("text/html")) return response;

  // The site answering on another host than the one it is known by (Cloudflare's own address
  // for the project, a preview) is a copy, not to be found beside the real one.
  const copy = url.origin !== SITE;
  const headers = new Headers(response.headers);
  if (copy) headers.set("X-Robots-Tag", "noindex");

  if (told === null) return new Response(response.body, { status: response.status, headers });
  if (told === "missing") {
    return new HTMLRewriter()
      .on("head", {
        element: (head) => head.append('<meta name="robots" content="noindex" />', { html: true }),
      })
      .transform(new Response(response.body, { status: 404, headers }));
  }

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
        element: (head) =>
          head.append(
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
