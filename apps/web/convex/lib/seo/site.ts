import { type SeoPage, SITE } from "@bearing/domain/seo";
import { PAGE_KEPT, SHARE_KINDS, type ShareKind } from "@bearing/domain/share";
import { previewOf } from "../share/card";

/**
 * Where the site answered from, as it says: the address it is known by, or a copy of it on
 * Cloudflare's own addresses for the project or on a developer's machine. It is used for one
 * thing, the address of a preview's standing picture, which a copy serves itself. Any other name is
 * taken for the site's own: the pages are written with the site's address whoever asks, so a
 * made-up name has nothing worked out for it.
 */
export function originOf(url: URL): string {
  const given = url.searchParams.get("origin") ?? "";
  return /^https:\/\/([a-z0-9-]+\.)?bearing-1ev\.pages\.dev$/.test(given) ||
    /^http:\/\/(localhost|127\.0\.0\.1):\d{2,5}$/.test(given)
    ? given
    : SITE;
}

export function json(body: unknown, status: number, keep: number): Response {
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
export const later = () =>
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
export function shareOf(url: URL): { kind: ShareKind; id: string } | undefined {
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
export function told(page: SeoPage | null, preview: Preview | null, settled = false): Response {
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

export function xml(body: string, keep: number): Response {
  return new Response(body, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": `public, max-age=${keep}`,
    },
  });
}
