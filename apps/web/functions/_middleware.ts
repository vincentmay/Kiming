// A link to a match, a team, a player, an event, a club, a comparison, a ranking or a season
// shows that page in a preview: its own title, its own line and its own picture, drawn by the
// backend (convex/http.ts, /share/). Everything else about the page is the app, as before.
// _routes.json keeps every other address away from here, so that the site's files are served
// without this step; the data addresses (/data/, see data/) pass through it untouched.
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

const KINDS = "match|team|player|tournament|org|compare|ranking|season";
const PAGE = /^\/(match|team|player|tournament|org|season|ranking)\/([^/]+)\/?$/;
/** `.jpg`; `.png` is the address pictures had before they were JPEG, and still answers. */
const PICTURE = new RegExp(`^/og/(${KINDS})/([^/]+)\\.(jpg|png)$`);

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
  const page = url.pathname.match(PAGE);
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

/** What the backend says of a page for its preview. */
interface Said {
  title: string;
  description: string;
  alt?: string;
  type?: string;
  hash: string;
}

/** A value made safe to stand inside an attribute written out as HTML. */
function attr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export async function onRequest({ request, next }: Context): Promise<Response> {
  const url = new URL(request.url);

  // The picture, from the backend, kept by Cloudflare's cache for as long as the backend says.
  const picture = url.pathname.match(PICTURE);
  if (picture) {
    const [, kind, id] = picture;
    // The version the page asked for goes along, so that no cache on the way answers with an older one.
    const answer = await fetch(`${STORE}/share/${kind}/${id}.jpg${url.search}`, {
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

  const target = shareTarget(url);
  const response = await next();
  if (!target || !response.headers.get("Content-Type")?.includes("text/html")) return response;
  let said: Said | null = null;
  try {
    const answer = await fetch(`${STORE}/share/${target.kind}/${target.id}.json`, {
      signal: AbortSignal.timeout(2500),
    });
    if (answer.ok) said = (await answer.json()) as Said;
  } catch {
    // A preview without its own words is still a preview: the app's are there.
  }
  if (!said) return response;
  const { title, description, hash } = said;
  const image = `${url.origin}/og/${target.kind}/${target.id}.jpg?v=${hash}`;
  const set = (value: string) => ({
    element: (element: Element) => element.setAttribute("content", value),
  });
  return new HTMLRewriter()
    .on("title", { element: (element) => element.setInnerContent(`${title} · Kiming`) })
    .on('meta[name="description"]', set(description))
    .on('meta[property="og:type"]', set(said.type === "profile" ? "profile" : "website"))
    .on('meta[property="og:title"]', set(title))
    .on('meta[property="og:description"]', set(description))
    .on('meta[property="og:image"]', set(image))
    .on('meta[property="og:image:type"]', set("image/jpeg"))
    .on('meta[property="og:image:alt"]', set(said.alt ?? title))
    .on("head", {
      element: (element) =>
        element.append(`<meta property="og:url" content="${attr(target.canonical)}" />`, {
          html: true,
        }),
    })
    .transform(response);
}
