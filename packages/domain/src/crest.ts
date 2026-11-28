import type { Colors } from "./model.ts";
import { inBand, lchOf, rgbOf, shade, share } from "./signature.ts";

/**
 * A player's crest: what their disc shows where there is no picture of them. A small piece of
 * the sky Kiming is drawn on, in their own pair: a gradient from the light to the deep of their
 * colour, with soft lights drifting in it (one in their second colour, one pale glow, one in a
 * hue of their own beside the first) and, for some, a faint arc and a few stars. Where each
 * light stands, how large it is, the gradient's angle and the arc all come from the player's
 * id, so the crest is theirs alone and never changes, while the colours follow their pair (a
 * player who changes team changes crest colours at once). The middle is kept calm, for the
 * letters set on it.
 *
 * Worked out in the browser, drawn as SVG, kept nowhere.
 */
export interface Crest {
  /** Direction of the gradient, in degrees, and its two ends. */
  angle: number;
  light: string;
  deep: string;
  orbs: { x: number; y: number; r: number; colour: string; alpha: number }[];
  /** A faint arc across the crest, for about half the players. */
  arc?: { rotate: number; rx: number; ry: number; dy: number; alpha: number };
  stars: { x: number; y: number; r: number; alpha: number }[];
}

const TAU = Math.PI * 2;

export function crestOf(id: string, pair: Colors): Crest {
  const s = (purpose: string) => share(id, `crest-${purpose}`);
  const base = pair.primary;
  const lch = lchOf(rgbOf(base) ?? [128, 128, 128]);
  const toward = (s("deep-turn") - 0.5) * 40;
  const turnOwn = (s("accent-side") < 0.5 ? -1 : 1) * (45 + 45 * s("accent-turn"));
  // Where the lights stand: three directions about a third of a turn apart, starting anywhere.
  const start = s("start") * TAU;
  const at = (n: number, spread: number, reach: number) => {
    const a = start + n * (TAU / 3) + (s(`a${n}`) - 0.5) * spread;
    const d = reach + 10 * s(`d${n}`);
    return { x: 50 + Math.cos(a) * d, y: 50 + Math.sin(a) * d };
  };
  const orbs = [
    { ...at(0, 0.6, 34), r: 40 + 14 * s("r0"), colour: pair.secondary, alpha: 0.85 },
    { ...at(1, 0.8, 30), r: 28 + 10 * s("r1"), colour: shade(base, 0.2, 0.55), alpha: 0.7 },
    {
      ...at(2, 0.8, 32),
      r: 22 + 10 * s("r2"),
      colour: inBand(lch[0] + 0.04, Math.max(0.12, lch[1]), lch[2] + turnOwn),
      alpha: 0.65,
    },
  ];
  const stars = Array.from({ length: 2 + Math.floor(3 * s("stars")) }, (_, i) => {
    const a = s(`sa${i}`) * TAU;
    const d = 30 + 16 * s(`sd${i}`);
    return {
      x: 50 + Math.cos(a) * d,
      y: 50 + Math.sin(a) * d,
      r: 0.8 + 0.9 * s(`sr${i}`),
      alpha: 0.55 + 0.35 * s(`sx${i}`),
    };
  });
  return {
    angle: s("angle") * 360,
    light: shade(base, 0.08, 0.95, -10),
    deep: shade(base, -0.17, 1.05, toward),
    orbs,
    arc:
      s("arc") < 0.5
        ? {
            rotate: s("arc-turn") * 180,
            rx: 62 + 14 * s("arc-rx"),
            ry: 16 + 12 * s("arc-ry"),
            dy: (s("arc-dy") - 0.5) * 30,
            alpha: 0.14 + 0.08 * s("arc-alpha"),
          }
        : undefined,
    stars,
  };
}

const n = (x: number) => Number(x.toFixed(2));

/** The crest as a whole SVG document, 100 by 100, round. */
export function crestSvg(crest: Crest): string {
  const rad = (crest.angle * Math.PI) / 180;
  const [x1, y1] = [50 - Math.cos(rad) * 50, 50 - Math.sin(rad) * 50];
  const [x2, y2] = [50 + Math.cos(rad) * 50, 50 + Math.sin(rad) * 50];
  const glows = crest.orbs
    .map(
      (o, i) =>
        `<radialGradient id="o${i}"><stop offset="0" stop-color="${o.colour}" stop-opacity="${o.alpha}"/><stop offset=".5" stop-color="${o.colour}" stop-opacity="${n(o.alpha * 0.45)}"/><stop offset="1" stop-color="${o.colour}" stop-opacity="0"/></radialGradient>`,
    )
    .join("");
  const orbs = crest.orbs
    .map((o, i) => `<circle cx="${n(o.x)}" cy="${n(o.y)}" r="${n(o.r)}" fill="url(#o${i})"/>`)
    .join("");
  const arc = crest.arc
    ? `<ellipse cx="50" cy="${n(50 + crest.arc.dy)}" rx="${n(crest.arc.rx)}" ry="${n(crest.arc.ry)}" fill="none" stroke="#fff" stroke-width="5" stroke-opacity="${n(crest.arc.alpha)}" transform="rotate(${n(crest.arc.rotate)} 50 50)"/>`
    : "";
  const stars = crest.stars
    .map(
      (s) =>
        `<circle cx="${n(s.x)}" cy="${n(s.y)}" r="${n(s.r)}" fill="#fff" fill-opacity="${n(s.alpha)}"/>`,
    )
    .join("");
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">` +
    `<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}"><stop offset="0" stop-color="${crest.light}"/><stop offset="1" stop-color="${crest.deep}"/></linearGradient>${glows}<clipPath id="c"><circle cx="50" cy="50" r="50"/></clipPath></defs>` +
    `<g clip-path="url(#c)"><rect width="100" height="100" fill="url(#g)"/>${orbs}${arc}${stars}</g></svg>`
  );
}

const made = new Map<string, string>();

/** The crest as an address an element can show, made once per player and pair. */
export function crestImage(id: string, pair: Colors): string {
  const key = `${id}|${pair.primary}|${pair.secondary}`;
  let uri = made.get(key);
  if (!uri) {
    uri = `data:image/svg+xml,${encodeURIComponent(crestSvg(crestOf(id, pair)))}`;
    made.set(key, uri);
  }
  return uri;
}
