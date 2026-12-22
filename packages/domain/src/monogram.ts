import { atLuminance, contrast, rgbOf } from "./signature.ts";

/**
 * A person's monogram: what their disc shows where there is no picture of them. Their initials
 * in white on a soft gradient of their own colour, as a phone's contacts show someone without a
 * photo: legible at the size of a list row, the same in light and dark.
 *
 * The gradient keeps the colour's hue and most of its chroma but sets its lightness, so that
 * white letters stand on every part of it with a contrast of at least 4.5 to 1 (the web's
 * guideline for small text), whatever the colour: a pale yellow pair gives a deep ochre disc, a
 * dark navy one a navy disc a little lighter at the top.
 */
export interface Monogram {
  /** The colour at the top of the disc and at the bottom. */
  top: string;
  bottom: string;
}

/** Luminance at the top and the bottom: white on 0.16 is 5 to 1, on 0.075 is 8.4 to 1. */
const TOP = 0.16;
const BOTTOM = 0.075;

const made = new Map<string, Monogram>();

/** The monogram's gradient for a colour (`#rrggbb`), made once per colour. */
export function monogramOf(colour: string): Monogram {
  let m = made.get(colour);
  if (!m) {
    if (!rgbOf(colour)) return { top: "#5b6070", bottom: "#353844" };
    m = {
      top: atLuminance(colour, TOP, 0.9, -6),
      bottom: atLuminance(colour, BOTTOM, 1.05, 6),
    };
    made.set(colour, m);
  }
  return m;
}

/** How well white letters read on the lighter end of a monogram. */
export function monogramContrast(m: Monogram): number {
  return contrast(rgbOf(m.top)!, [255, 255, 255]);
}

/** Titles and words that are no one's initial. */
const SKIP = new Set([
  "gm",
  "im",
  "fm",
  "cm",
  "wgm",
  "wim",
  "wfm",
  "wcm",
  "nm",
  "de",
  "van",
  "von",
]);

/**
 * A name's initials: the first letter of the first word and of the last ("Garry Kasparov" is
 * "GK", "Jan-Krzysztof Duda" is "JD"), or of the one word there is ("s1mple" is "S"). A name
 * written family first ("Carlsen, Magnus") is turned round. Letters only, in capitals.
 */
export function initialsOf(name: string): string {
  const [family, ...rest] = name.split(",");
  const ordered = rest.length ? `${rest.join(" ")} ${family}` : name;
  const words = ordered
    .replace(/\([^)]*\)/g, " ")
    .split(/[\s\-_.]+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter((w) => w && !SKIP.has(w.toLowerCase()));
  const first = (w: string | undefined) => {
    const letter = /\p{L}/u.exec(w ?? "")?.[0];
    return letter ? letter.toLocaleUpperCase() : "";
  };
  // "910" has no letter: its first figure then.
  if (words.length < 2) return first(words[0]) || first(name.trim()) || (words[0]?.[0] ?? "");
  return `${first(words[0])}${first(words.at(-1))}`;
}
