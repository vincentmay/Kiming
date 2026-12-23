/**
 * What this browser keeps for the viewer. A private window may refuse to keep anything, and a
 * full one too: then nothing is remembered, and everything still works for this visit.
 */

/** What is kept under a key; null where nothing is, or where nothing can be. */
export function kept(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** The same, read as JSON; null too where it is no JSON. */
export function keptJson(key: string): unknown {
  try {
    return JSON.parse(kept(key) ?? "null") as unknown;
  } catch {
    return null;
  }
}

/** Keeps something under a key in place of what was there; null forgets it. */
export function keep(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Not remembered; it still holds for this visit.
  }
}
