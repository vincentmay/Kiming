/**
 * A name as search compares it: small letters without accents, and the marks between the
 * parts of a handle ("G2.huNter-", "Marius89..") as spaces.
 */
export function fold(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * Two names typed together ("carlsen nakamura", "vitality vs aurora"): each on its own, or none
 * where what was typed is one name or a sentence.
 */
export function namesIn(typed: string): string[] {
  const sides = typed.split(/ (?:vs|v|versus|against|gegen) /);
  const names = sides.length === 2 ? sides : typed.split(" ");
  return names.length === 2 && names.every((n) => n.trim().length > 1) ? names : [];
}

/** Whether two words are at most one edit apart: a letter more, less, other or swapped. */
function near(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (i === a.length || i === b.length) return Math.abs(a.length - b.length) <= 1;
  const swapped = a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  return (
    swapped ||
    a.slice(i + 1) === b.slice(i + 1) ||
    a.slice(i + 1) === b.slice(i) ||
    a.slice(i) === b.slice(i + 1)
  );
}

/**
 * How well a name answers what was typed, both folded: 0 best, 4 not at all. Several words may
 * stand anywhere in the name and in any order ("singapore pgl"), and one of them may be the game
 * ("cs2 vitality").
 */
export function rankOf(words: string, typed: string, game = ""): number {
  if (!typed) return 4;
  if (words.startsWith(typed)) return 0;
  if (words.includes(` ${typed}`)) return 1;
  if (typed.includes(" ")) {
    const own = `${words} ${game}`.split(" ");
    if (typed.split(" ").every((t) => own.some((w) => w.startsWith(t)))) return 1;
  }
  if (words.includes(typed) || words.replace(/ /g, "").includes(typed.replace(/ /g, ""))) return 2;
  // One slip of the finger, in a word long enough for that to be likely.
  if (typed.length >= 4 && !typed.includes(" "))
    for (const word of words.split(" ")) {
      if (near(word, typed) || near(word.slice(0, typed.length), typed)) return 3;
    }
  return 4;
}
