/** The four places of the frame: everything else is a page further in. */
export const PLACES = ["/", "/schedule", "/rankings", "/following"] as const;

/** Which place an address belongs to (its index), or -1 for a page further in. */
export function placeOf(path: string): number {
  return PLACES.findIndex((to) => (to === "/" ? path === "/" : path.startsWith(to)));
}

/**
 * The place a page further in is part of when it is the first page of a visit, or -1 for one
 * that belongs to whichever place it was opened from.
 */
export function homeOf(path: string): number {
  if (path.startsWith("/ranking/") || path.startsWith("/eras/")) return PLACES.indexOf("/rankings");
  return placeOf(path);
}

/**
 * How one address is reached from another: between places ("tab"), into a page further in
 * ("in"), or back out to a place ("out"). The page arrives accordingly.
 */
export function moveOf(from: string, to: string): "tab" | "in" | "out" {
  if (placeOf(to) < 0) return "in";
  return placeOf(from) < 0 ? "out" : "tab";
}
