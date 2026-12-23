/** The four places of the frame: everything else is a page further in. */
export const PLACES = ["/", "/schedule", "/rankings", "/following"] as const;

/**
 * Which place an address belongs to (its index), or -1 for a page further in. Every game's
 * ranking is the Rankings tab itself, with another game picked.
 */
export function placeOf(path: string): number {
  if (path.startsWith("/ranking/")) return PLACES.indexOf("/rankings");
  return PLACES.findIndex((to) => (to === "/" ? path === "/" : path.startsWith(to)));
}

/**
 * The place a page further in is part of when it is the first page of a visit, or -1 for one
 * that belongs to whichever place it was opened from.
 */
export function homeOf(path: string): number {
  // A team, a player or an organisation is somebody in a table; a comparison is of two of them.
  if (/^\/(eras|team|player|org|compare|game)\b/.test(path)) return PLACES.indexOf("/rankings");
  // A match, its event, its season and its organiser are dates in a calendar.
  if (/^\/(match|tournament|season|organizer)\//.test(path)) return PLACES.indexOf("/schedule");
  if (path.startsWith("/watch")) return PLACES.indexOf("/");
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
