/** The address of one thing: "/team/cs2-vitality". */
export const pathOf = (kind: string, id: string) => `/${kind}/${encodeURIComponent(id)}`;

/** The address without what follows a `?` or a trailing slash. */
export function cleanPath(path: string): string {
  const bare = path.split(/[?#]/)[0] ?? "/";
  return bare.length > 1 ? bare.replace(/\/+$/, "") : "/";
}

/** A page's kind and the id it names, from its address. */
export function partsOf(path: string): { kind: string; id: string } {
  const [, kind = "", raw = ""] = cleanPath(path).split("/");
  let id = raw;
  try {
    id = decodeURIComponent(raw);
  } catch {
    // An address that is not written properly names nothing.
  }
  return { kind, id };
}

/**
 * The one address a page is known by, without the site: the address without its noise, a name
 * in it written the one way an address writes it. The app and the site come to the same.
 */
export function addressOf(path: string): string {
  const clean = cleanPath(path);
  const { kind, id } = partsOf(clean);
  return id && clean.split("/").length === 3 ? pathOf(kind, id) : clean;
}
