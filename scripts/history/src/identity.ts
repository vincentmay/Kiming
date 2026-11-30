/**
 * Who sat at the board. A player with a FIDE id is `fide-<id>`, the id the app uses for chess
 * players everywhere, so that a live player's page and their history are one page.
 *
 * Without a FIDE id there is only a name, and a name is weak evidence. Such a player is kept
 * apart and marked unresolved, under their normalised name (and federation, where a game says
 * it). Games under the same name are put together only when the name is rare enough to be one
 * person: a name that two FIDE players share, or a name too thin to tell people apart ("Kumar,
 * A", "Wang"), stays apart event by event. Nobody is ever merged into a FIDE player by name.
 *
 * Wikidata's chess people (`people.ts`) add two things. A FIDE player is also a Wikidata person
 * (`qid`). And the great players of before FIDE's ids are `wd-<QID>`: a game without FIDE ids
 * whose name is one such person's alone, played while they lived, is theirs. A game that names
 * someone long dead is an old game shown again, not one they played that day (`ghost`).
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

/** What identity needs of a Wikidata person (`WikiPerson`). */
export interface Known {
  q: string;
  id: string;
  fide?: number;
  born?: number;
  died?: number;
  /** Their names as games would write them (`slugsOf`). */
  slugs: string[];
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
  /** Wikidata's people: by FIDE id, by player id, and the ones without FIDE id by name. */
  private byFide = new Map<number, Known>();
  private byId = new Map<string, Known>();
  private bySlug = new Map<string, Known | null>();

  constructor(people: Known[] = []) {
    for (const p of people) {
      this.byId.set(p.id, p);
      if (p.fide) this.byFide.set(p.fide, p);
      if (p.fide || !p.died) continue;
      // Only the dead without a FIDE id are found by name: a living player has an id.
      for (const slug of p.slugs) this.bySlug.set(slug, this.bySlug.has(slug) ? null : p);
    }
  }

  /** The Wikidata person a player id stands for, where there is one. */
  person(pid: string): Known | undefined {
    const known = this.byId.get(pid);
    if (known) return known;
    return pid.startsWith("fide-") ? this.byFide.get(Number(pid.slice(5))) : undefined;
  }

  /**
   * The dead player without FIDE id whom a name stands for, where it is theirs alone: no other
   * person of note and no FIDE player of the games carries it, and it is not thin.
   */
  private famous(seat: Seat): Known | undefined {
    if (seat.fide || nobody(seat.name) || thinName(seat.name)) return undefined;
    const slug = nameSlug(seat.name);
    if (!slug || this.fideBySlug.has(slug)) return undefined;
    return this.bySlug.get(slug) ?? undefined;
  }

  /**
   * A seat that names a player of note who had died before the year of the game: where the game
   * has neither result nor clock, an old one shown again (a broadcast showing the famous game an
   * exhibition starts from). A game played is a namesake's (`markOf`).
   */
  ghost(seat: Seat, day: string): Known | undefined {
    const p = this.famous(seat);
    return p?.died && Number(day.slice(0, 4)) > p.died ? p : undefined;
  }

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
   * The player id of a seat at a game of the event `tour` on `day`, or null for no one.
   * `fide-<id>`; `wd-<QID>` for a great player of the past by name; or for a name alone
   * `name-<slug>`, with `.<federation>` where known and `~<event>` where the name is common.
   */
  key(seat: Seat, tour: string | null, day?: string): string | null {
    if (!this.done) throw new Error("Identities: key() before close()");
    if (seat.fide) return `fide-${seat.fide}`;
    if (nobody(seat.name)) return null;
    // A great player of the past, at a game played in their lifetime (from six years old on).
    const famous = day ? this.famous(seat) : undefined;
    const year = Number(day?.slice(0, 4));
    if (famous && year <= famous.died! && (!famous.born || year >= famous.born + 6))
      return famous.id;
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
