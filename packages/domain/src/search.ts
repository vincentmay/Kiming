import type { Competitor } from "./model.ts";

/**
 * Words to find a team or player by, for the store's search index and for the screen that
 * filters what the store found.
 *
 * Convex's full-text search splits text into words at spaces and punctuation, lowercases them,
 * and matches whole words, the last one typed also by its beginning. It does not fold accents
 * ("Liêm" is not "liem"), it has no fuzzy matching, and it never finds the middle of a word
 * ("olive" does not find "EvenOliveTM"). So Kiming writes the words itself: folded, split where
 * a handle changes case or is joined by punctuation, and every ending of a handle's words from
 * three letters on, so that the beginning of any ending is the middle of the handle.
 */

/** Letters that plain decomposition leaves alone. */
const LETTERS: Record<string, string> = {
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ø: "o",
  đ: "d",
  ð: "d",
  ł: "l",
  þ: "th",
  ı: "i",
};

/** Lowercase, without accents or marks: "Lê Quang Liêm" is "le quang liem". */
export function foldText(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[ßæœøđðłþı]/g, (c) => LETTERS[c] ?? c);
}

/** The words of a text, folded: split at anything that is not a letter or a digit. */
export function searchWords(text: string): string[] {
  return foldText(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** A handle's parts where its case changes: "EvenOliveTM" is "Even", "Olive", "TM". */
function humps(text: string): string[] {
  return text.match(/\p{Lu}+(?!\p{Ll})|\p{Lu}?\p{Ll}+|\p{N}+/gu) ?? [];
}

/** Convex keeps words of up to 32 characters. */
const LONGEST = 32;
/** Endings shorter than this would find far too much. */
const SHORTEST = 3;

/** Every ending of a word from three letters on, the word itself included. */
function endings(word: string): string[] {
  const out: string[] = [];
  for (let i = 0; i + SHORTEST <= word.length; i++) out.push(word.slice(i));
  return out.length ? out : [word];
}

/**
 * Words of other names a competitor is known by, at most this many. Few on purpose: the index
 * ranks a long row lower, and Tal's two dozen spellings pushed him below every "Taleb".
 */
const AKA_WORDS = 16;

/**
 * The words a competitor is found by, one string for the search index: its handle and name,
 * folded and split, the handle also as one word without its punctuation ("Zy.__." is "zy",
 * "MASSA_" is "massa"), and the endings of the handle's words. `aka` are other names they go by
 * (a chess player's names in other languages, "Michail Tal", and nicknames, "Bobby Fischer"):
 * their first and last words are added whole, without endings.
 */
export function searchTerms(c: Competitor, aka: string[] = []): string {
  // A team is found by its name as a player by their handle; its short tag is a word of it.
  const handle = c.kind === "player" ? c.handle : c.name;
  const name = c.kind === "player" ? (c.name ?? "") : "";
  const short = c.kind === "team" ? c.short : "";
  const out = new Set<string>();
  const add = (word: string) => {
    if (word) out.add(word.slice(0, LONGEST));
  };
  for (const text of [handle, name, short]) for (const w of searchWords(text)) add(w);
  for (const part of handle.split(/[^\p{L}\p{N}]+/u))
    for (const hump of humps(part)) for (const w of searchWords(hump)) add(w);
  const joined = searchWords(handle).join("");
  add(joined);
  for (const w of new Set([joined, ...searchWords(handle)])) for (const e of endings(w)) add(e);
  const before = out.size;
  // The first and last word of each: the given and family names, not the patronymics between.
  for (const name of aka) {
    const words = searchWords(name);
    for (const w of new Set([words[0], words.at(-1)]))
      if (w && out.size - before < AKA_WORDS) add(w);
  }
  return [...out].join(" ");
}

/** Words of a person of note's names, at most this many. */
const NAMED_WORDS = 64;

/**
 * The words a person of note is found by in their own index (`finds.named`): every word of every
 * name they go by, middle names and patronymics too. Only notable people are in that index, so
 * "robert james fischer" and "michail tal" meet a few thousand rows there instead of every
 * Robert and every Taleb.
 */
export function namedTerms(names: string[]): string {
  const out = new Set<string>();
  for (const name of names)
    for (const w of searchWords(name)) if (out.size < NAMED_WORDS) out.add(w.slice(0, LONGEST));
  return [...out].join(" ");
}

/** What was typed, as the search index is asked it: folded words, at most sixteen. */
export function searchText(typed: string): string {
  return searchWords(typed).slice(0, 16).join(" ");
}

/** Whether a name shown on the screen holds what was typed, accents and case aside. */
export function searchHolds(text: string, typed: string): boolean {
  const q = searchWords(typed).join(" ");
  if (!q) return false;
  return (
    searchWords(text).join(" ").includes(q) ||
    searchWords(text).join("").includes(q.replace(/ /g, ""))
  );
}
