// A link to a match, a team, a player or an event shows that page in a preview: its own title,
// its own line and its own picture, drawn by the backend (convex/http.ts, /share/). Everything
// else about the page is the app, as before. _routes.json keeps every other address away from
// here, so that the site's files are served without this step; the data addresses (/data/,
// see data/) pass through it untouched.
//
// The work done here is waiting, not computing: Cloudflare's free plan allows a few
// milliseconds of CPU for each request, and the pictures are drawn by the backend.

/** The backend's HTTP address (production). */
const STORE = "https://gallant-raccoon-896.convex.site";

interface Context {
  request: Request;
  next: () => Promise<Response>;
}

interface Element {
  setAttribute(name: string, value: string): void;
  setInnerContent(content: string): void;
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

const PAGE = /^\/(match|team|player|tournament)\/([^/]+)\/?$/;
const PICTURE = /^\/og\/(match|team|player|tournament)\/([^/]+)\.png$/;

export async function onRequest({ request, next }: Context): Promise<Response> {
  const url = new URL(request.url);

  // The picture, from the backend, kept by Cloudflare's cache for as long as the backend says.
  const picture = url.pathname.match(PICTURE);
  if (picture) {
    const [, kind, id] = picture;
    // The version the page asked for goes along, so that no cache on the way answers with an older one.
    const answer = await fetch(`${STORE}/share/${kind}/${id}.png${url.search}`, {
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

  const page = url.pathname.match(PAGE);
  const response = await next();
  if (!page || !response.headers.get("Content-Type")?.includes("text/html")) return response;
  const [, kind, id] = page;
  let said: { title: string; description: string; hash: string } | null = null;
  try {
    const answer = await fetch(`${STORE}/share/${kind}/${id}.json`, {
      signal: AbortSignal.timeout(2500),
    });
    if (answer.ok) said = (await answer.json()) as typeof said;
  } catch {
    // A preview without its own words is still a preview: the app's are there.
  }
  if (!said) return response;
  const { title, description, hash } = said;
  const image = `${url.origin}/og/${kind}/${id}.png?v=${hash}`;
  const set = (value: string) => ({
    element: (element: Element) => element.setAttribute("content", value),
  });
  return new HTMLRewriter()
    .on("title", { element: (element) => element.setInnerContent(`${title} · Kiming`) })
    .on('meta[name="description"]', set(description))
    .on('meta[property="og:title"]', set(title))
    .on('meta[property="og:description"]', set(description))
    .on('meta[property="og:image"]', set(image))
    .on("head", {
      element: (element) =>
        element.append(`<meta property="og:url" content="${url.origin}${url.pathname}" />`, {
          html: true,
        }),
    })
    .transform(response);
}
