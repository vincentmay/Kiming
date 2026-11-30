/**
 * Who sat at the board. A player with a FIDE id is `fide-<id>`, the id the app uses for chess
 * players everywhere, so that a live player's page and their history are one page.
 *
 * Without a FIDE id there is only a name, and a name is weak evidence. Such a player is kept
 * apart and marked unresolved, under their normalised name (and federation, where a game says
 * it). Games under the same name are put together only when the name is rare enough to be one
 * person: a name that two FIDE players share, or a name too thin to tell people apart ("Kumar,
 * A", "Wang"), stays apart event by event. Nobody is ever merged into a FIDE player by name.
 */
import { fnv1a } from "@bearing/domain/chess-history";
import { foldText } from "@bearing/domain";

/** Titles some boards write before the name. */
const TITLES = new Set(["gm", "im", "fm", "cm", "wgm", "wim", "wfm", "wcm", "nm", "cgm"]);

/** Names that are no one: empty boards, byes, placeholders. */
const NOBODY =
  /^(\?+|-+|n\.?\s?n\.?|bye|tbd|tba|unknown|anonymous|player|white|black|board|(white|black|player|board)\s*\d+)$/i;

/** Whether a written name stands for no one in particular. */
export function nobody(name: string): boolean {
  return !name.trim() || NOBODY.test(name.trim());
}

/**
 * A name's words, folded and in the order family first: "Carlsen, Magnus" and "Carlsen,Magnus"
 * are ["carlsen", "magnus"]. A name written without a comma keeps the order it was written in,
 * since nothing says which word is the family's.
 */
export function nameWords(name: string): { family: string[]; given: string[] } {
  const words = (text: string) =>
    foldText(text)
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean);
  const [family = "", ...rest] = name.split(",");
  const given = words(rest.join(" "));
  const front = words(family);
  while (front.length > 1 && TITLES.has(front[0]!)) front.shift();
  return { family: front, given };
}

/** "Carlsen, Magnus" is "carlsen-magnus". */
export function nameSlug(name: string): string {
  const { family, given } = nameWords(name);
  return [...family, ...given].join("-");
}

/**
 * A name too thin to tell people apart: a single word, or given names that are only initials
 * ("Kumar, A", "Li, J. H."), or fewer than six letters in all.
 */
export function thinName(name: string): boolean {
  const { family, given } = nameWords(name);
  const all = [...family, ...given];
  if (all.length < 2) return true;
  if (given.length && given.every((w) => w.length === 1)) return true;
  if (!given.length && all.slice(1).every((w) => w.length === 1)) return true;
  return all.join("").length < 6;
}

/** A side of a game, as identity sees it. */
export interface Seat {
  name: string;
  fide?: number;
  fed?: string;
}

/** A short, stable tag for an event, for keeping a common name apart event by event. */
const eventTag = (tour: string) => fnv1a(tour).toString(36);

/**
 * Two passes: `see` every seat of every game, then `key` gives each seat its player id. The
 * first pass is what tells a common name from a rare one.
 */
export class Identities {
  /** By name slug, the FIDE ids that carry the name. */
  private fideBySlug = new Map<string, Set<number>>();
  private done = false;

  see(seat: Seat): void {
    if (!seat.fide || nobody(seat.name)) return;
    const slug = nameSlug(seat.name);
    if (!slug) return;
    let ids = this.fideBySlug.get(slug);
    if (!ids) this.fideBySlug.set(slug, (ids = new Set()));
    ids.add(seat.fide);
  }

  /** Close the first pass: no more `see`. */
  close(): void {
    this.done = true;
  }

  /** Whether a name without FIDE id is common: thin, or carried by two FIDE players or more. */
  common(name: string): boolean {
    return thinName(name) || (this.fideBySlug.get(nameSlug(name))?.size ?? 0) >= 2;
  }

  /** The FIDE player of exactly this name, where there is just one: maybe the same person. */
  maybe(name: string): string | undefined {
    const ids = this.fideBySlug.get(nameSlug(name));
    return ids?.size === 1 ? `fide-${[...ids][0]}` : undefined;
  }

  /**
   * The player id of a seat at a game of the event `tour`, or null for no one. `fide-<id>`, or
   * for a name alone `name-<slug>`, with `.<federation>` where known and `~<event>` where the
   * name is common.
   */
  key(seat: Seat, tour: string | null): string | null {
    if (!this.done) throw new Error("Identities: key() before close()");
    if (seat.fide) return `fide-${seat.fide}`;
    if (nobody(seat.name)) return null;
    const slug = nameSlug(seat.name);
    if (!slug) return null;
    const fed = seat.fed ? `.${seat.fed.toLowerCase().replace(/[^a-z]/g, "")}` : "";
    const scope = this.common(seat.name) ? `~${eventTag(tour ?? "")}` : "";
    return `name-${asciiSlug(slug)}${fed}${scope}`;
  }
}

/**
 * A slug fit for a file name and an address: Latin letters, digits and dashes. A name written in
 * another script ("刘政楠", "Иванов") keeps what Latin it has and is told apart by a hash of the
 * rest.
 */
export function asciiSlug(slug: string): string {
  if (/^[a-z0-9-]+$/.test(slug)) return slug.slice(0, 80);
  const latin = slug
    .replace(/[^a-z0-9-]+/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return `${latin.slice(0, 60)}${latin ? "-" : ""}x${fnv1a(slug).toString(36)}`;
}
