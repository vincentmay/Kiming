/**
 * Who played Lumbra's games. Lumbra writes names one way per source ("Tal, Mikhail N", "Tal,
 * Mihail", "Tal, M", "Tal"), gives a FIDE id where it could find one (mostly from the 1990s on;
 * Karpov's games before then have none), and sometimes gives an old player an id that is not the
 * one Wikidata knows (Fischer's games of 1971 on carry 2000016). So a seat is matched to a person
 * of note (`people.ts`) by evidence, the strongest first, and left to their name where the
 * evidence is not enough: a wrong merge is worse than a split.
 *
 * 1. **FIDE id.** A person's own FIDE ids (Wikidata's) are theirs. An id Wikidata does not know is
 *    taken to be a person's (`adopted`) when four fifths of its games or more give a name that is
 *    wholly theirs (family and given name) and fall in their lifetime. Any other id is `fide-<id>`.
 * 2. **Whole name** ("Fischer, Robert James", "Kasparov, Garry", "Tal, Mikhail N"): the family name
 *    and the first given name are the person's (any of the names Wikidata has for them, in Latin
 *    letters), a further given name agrees with theirs where Wikidata says one (so "Petrosian,
 *    Tigran L" is not Tigran V. Petrosian), exactly one person of note fits, and the game falls in
 *    their life from eight years old on. Two more checks keep namesakes apart: no FIDE player of
 *    exactly this name who is someone else was playing within five years of the game; and either
 *    nine tenths of the name's games or more fall in the person's lifetime (the name is theirs), or
 *    the person has firm games (FIDE id, or such a name) within three years of this one. So
 *    "Fischer, Robert" is Bobby Fischer in 1959 and someone else in 1985.
 * 3. **Initial or family name alone** ("Fischer, R.", "Capablanca"): the person, where the same
 *    event has them by FIDE id or whole name (`event`); or where, within ten years either side,
 *    nineteen of twenty games of that family name (and initial) with a whole name are theirs and
 *    there are at least twenty (`context`): "Capablanca" in 1927, never "Kasparov" in 1995.
 * 4. **Name alone**: `name-<slug>`, as for the broadcasts, unless the name is thin ("Kumar, A"),
 *    carried by two FIDE players or more, or no one ("NN"); those have no page of their own.
 *
 * An undated game takes a whole name's person only where the name is theirs (step 2's nine
 * tenths), and an initial or family name only by the event.
 */
import { foldText } from "@bearing/domain";
import { asciiSlug, nameSlug, nobody, thinName } from "./identity.ts";
import type { WikiPerson } from "./people.ts";

/** The youngest a player's recorded games begin: Capablanca, Morphy and Carlsen at eight to twelve. */
export const YOUNGEST = 8;
/** A master's rating, and the first year ratings were FIDE's: a rated master is someone of note. */
export const MASTER = 2200;
export const RATED = 1970;
const NOW = new Date().getUTCFullYear();

/** Names that are not one person: consultation teams, engines, placeholders. */
const SEVERAL = /[/&+]|\b(allies|consultants?|team|amateurs?|nn)\b/i;

/** A seat's name in words: family first, folded. */
export interface SeatName {
  family: string[];
  given: string[];
  /** Lumbra numbers namesakes ("Fischer, Thomas1"): such a name is never a person of note. */
  numbered: boolean;
}

const words = (text: string) =>
  foldText(text)
    .replace(/[.'’`]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

const TITLES = new Set(["gm", "im", "fm", "cm", "wgm", "wim", "wfm", "wcm", "nm", "dr", "prof"]);

/**
 * "Tal, Mikhail N" is family ["tal"], given ["mikhail", "n"]. A name without a comma and of more
 * than one word is read with its last word as the family name ("Mikhail Tal").
 */
export function seatName(name: string): SeatName {
  const comma = name.indexOf(",");
  let family: string[];
  let given: string[];
  if (comma >= 0) {
    family = words(name.slice(0, comma));
    given = words(name.slice(comma + 1));
  } else {
    const all = words(name);
    family = all.slice(-1);
    given = all.slice(0, -1);
  }
  while (family.length > 1 && TITLES.has(family[0]!)) family.shift();
  while (given.length && TITLES.has(given[0]!)) given.shift();
  return { family, given, numbered: /\d/.test(name) };
}

/** One way a person's name is written: family words and given words, folded. */
export interface Variant {
  family: string;
  given: string[];
}

/**
 * Every way of writing a person's name that their Latin names give: "Robert James Fischer" is
 * Fischer, Robert James; a name that does not end with the family name Wikidata gives (Viswanathan
 * Anand, whose family name it says is Viswanathan) is read both ways.
 */
export function variantsOf(p: Pick<WikiPerson, "name" | "aka" | "family">): Variant[] {
  const out = new Map<string, Variant>();
  const add = (family: string[], given: string[]) => {
    if (!family.length || !given.length || given.length > 4) return;
    const v = { family: family.join("-"), given };
    out.set(`${v.family}|${given.join(" ")}`, v);
  };
  const fam = p.family ? words(p.family) : [];
  for (const name of [p.name, ...p.aka]) {
    if (/\d/.test(name)) continue;
    if (name.includes(",")) {
      const s = seatName(name);
      add(s.family, s.given);
      continue;
    }
    const w = words(name);
    if (w.length < 2 || w.length > 6) continue;
    const n = fam.length;
    if (n && n < w.length && w.slice(-n).join(" ") === fam.join(" ")) add(fam, w.slice(0, -n));
    if (n && n < w.length && w.slice(0, n).join(" ") === fam.join(" ")) add(fam, w.slice(n));
    add(w.slice(-1), w.slice(0, -1));
  }
  return [...out.values()];
}

/** What identity keeps of a person. */
export interface Known {
  id: string;
  q: string;
  born?: number;
  died?: number;
  fides: number[];
  variants: Variant[];
  /** How well known: Wikipedias with an article. */
  links: number;
}

export function knownOf(p: WikiPerson): Known {
  return {
    id: p.id,
    q: p.q,
    ...(p.born && { born: p.born }),
    ...(p.died && { died: p.died }),
    fides: p.fides ?? (p.fide ? [p.fide] : []),
    variants: variantsOf(p),
    links: p.links,
  };
}

/** Whether a game of the year was played in the person's life, from eight years old on. */
export function inLife(p: Pick<Known, "born" | "died">, year: number): boolean {
  if (p.born && year < p.born + YOUNGEST) return false;
  if (p.died && year > p.died) return false;
  if (!p.died && year > NOW) return false;
  return true;
}

export type Fit = "full" | "initial" | "family";

/** How a seat's name fits a person's: wholly, by initial, by family name alone, or not at all. */
export function fitOf(seat: SeatName, p: Pick<Known, "variants">): Fit | undefined {
  if (seat.numbered || !seat.family.length) return undefined;
  const family = seat.family.join("-");
  const mine = p.variants.filter((v) => v.family === family);
  if (!mine.length) return undefined;
  const [g0, g1] = seat.given;
  if (!g0) return "family";
  if (g0.length === 1) return mine.some((v) => v.given[0]![0] === g0) ? "initial" : undefined;
  const same = mine.filter((v) => v.given[0] === g0);
  if (!same.length) return undefined;
  if (g1) {
    // A second given name or initial must agree with the person's, where any name of theirs
    // has one: "Tigran L" is not Tigran Vartanovich.
    const seconds = new Set(same.flatMap((v) => (v.given[1] ? [v.given[1][0]!] : [])));
    const all = new Set(p.variants.flatMap((v) => v.given));
    if (seconds.size && !seconds.has(g1[0]!) && !all.has(g1)) return undefined;
  }
  return "full";
}

/** The event a game is of, for telling who else was there; generic names are no event. */
export function eventKey(event: string | null, year: number): string | undefined {
  if (!event || !year) return undefined;
  const e = event.trim();
  if (/^(\?+|-+|unknown|casual( games?)?|offhand( games?)?|friendly( games?)?|training|corr\.?|correspondence|match|game|blitz|simul)$/i.test(e))
    return undefined;
  return `${e}|${year}`;
}

/** How a seat came to its player: for the report. */
export type How =
  | "fide"
  | "adopted"
  | "full"
  | "undated"
  | "event"
  | "context"
  | "fide-other"
  | "name"
  | "none";

interface SeatStats {
  name: string;
  fide: number;
  parsed: SeatName;
  /** Games by year; 0 for undated. */
  years: Map<number, number>;
  /** Games by year at which the seat had a master's rating (2200 or more). */
  masters: Map<number, number>;
  total: number;
}

/**
 * Two steps, as for the broadcasts: `see` every seat of every game, `close`, then `resolve`
 * each seat. Everything is decided from what was seen, so a seat's player does not depend on
 * the order of the games.
 */
export class LumbraIdentity {
  private people: Known[];
  private byId = new Map<string, Known>();
  private byFide = new Map<number, Known>();
  /** By family words, the people with a variant of it. */
  private byFamily = new Map<string, Known[]>();
  /** By name and FIDE id ("name#fide"), what the games say. */
  private seats = new Map<string, SeatStats>();
  /** By event key, the seats of that event. */
  private events = new Map<string, Set<string>>();
  /** By name slug, the FIDE ids that carry it, with the years they played. */
  private fideBySlug = new Map<string, Map<number, [number, number]>>();
  private closed = false;

  // After close:
  private adopted = new Map<number, Known>();
  private anchors = new Map<string, Set<number>>();
  /** Whether a whole name is the person's own (nine tenths of its games in their life). */
  private owned = new Map<string, Known | null>();
  /** By event, the people firmly there. */
  private present = new Map<string, Set<string>>();
  /** Family (and initial), year: whole-name seats in all, and by person. */
  private context = new Map<string, Map<number, Map<string, number>>>();
  private memo = new Map<string, { pid: string | null; how: How }>();

  constructor(people: Known[]) {
    this.people = people;
    for (const p of people) {
      this.byId.set(p.id, p);
      for (const f of p.fides) this.byFide.set(f, p);
      for (const fam of new Set(p.variants.map((v) => v.family))) {
        let list = this.byFamily.get(fam);
        if (!list) this.byFamily.set(fam, (list = []));
        list.push(p);
      }
    }
  }

  person(pid: string): Known | undefined {
    return this.byId.get(pid);
  }

  private candidates(seat: SeatName): { p: Known; fit: Fit }[] {
    if (seat.numbered || !seat.family.length) return [];
    const out: { p: Known; fit: Fit }[] = [];
    for (const p of this.byFamily.get(seat.family.join("-")) ?? []) {
      const fit = fitOf(seat, p);
      if (fit) out.push({ p, fit });
    }
    return out;
  }

  see(
    name: string,
    fide: number | undefined,
    year: number,
    event: string | undefined,
    elo = 0,
  ): void {
    if (this.closed) throw new Error("LumbraIdentity: see() after close()");
    const key = `${name}#${fide ?? 0}`;
    let s = this.seats.get(key);
    if (!s)
      this.seats.set(
        key,
        (s = {
          name,
          fide: fide ?? 0,
          parsed: seatName(name),
          years: new Map(),
          masters: new Map(),
          total: 0,
        }),
      );
    s.total++;
    if (elo >= MASTER && year >= RATED) s.masters.set(year, (s.masters.get(year) ?? 0) + 1);
    s.years.set(year, (s.years.get(year) ?? 0) + 1);
    if (event) {
      let set = this.events.get(event);
      if (!set) this.events.set(event, (set = new Set()));
      set.add(key);
    }
    if (fide && year && !nobody(name)) {
      const slug = nameSlug(name);
      let ids = this.fideBySlug.get(slug);
      if (!ids) this.fideBySlug.set(slug, (ids = new Map()));
      const span = ids.get(fide);
      if (!span) ids.set(fide, [year, year]);
      else {
        if (year < span[0]) span[0] = year;
        if (year > span[1]) span[1] = year;
      }
    }
  }

  /** The one person a whole name fits in a year, if exactly one does. */
  private whole(s: SeatStats, year: number): Known | undefined {
    const fits = this.candidates(s.parsed).filter(
      (c) => c.fit === "full" && (!year || inLife(c.p, year)),
    );
    return fits.length === 1 ? fits[0]!.p : undefined;
  }

  close(): void {
    this.closed = true;
    // 1. FIDE ids Wikidata does not know, taken by the person whose whole name most games give.
    const byId = new Map<number, SeatStats[]>();
    for (const s of this.seats.values()) {
      if (!s.fide || this.byFide.has(s.fide)) continue;
      let list = byId.get(s.fide);
      if (!list) byId.set(s.fide, (list = []));
      list.push(s);
    }
    // A person who has a FIDE id of their own takes another only where the games give their
    // second given name too ("Spassky, Boris V"): "Karpov, Anatoly" with an id of its own is a
    // namesake.
    const second = (s: SeatStats, p: Known) => {
      const [g0, g1] = s.parsed.given;
      if (!g1) return false;
      return p.variants.some((v) => v.given[0] === g0 && v.given[1]?.[0] === g1[0]);
    };
    for (const [fide, list] of byId) {
      const votes = new Map<Known, number>();
      let total = 0;
      for (const s of list)
        for (const [year, n] of s.years) {
          total += n;
          const p = year ? this.whole(s, year) : undefined;
          if (p && (!p.fides.length || second(s, p))) votes.set(p, (votes.get(p) ?? 0) + n);
        }
      for (const [p, n] of votes) if (n >= 0.8 * total) this.adopted.set(fide, p);
    }
    // 2. Whole names that are a person's own, and each person's firm years.
    const firm = (p: Known, year: number) => {
      if (!year) return;
      let set = this.anchors.get(p.id);
      if (!set) this.anchors.set(p.id, (set = new Set()));
      set.add(year);
    };
    // First the firmest: FIDE ids, and distinctive whole names (two given names written out,
    // "Fischer, Robert James") nearly all of whose games fall in the person's life.
    const whole: { s: SeatStats; p: Known; life: number; dated: number }[] = [];
    for (const s of this.seats.values()) {
      const p = s.fide ? (this.byFide.get(s.fide) ?? this.adopted.get(s.fide)) : undefined;
      if (p) {
        for (const year of s.years.keys()) if (year && inLife(p, year)) firm(p, year);
        continue;
      }
      if (s.fide) continue;
      const fits = this.candidates(s.parsed).filter((c) => c.fit === "full");
      if (fits.length !== 1) continue;
      const person = fits[0]!.p;
      let dated = 0;
      let life = 0;
      for (const [year, n] of s.years) {
        if (!year) continue;
        dated += n;
        if (inLife(person, year) && this.whole(s, year) === person) life += n;
      }
      whole.push({ s, p: person, life, dated });
      const [, g1] = s.parsed.given;
      if (dated && life >= 0.9 * dated && g1 && g1.length > 1)
        for (const year of s.years.keys())
          if (year && inLife(person, year) && this.noNamesake(s, year, person)) firm(person, year);
      // A rated master of the person's whole name, in their life, with no FIDE namesake: them.
      for (const year of s.masters.keys())
        if (inLife(person, year) && this.whole(s, year) === person && this.noNamesake(s, year, person))
          firm(person, year);
    }
    // Then a whole name is the person's own where nine tenths of its games fall in their life
    // and, where they have firm games, within three years of one: "Fischer, Robert" in club
    // games of the 1980s is someone else's name too.
    const near = (p: Known, year: number) => {
      const set = this.anchors.get(p.id);
      if (!set) return false;
      for (let y = year - 3; y <= year + 3; y++) if (set.has(y)) return true;
      return false;
    };
    const owned: { s: SeatStats; p: Known }[] = [];
    for (const { s, p, life, dated } of whole) {
      let close = 0;
      if (this.anchors.has(p.id))
        for (const [year, n] of s.years) if (year && near(p, year)) close += n;
      const own =
        dated > 0 && life >= 0.9 * dated && (!this.anchors.has(p.id) || close >= 0.9 * dated);
      this.owned.set(s.name, own ? p : null);
      if (own) owned.push({ s, p });
    }
    for (const { s, p } of owned)
      for (const year of s.years.keys())
        if (year && inLife(p, year) && this.noNamesake(s, year, p)) firm(p, year);
    // 3. Who was firmly at each event, and the whole-name seats by family and year.
    for (const [event, keys] of this.events) {
      for (const key of keys) {
        const s = this.seats.get(key)!;
        const year = Number(event.slice(event.lastIndexOf("|") + 1));
        const r = this.strong(s, year);
        if (r.pid && this.byId.has(r.pid)) {
          let set = this.present.get(event);
          if (!set) this.present.set(event, (set = new Set()));
          set.add(r.pid);
        }
      }
    }
    for (const s of this.seats.values()) {
      const [g0] = s.parsed.given;
      if (!g0 || g0.length < 2 || s.parsed.numbered || !s.parsed.family.length) continue;
      const fam = s.parsed.family.join("-");
      for (const [year, n] of s.years) {
        if (!year) continue;
        const r = this.strong(s, year);
        const who = r.pid && this.byId.has(r.pid) ? r.pid : "";
        for (const key of [fam, `${fam}|${g0[0]}`]) {
          let years = this.context.get(key);
          if (!years) this.context.set(key, (years = new Map()));
          let tally = years.get(year);
          if (!tally) years.set(year, (tally = new Map()));
          tally.set(who, (tally.get(who) ?? 0) + n);
          tally.set("*", (tally.get("*") ?? 0) + n);
        }
      }
    }
  }

  /** No FIDE player of exactly this name but the person was playing within five years. */
  private noNamesake(s: SeatStats, year: number, p: Known): boolean {
    const ids = this.fideBySlug.get(nameSlug(s.name));
    if (!ids) return true;
    for (const [fide, [from, to]] of ids) {
      if (p.fides.includes(fide) || this.adopted.get(fide) === p) continue;
      if (!year || (year >= from - 5 && year <= to + 5)) return false;
    }
    return true;
  }

  /** Step 2's checks for a whole name in a year. */
  private fullOk(s: SeatStats, year: number, p: Known): boolean {
    if (!this.noNamesake(s, year, p)) return false;
    if (this.owned.get(s.name) === p) return true;
    const firm = this.anchors.get(p.id);
    if (!firm) return false;
    for (let y = year - 3; y <= year + 3; y++) if (firm.has(y)) return true;
    return false;
  }

  /** Steps 1 and 2: a FIDE id, or a whole name. */
  private strong(s: SeatStats, year: number): { pid: string | null; how: How } {
    if (s.fide) {
      const own = this.byFide.get(s.fide);
      if (own) return year && !inLife(own, year) ? this.byName(s) : { pid: own.id, how: "fide" };
      const adopted = this.adopted.get(s.fide);
      if (adopted && year && inLife(adopted, year)) return { pid: adopted.id, how: "adopted" };
      return { pid: `fide-${s.fide}`, how: "fide-other" };
    }
    if (!year) {
      const p = this.owned.get(s.name);
      return p && this.noNamesake(s, 0, p) ? { pid: p.id, how: "undated" } : { pid: null, how: "none" };
    }
    const p = this.whole(s, year);
    if (p && this.fullOk(s, year, p)) return { pid: p.id, how: "full" };
    return { pid: null, how: "none" };
  }

  /** Step 4: a player known by name alone, or no one. */
  private byName(s: SeatStats): { pid: string | null; how: How } {
    const name = s.name;
    if (nobody(name) || SEVERAL.test(name) || thinName(name)) return { pid: null, how: "none" };
    const slug = nameSlug(name);
    if (!slug || (this.fideBySlug.get(slug)?.size ?? 0) >= 2) return { pid: null, how: "none" };
    return { pid: `name-${asciiSlug(slug)}`, how: "name" };
  }

  /** The player id of a seat, and how it was decided. */
  resolve(
    name: string,
    fide: number | undefined,
    year: number,
    event: string | undefined,
  ): { pid: string | null; how: How } {
    if (!this.closed) throw new Error("LumbraIdentity: resolve() before close()");
    const key = `${name}#${fide ?? 0}`;
    const s = this.seats.get(key);
    if (!s) throw new Error(`LumbraIdentity: ${key} was never seen`);
    const memoKey = `${key}|${year}|${event ?? ""}`;
    const memo = this.memo.get(memoKey);
    if (memo) return memo;
    let r = this.strong(s, year);
    if (!r.pid && !s.fide) r = this.weak(s, year, event) ?? this.byName(s);
    // Seats of one event share the answer; a name's answer in a year without an event too.
    if (this.memo.size < 4_000_000) this.memo.set(memoKey, r);
    return r;
  }

  /** Step 3: an initial or a family name alone. */
  private weak(
    s: SeatStats,
    year: number,
    event: string | undefined,
  ): { pid: string; how: How } | undefined {
    const [g0] = s.parsed.given;
    if (g0 && g0.length > 1) return undefined;
    const fits = this.candidates(s.parsed).filter(
      (c) => (c.fit === "initial" || c.fit === "family") && (!year || inLife(c.p, year)),
    );
    if (!fits.length) return undefined;
    const there = event ? this.present.get(event) : undefined;
    if (there) {
      const at = fits.filter((c) => there.has(c.p.id));
      if (at.length === 1) return { pid: at[0]!.p.id, how: "event" };
    }
    if (!year || fits.length !== 1) return undefined;
    const p = fits[0]!.p;
    const fam = s.parsed.family.join("-");
    const years = this.context.get(g0 ? `${fam}|${g0}` : fam);
    if (!years) return undefined;
    let all = 0;
    let theirs = 0;
    for (let y = year - 10; y <= year + 10; y++) {
      const t = years.get(y);
      if (!t) continue;
      all += t.get("*") ?? 0;
      theirs += t.get(p.id) ?? 0;
    }
    return theirs >= 20 && theirs >= 0.95 * all ? { pid: p.id, how: "context" } : undefined;
  }

  /** Every FIDE id adopted by a person, for the report. */
  adoptions(): { fide: number; id: string }[] {
    return [...this.adopted].map(([fide, p]) => ({ fide, id: p.id }));
  }

  get size(): number {
    return this.seats.size;
  }

  /** The people known, for the order the upload goes in. */
  known(): Known[] {
    return this.people;
  }
}
