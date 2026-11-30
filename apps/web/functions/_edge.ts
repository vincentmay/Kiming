// What the data addresses under /data/ have in common: they ask a source once and keep the
// answer in Cloudflare's cache at the edge, so that everyone near the same Cloudflare location
// is given that copy until it is due again, and the source is asked once for all of them.
//
// Cloudflare's free plan allows a few milliseconds of computing for each request. Nothing here
// reads what passes through: an answer goes from the source to the cache and to the browser as
// it is, however large.
//
// This file answers no address itself: it has no `onRequest` of its own, and lends its parts to
// the ones under data/.

/** The backend's HTTP address (production), unless the project's settings name another. */
export const STORE = "https://gallant-raccoon-896.convex.site";

/** How Kiming introduces itself to the sources it asks, as their rules want. */
export const AGENT = "Kiming/1.0 (https://kiming.vincentmay.com; non-commercial)";

/**
 * Said on every answer from here, so that the app can tell one from an answer by something else
 * at the same address (the app's own page while this is being deployed, or the development
 * server), which means there is no edge to ask.
 */
const EDGE = "X-Kiming-Edge";

export interface Context {
  request: Request;
  env: { CONVEX_SITE_URL?: string };
  params: Record<string, string | string[]>;
  waitUntil(promise: Promise<unknown>): void;
}

/** Cloudflare's cache at this location; it is shared by everyone this location answers. */
function edgeCache(): Cache {
  return (caches as unknown as { default: Cache }).default;
}

export function storeOf(env: Context["env"] | undefined): string {
  return (env?.CONVEX_SITE_URL ?? STORE).replace(/\/+$/, "");
}

/**
 * The answer kept under `key`, or else the one `ask` gets, kept for `keep` seconds. Only a good
 * answer is kept, and, where the source's "there is none" holds for good (`missing`), that one
 * too. `headers` are what the browser is told, whichever it was.
 */
export async function kept(
  context: Context,
  key: string,
  { keep, missing = false }: { keep: number; missing?: boolean },
  ask: () => Promise<Response>,
  headers: (answer: Response) => Record<string, string>,
): Promise<Response> {
  const cache = edgeCache();
  const request = new Request(key);
  let answer = await cache.match(request);
  if (!answer) {
    let fresh: Response;
    try {
      fresh = await ask();
    } catch {
      return failed(504);
    }
    if (!fresh.ok && !(missing && fresh.status === 404))
      return failed(fresh.status === 503 ? 503 : 502);
    answer = new Response(fresh.body, {
      status: fresh.status,
      headers: {
        "Content-Type": fresh.headers.get("Content-Type") ?? "application/json; charset=utf-8",
        "Cache-Control": `public, max-age=${keep}`,
        "X-Generated-At": fresh.headers.get("X-Generated-At") ?? String(Date.now()),
      },
    });
    context.waitUntil(cache.put(request, answer.clone()));
  }
  const out = new Headers(answer.headers);
  for (const [name, value] of Object.entries(headers(answer))) out.set(name, value);
  out.set(EDGE, "1");
  return new Response(answer.body, { status: answer.status, headers: out });
}

/** No answer: the app then asks the source itself. Nothing on the way may keep this. */
export function failed(status: number): Response {
  return new Response("Not available right now.", {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      [EDGE]: "1",
    },
  });
}
