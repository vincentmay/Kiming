import type { Colors, Player } from "./model.ts";
import { flagColour } from "./sources/flags.ts";

/**
 * Every player's own colour, their signature. Like a player's colour in a game that gives each
 * one a colour of their own, it is worked out from who they are and needs nothing else:
 *
 * - The backbone is a hue taken from the player's id, which never changes. Hues taken that way
 *   are spread evenly round the wheel, so any two players are unlikely to look alike.
 * - The colour of their country's flag, and the most vivid colour in their picture where there
 *   is one, season it: the hue leans a quarter of the way towards the flag, then a third of the
 *   way towards the picture (never more than 36 degrees). A picture found later moves the
 *   colour a little; it does not change it.
 * - It is then held in a band of lightness that stands on both grounds, white and near-black:
 *   at least 2.6 to 1 against white and 3 to 1 against black, with black or white text on it.
 *
 * Colours are mixed in Oklab, where equal steps look equal, and written as #rrggbb.
 *
 * What is worked out and what is kept:
 *
 * - Worked out in the browser every time, nothing kept: the hue from the id, the lean towards
 *   the flag, the blend with a team's or an organisation's colour (`wornWith`), and the monogram
 *   drawn for a player without a picture (`monogramOf`). A player who changes team changes colour
 *   at once.
 * - Kept with the player: only the colour read from their picture (`photoColour`), with a key of
 *   the picture it was read from (`pictureKey`: the address, or for Lichess, whose addresses
 *   carry a signature that can change, the picture's own path).
 * - A picture found or changed: whoever writes it leaves the old colour out and has the new
 *   picture read straight away (`apps/web/convex/photoColours.ts`); a daily sweep catches what
 *   was missed. Until then, and whenever the kept key does not match the picture shown, the
 *   kept colour counts as missing and the id and flag alone give the colour, so a stale colour
 *   is never shown. A picture removed takes its colour with it.
 * - When the picture's colour arrives, the colour moves by at most 36 degrees of hue: a nudge,
 *   not a jump (tested in `tests/signature.test.ts`).
 */

type Rgb = [number, number, number];
/** Lightness 0 to 1, chroma, and hue in degrees. */
type Lch = [number, number, number];

const GOLDEN = 0.618_033_988_749_895;

/** Relative luminance limits: at least 3:1 against black, at least 2.6:1 against white. */
export const BAND = { low: 0.1, high: 0.35 } as const;

/** How far the hue leans towards the flag and towards the picture, and at most how far. */
const TOWARDS_FLAG = 0.25;
const TOWARDS_PHOTO = 0.35;
const PHOTO_REACH = 36;

// ---------------------------------------------------------------------------------------------
// Colour spaces

export function rgbOf(hex: string): Rgb | undefined {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m?.[1]) return undefined;
  return [0, 2, 4].map((i) => parseInt(m[1]!.slice(i, i + 2), 16)) as Rgb;
}

export function hexOf([r, g, b]: Rgb): string {
  const two = (n: number) =>
    Math.round(Math.min(255, Math.max(0, n)))
      .toString(16)
      .padStart(2, "0");
  return `#${two(r)}${two(g)}${two(b)}`;
}

const linear = (c: number) => {
  const x = c / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
};
const gamma = (x: number) =>
  255 * (x <= 0.003_130_8 ? x * 12.92 : 1.055 * Math.max(0, x) ** (1 / 2.4) - 0.055);

/** How much light a colour gives, as the contrast formula of the web's guidelines counts it. */
export function luminance(rgb: Rgb): number {
  return 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
}

export function contrast(a: Rgb, b: Rgb): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

function labOf([r, g, b]: Rgb): Rgb {
  const [R, G, B] = [linear(r), linear(g), linear(b)];
  const l = Math.cbrt(0.412_221_470_8 * R + 0.536_332_536_3 * G + 0.051_445_992_9 * B);
  const m = Math.cbrt(0.211_903_498_2 * R + 0.680_699_545_1 * G + 0.107_396_956_6 * B);
  const s = Math.cbrt(0.088_302_461_9 * R + 0.281_718_837_6 * G + 0.629_978_700_5 * B);
  return [
    0.210_454_255_3 * l + 0.793_617_785 * m - 0.004_072_046_8 * s,
    1.977_998_495_1 * l - 2.428_592_205 * m + 0.450_593_709_9 * s,
    0.025_904_037_1 * l + 0.782_771_766_2 * m - 0.808_675_766 * s,
  ];
}

/** Linear red, green and blue; outside 0 to 1 where the colour cannot be shown. */
function linearOfLab([L, a, b]: Rgb): Rgb {
  const l = (L + 0.396_337_777_4 * a + 0.215_803_757_3 * b) ** 3;
  const m = (L - 0.105_561_345_8 * a - 0.063_854_172_8 * b) ** 3;
  const s = (L - 0.089_484_177_5 * a - 1.291_485_548 * b) ** 3;
  return [
    4.076_741_662_1 * l - 3.307_711_591_3 * m + 0.230_969_929_2 * s,
    -1.268_438_004_6 * l + 2.609_757_401_1 * m - 0.341_319_396_5 * s,
    -0.004_196_086_3 * l - 0.703_418_614_7 * m + 1.707_695_601 * s,
  ];
}

export function lchOf(rgb: Rgb): Lch {
  const [L, a, b] = labOf(rgb);
  return [L, Math.hypot(a, b), ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360];
}

function labOfLch([L, C, h]: Lch): Rgb {
  const r = (h * Math.PI) / 180;
  return [L, C * Math.cos(r), C * Math.sin(r)];
}

const shown = (x: Rgb) => x.every((c) => c >= -1e-4 && c <= 1 + 1e-4);

/** The colour at this lightness and hue with as much of the chroma as the screen can show. */
function inGamut(L: number, C: number, h: number): { rgb: Rgb; C: number } {
  let [lo, hi] = [0, C];
  if (!shown(linearOfLab(labOfLch([L, C, h])))) {
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      if (shown(linearOfLab(labOfLch([L, mid, h])))) lo = mid;
      else hi = mid;
    }
  } else lo = C;
  const lin = linearOfLab(labOfLch([L, lo, h]));
  return { rgb: lin.map(gamma) as Rgb, C: lo };
}

/** How far apart two colours look, in Oklab. */
export function distance(a: string, b: string): number {
  const [x, y] = [rgbOf(a), rgbOf(b)];
  if (!x || !y) return Infinity;
  const [p, q] = [labOf(x), labOf(y)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

/** The turn from one hue to another the short way round, in degrees: -180 to 180. */
export function turn(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180;
}

// ---------------------------------------------------------------------------------------------
// The band

/** The olive hues, between gold and green, which the band can only make muddy. */
const OLIVE = { from: 98, to: 122 } as const;

/**
 * A hue moved out of the olive: the stretch from 60 to 160 degrees is pressed into the parts
 * on either side of it, keeping the order of hues and their spread everywhere else.
 */
export function clearOfOlive(h: number): number {
  const [start, end] = [60, 160];
  if (h < start || h >= end) return h;
  const t = (h - start) / (end - start);
  const side = OLIVE.from - start;
  return t < 0.5 ? start + t * 2 * side : OLIVE.to + (t - 0.5) * 2 * (end - OLIVE.to);
}

/**
 * A colour held to the band: out of the olive, chroma that fits on the screen, and lightness
 * moved, as little as it takes, until it stands on both white and near-black.
 */
export function inBand(L: number, C: number, hue: number): string {
  const h = clearOfOlive(((hue % 360) + 360) % 360);
  const at = (l: number) => inGamut(l, C, h).rgb;
  const y = luminance(at(L));
  if (y >= BAND.low && y <= BAND.high) return hexOf(at(L));
  const want = y < BAND.low ? BAND.low + 0.005 : BAND.high - 0.005;
  let [lo, hi] = y < BAND.low ? [L, 1] : [0, L];
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (luminance(at(mid)) < want) lo = mid;
    else hi = mid;
  }
  return hexOf(at(y < BAND.low ? hi : lo));
}

/**
 * A colour made lighter or darker (`dL`, in Oklab lightness), richer or softer (`chroma`, as a
 * factor) and turned (`dh`, in degrees), as near as the screen can show it. Not held to the band:
 * for a lighter or deeper tone of a colour.
 */
export function shade(hex: string, dL: number, chroma = 1, dh = 0): string {
  const rgb = rgbOf(hex);
  if (!rgb) return hex;
  const [L, C, h] = lchOf(rgb);
  const l = Math.min(0.97, Math.max(0.12, L + dL));
  return hexOf(inGamut(l, C * chroma, (h + dh + 360) % 360).rgb);
}

/**
 * The colour's hue at the lightness that gives it this luminance (`y`, 0 to 1), with its chroma
 * scaled by `chroma` and its hue turned by `dh` degrees, as near as the screen can show it.
 */
export function atLuminance(hex: string, y: number, chroma = 1, dh = 0): string {
  const rgb = rgbOf(hex);
  if (!rgb) return hex;
  const [, C, h0] = lchOf(rgb);
  const h = (h0 + dh + 360) % 360;
  const at = (l: number) => inGamut(l, C * chroma, h).rgb;
  let [lo, hi] = [0, 1];
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (luminance(at(mid)) < y) lo = mid;
    else hi = mid;
  }
  return hexOf(at((lo + hi) / 2));
}

/** Black or white, whichever reads better on the colour. */
export function inkFor(hex: string): "#000" | "#fff" {
  const rgb = rgbOf(hex);
  if (!rgb) return "#fff";
  return contrast(rgb, [0, 0, 0]) >= contrast(rgb, [255, 255, 255]) ? "#000" : "#fff";
}

// ---------------------------------------------------------------------------------------------
// From an id

/** A 32-bit number from text, the same every time (FNV-1a). */
export function hashOf(text: string): number {
  let h = 0x81_1c_9d_c5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01_00_01_93);
  }
  return h >>> 0;
}

/** A number from 0 to 1 for this text and this purpose; spread evenly by the golden ratio. */
export function share(text: string, purpose: string): number {
  return (hashOf(`${purpose}:${text}`) * GOLDEN) % 1;
}

/** The hue a player's id gives them, in degrees. */
export function idHue(id: string): number {
  return share(id, "hue") * 360;
}

/** The colour the id gives on its own, before the flag and the picture season it. */
export function idColour(id: string): string {
  return inBand(0.6 + 0.12 * share(id, "light"), 0.13 + 0.05 * share(id, "chroma"), idHue(id));
}

// ---------------------------------------------------------------------------------------------
// From a picture

/**
 * The most vivid colour in a picture, given its pixels as red, green, blue and alpha, or
 * undefined where it has none to speak of. Not the average: a face averages to the colour of
 * skin, and every player would be beige. Greys, near-blacks and near-whites are left out, and
 * so are skin tones (orange-red hues of moderate saturation). What is left is grouped by hue,
 * each pixel counting by how much colour it has; the strongest group of hues wins.
 */
export function vividIn(pixels: ArrayLike<number>): string | undefined {
  const bins = 24;
  const weight = Array.from({ length: bins }, () => 0);
  const sums = Array.from({ length: bins }, () => [0, 0, 0] as Rgb);
  let seen = 0;
  let vivid = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3]! < 128) continue;
    seen++;
    const rgb: Rgb = [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
    const max = Math.max(...rgb);
    const min = Math.min(...rgb);
    const sat = max ? (max - min) / max : 0;
    // Skin, and hair and wood that share its hues: orange-red and not strongly saturated.
    if (max - min > 0) {
      const [r, g, b] = rgb;
      const d = max - min;
      const hue =
        max === r
          ? (((g - b) / d) * 60 + 360) % 360
          : max === g
            ? ((b - r) / d + 2) * 60
            : ((r - g) / d + 4) * 60;
      if (hue <= 50 && !(sat > 0.68 && max > 140)) continue;
    }
    const lch = lchOf(rgb);
    const [L, C, h] = lch;
    if (L < 0.28 || L > 0.94 || C < 0.06) continue;
    vivid++;
    const bin = Math.floor(h / (360 / bins)) % bins;
    const w = C * C;
    weight[bin]! += w;
    const lab = labOf(rgb);
    sums[bin]![0] += lab[0] * w;
    sums[bin]![1] += lab[1] * w;
    sums[bin]![2] += lab[2] * w;
  }
  // A speck of colour in a grey picture is not the picture's colour.
  if (!seen || vivid / seen < 0.04) return undefined;
  let best = -1;
  let most = 0;
  for (let i = 0; i < bins; i++) {
    const around = weight[(i + bins - 1) % bins]! + weight[i]! + weight[(i + 1) % bins]!;
    if (around > most) [best, most] = [i, around];
  }
  if (best < 0) return undefined;
  const lab: Rgb = [0, 0, 0];
  let total = 0;
  for (const k of [best - 1, best, best + 1]) {
    const j = (k + bins) % bins;
    for (const n of [0, 1, 2] as const) lab[n] += sums[j]![n];
    total += weight[j]!;
  }
  const mean = lab.map((x) => x / total) as Rgb;
  return hexOf(linearOfLab(mean).map(gamma) as Rgb);
}

// ---------------------------------------------------------------------------------------------
// The pair

/** What a player's signature is made of. */
export type Signed = Pick<Player, "id" | "country"> &
  Partial<Pick<Player, "image" | "photoColour">>;

const LICHESS_PICTURES = /^https:\/\/image\.lichess\.org\//;

/**
 * What a picture is known by, for the colour read from it: its address, or for a Lichess
 * picture, whose address carries a signature that can change while the picture stays the same,
 * the path of the picture itself.
 */
export function pictureKey(image: string | undefined): string | undefined {
  if (!image) return undefined;
  if (!LICHESS_PICTURES.test(image)) return image;
  const path = new URL(image).searchParams.get("path");
  return path ? `lichess:${path}` : image;
}

/**
 * Whether the backend can read a picture's colour. Not Lichess's: its picture host turns away
 * requests that are not a browser's (403 to the backend's own fetch, checked 2026-11-28), and
 * that is respected rather than worked around. Its pictures are WebP only besides, and their
 * addresses are signed, so no other kind can be asked for. Those players' colours come from
 * their id and country.
 */
export function readablePicture(image: string): boolean {
  return !LICHESS_PICTURES.test(image);
}

/** The colour read from the picture the player has now; one read from another counts for nothing. */
export function photoColourOf(player: Partial<Pick<Player, "image" | "photoColour">>) {
  const kept = player.photoColour;
  return kept?.colour && kept.from === pictureKey(player.image) ? kept.colour : undefined;
}

/** Two colours too close to be told apart as the two tones of one pair. */
export function tooClose(a: string, b: string): boolean {
  const [x, y] = [rgbOf(a), rgbOf(b)];
  if (!x || !y) return false;
  const [p, q] = [lchOf(x), lchOf(y)];
  // Two hues side by side are alike however different their lightness: a jersey's yellow and
  // the mustard the band makes of it.
  if (p[1] > 0.05 && q[1] > 0.05 && Math.abs(turn(p[2], q[2])) < 32) return true;
  return distance(a, b) < 0.1;
}

/**
 * A player's own pair. The first is their signature; the second is their flag's colour held
 * to the band, or, where they have no flag Kiming knows or it is too close to the first, the
 * hue across the wheel from the first.
 */
export function signatureOf(player: Signed): Colors {
  let L = 0.6 + 0.12 * share(player.id, "light");
  let C = 0.13 + 0.05 * share(player.id, "chroma");
  let h = idHue(player.id);
  const flag = flagColour(player.country);
  const flagLch = flag ? lchOf(rgbOf(flag)!) : undefined;
  if (flagLch && flagLch[1] > 0.04) h = (h + TOWARDS_FLAG * turn(h, flagLch[2]) + 360) % 360;
  const read = photoColourOf(player);
  const photo = read ? rgbOf(read) : undefined;
  if (photo) {
    const [pl, pc, ph] = lchOf(photo);
    const lean = Math.max(-PHOTO_REACH, Math.min(PHOTO_REACH, TOWARDS_PHOTO * turn(h, ph)));
    h = (h + lean + 360) % 360;
    L += TOWARDS_PHOTO * (Math.min(0.75, Math.max(0.55, pl)) - L);
    C += TOWARDS_PHOTO * (Math.min(0.19, Math.max(0.11, pc)) - C);
  }
  const primary = inBand(L, C, h);
  const fromFlag = flagLch
    ? inBand(Math.min(0.72, Math.max(0.58, flagLch[0])), Math.max(0.12, flagLch[1]), flagLch[2])
    : undefined;
  const secondary =
    fromFlag && !tooClose(primary, fromFlag)
      ? fromFlag
      : inBand(L, Math.max(C, 0.13), (h + 150) % 360);
  return { primary, secondary };
}

/**
 * The pair a player wears with their team: the team's colour first, so that a team reads as
 * one, and the player's own as the second tone. Where the player's own is too close to the
 * team's (they are often pictured in its jersey), their second colour stands in. A team
 * without a colour leaves the player in their own.
 */
export function wornWith(team: Colors | undefined, own: Colors): Colors {
  if (!team) return own;
  const second = !tooClose(team.primary, own.primary)
    ? own.primary
    : !tooClose(team.primary, own.secondary)
      ? own.secondary
      : own.primary;
  return { primary: team.primary, secondary: second };
}
