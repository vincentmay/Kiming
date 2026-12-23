"use node";

// The picture a shared page shows, 1200 by 630: the sky at night, the lockup, and the page's
// own card. Laid out by satori (to SVG), drawn by resvg (to pixels), written as JPEG: the sky's
// soft light is many colours, which PNG keeps at half a megabyte and more, too big for some
// apps to show at all, where a JPEG keeps it at a tenth of that. Used by shareRender.ts;
// nothing here touches the store.
//
// Previews are mostly seen small, a third of the picture's width in a chat, so everything that
// carries meaning is large: the face, the name, the facts' figures.
import { Resvg, initWasm } from "@resvg/resvg-wasm";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { commonsThumb } from "@bearing/domain/wikidata";
import jpeg from "jpeg-js";
import satori from "satori";
import type { ShareCard, ShareFace, ShareFact, SharePlace } from "./types";
import { FONTS, LOCKUP, LOCKUP_RATIO } from "./assets";
import type { Light } from "../../../src/ui/sky/nebula";
import { cardSky } from "./sky";

export const WIDTH = 1200;
export const HEIGHT = 630;
/** The room inside the margins. */
const INSET = 64;
const INNER = WIDTH - 2 * INSET;
/** Where the card's own part begins, under the lockup, and where it ends. */
const TOP = 132;
const BOTTOM = HEIGHT - 52;
/** JPEG quality: at 76 the sky shows no steps and the type no fringes, at three quarters of the
 * size it has at 88. The pictures share a small room in the bucket (`share.ts`). */
const QUALITY = 76;
/** Under everything: the sky's deepest colour, so that nothing is ever transparent. */
const GROUND = "#0D1C52";

/** A node of satori's tree. */
type Node = { type: string; props: Record<string, unknown> & { style?: Record<string, unknown> } };
type Child = Node | string | null | false | undefined;

function h(type: string, style: Record<string, unknown>, ...children: Child[]): Node {
  const kids = children.filter((c): c is Node | string => !!c);
  return { type, props: { style: { display: "flex", ...style }, children: kids } };
}
function img(src: string, style: Record<string, unknown>): Node {
  return { type: "img", props: { src, style } };
}

const require = createRequire(import.meta.url);

let ready: Promise<void> | undefined;
/** Makes resvg ready, once. */
export function start(): Promise<void> {
  ready ??= (async () => {
    // The backend keeps its process between runs and may load this module again in it, while
    // resvg, kept outside the bundle, stays ready from the first time.
    await initWasm(readFileSync(require.resolve("@resvg/resvg-wasm/index_bg.wasm"))).catch(
      (error: unknown) => {
        if (!String(error).includes("Already initialized")) throw error;
      },
    );
  })();
  return ready;
}

export const fonts = () =>
  [
    ...FONTS.display.map((data) => ({ name: "Display", data, weight: 800 as const })),
    ...FONTS.text.map((data) => ({ name: "Text", data, weight: 600 as const })),
  ].map((f) => ({ ...f, data: Buffer.from(f.data, "base64"), style: "normal" as const }));

const WHITE = "#FFFFFF";
const SOFT = "#E2E9FF";
const DIM = "#C3D1FE";

/** A colour as rgba with `alpha`, for the glow it casts; a colour that is not #rrggbb casts none. */
function glow(color: string | undefined, alpha: number): string | undefined {
  const m = color?.match(/^#([0-9a-f]{6})$/i);
  if (!m) return undefined;
  const n = parseInt(m[1]!, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/**
 * How wide a line of text is, roughly, in pixels: capitals and figures are wide in the display
 * face, small letters less so, spaces and stops narrow. Close enough to choose a size by.
 */
export function measure(text: string, size: number, face: "Display" | "Text" = "Display"): number {
  let em = 0;
  for (const ch of text) {
    if (ch === " ") em += 0.28;
    else if (/[.,:;'’!|ilIj·-]/.test(ch)) em += 0.32;
    else if (/[MWmw]/.test(ch)) em += 0.95;
    else if (/[A-Z0-9#–]/.test(ch)) em += 0.74;
    else em += 0.6;
  }
  return em * size * (face === "Display" ? 1 : 0.88);
}

/**
 * The largest size up to `size` at which a text keeps to `room` on `lines` lines, down to
 * `least`. On more than one line no word may be wider than the room.
 */
function fit(text: string, size: number, room: number, lines = 1, least = size * 0.45): number {
  const longest = Math.max(...text.split(/\s+/).map((w) => measure(w, 1)));
  const whole = measure(text, 1);
  // A line broken at words is never quite full.
  const fits = (s: number) =>
    lines === 1 ? whole * s <= room : whole * s <= room * lines * 0.86 && longest * s <= room;
  let s = size;
  while (s > least && !fits(s)) s -= 2;
  return Math.max(least, s);
}

/** A picture as drawn: its data URI, and whether it is a mark too dark for the night sky. */
type Pic = { data: string; dark: boolean };
type Pics = Map<string, Pic>;

/**
 * A team's mark, standing free; or, where it is dark all over (a black panther, a navy crest)
 * and would vanish into the night sky, set on a light plate.
 */
function mark(picture: Pic, size: number, style: Record<string, unknown> = {}): Node {
  if (!picture.dark)
    return img(picture.data, { width: size, height: size, objectFit: "contain", ...style });
  return h(
    "div",
    {
      width: size,
      height: size,
      borderRadius: size / 2,
      background: "#E9EEFF",
      alignItems: "center",
      justifyContent: "center",
      ...style,
    },
    img(picture.data, { width: size * 0.66, height: size * 0.66, objectFit: "contain" }),
  );
}

/** A team's mark stands free; a person's face is round; without either, a disc with letters. */
function face(f: ShareFace, size: number, picture: Pic | undefined): Node {
  if (picture && !f.person) return mark(picture, size);
  if (picture)
    return img(picture.data, {
      width: size,
      height: size,
      borderRadius: size / 2,
      objectFit: "cover",
      border: "4px solid rgba(255,255,255,0.4)",
    });
  const shade = glow(f.color, 1);
  return h(
    "div",
    {
      width: size,
      height: size,
      borderRadius: size / 2,
      alignItems: "center",
      justifyContent: "center",
      background: shade ?? "rgba(255,255,255,0.14)",
      border: "4px solid rgba(255,255,255,0.3)",
      color: f.ink ?? WHITE,
      fontFamily: "Display",
      fontSize: fit(f.short, size * 0.34, size * 0.7),
      letterSpacing: "-0.02em",
    },
    f.short,
  );
}

function pill(card: ShareCard): Node | null {
  if (!card.state) return null;
  const live = card.state === "live";
  return h(
    "div",
    {
      alignItems: "center",
      gap: 12,
      padding: "10px 22px",
      borderRadius: 999,
      background: live ? WHITE : "rgba(255,255,255,0.18)",
      color: live ? "#2232AE" : WHITE,
      fontFamily: "Display",
      fontSize: 28,
    },
    live ? h("div", { width: 14, height: 14, borderRadius: 7, background: "#3140D6" }) : null,
    live ? "Live" : card.state === "final" ? "Final" : (card.when ?? "Coming up"),
  );
}

/** A line of small type that ends in an ellipsis where it is too long. */
function line(text: string, style: Record<string, unknown>): Node {
  return h(
    "div",
    {
      whiteSpace: "nowrap",
      overflow: "hidden",
      textOverflow: "ellipsis",
      lineHeight: 1.15,
      ...style,
    },
    text,
  );
}

/** The facts in a row: each a large figure or word, with what it is underneath. */
function facts(list: ShareFact[], room: number, pictures: Pics): Node | null {
  if (!list.length) return null;
  const gap = list.length > 3 ? 44 : 60;
  const small = 50;
  const full = list.length > 3 ? 46 : 54;
  // Where together they would be too wide, the figures are made smaller alike.
  const values = list.map(
    (f) => (f.image && pictures.has(f.image) ? small + 14 : 0) + measure(f.value, full),
  );
  const labels = list.map((f) => measure(f.label, 28, "Text"));
  const free = room - gap * (list.length - 1);
  const wide = (s: number) =>
    list.reduce((sum, _, i) => sum + Math.max(labels[i]!, (values[i]! * s) / full), 0);
  let size = full;
  while (size > 34 && wide(size) * 1.06 > free) size -= 2;
  // Where even then they do not fit, a short fact keeps the room it needs and only a long one
  // gives way, down to an equal share.
  const fits = wide(size) * 1.06 <= free;
  const least = (i: number) =>
    fits
      ? 0
      : Math.min(free / list.length, Math.max(labels[i]!, (values[i]! * size) / full) * 1.08);
  return h(
    "div",
    { gap, width: room },
    ...list.map((f, i) => {
      const picture = f.image ? pictures.get(f.image) : undefined;
      return h(
        "div",
        { flexDirection: "column", gap: 10, flexShrink: 1, minWidth: Math.floor(least(i)) },
        h(
          "div",
          { alignItems: "center", gap: 14, height: 58 },
          picture ? mark(picture, small, { flexShrink: 0 }) : null,
          line(f.value, {
            fontFamily: "Display",
            fontSize: size,
            letterSpacing: "-0.03em",
            color: WHITE,
            flexShrink: 1,
            minWidth: 0,
          }),
        ),
        line(f.label, { fontFamily: "Text", fontSize: 28, color: DIM }),
      );
    }),
  );
}

/** The faces of a match or a comparison, and how tall a side is: a face, two lines of name. */
const FACE = 180;
const SIDE_NAME = 64;
function sideHeight(card: ShareCard): number {
  const line = card.sides?.some((f) => f.line) ? 24 + 34 : 0;
  return FACE + 24 + Math.ceil(SIDE_NAME * 1.02) * 2 + line;
}
/** Where the faces' centres are, from the top: the sides stand in the middle of their room. */
function duelFaceY(card: ShareCard): number {
  const top = TOP - 20 + 35;
  return top + (BOTTOM - top - sideHeight(card)) / 2 + FACE / 2;
}

function duel(card: ShareCard, pictures: Pics): Node {
  const [a, b] = card.sides!;
  const width = 360;
  const side = (f: ShareFace, right: boolean) =>
    h(
      "div",
      {
        flexDirection: "column",
        alignItems: right ? "flex-end" : "flex-start",
        width,
        gap: 24,
        opacity: f.lost ? 0.6 : 1,
      },
      face(f, FACE, f.image ? pictures.get(f.image) : undefined),
      h(
        "div",
        {
          fontFamily: "Display",
          fontSize: fit(f.name, SIDE_NAME, width, 2, 34),
          letterSpacing: "-0.035em",
          color: WHITE,
          lineHeight: 1.02,
          textAlign: right ? "right" : "left",
          justifyContent: right ? "flex-end" : "flex-start",
          width,
          lineClamp: 2,
        },
        f.name,
      ),
      f.line
        ? line(f.line, { fontFamily: "Text", fontSize: 28, color: DIM, maxWidth: width })
        : null,
    );
  // The score or "vs" stands level with the faces; what it is, under it.
  const big = card.score
    ? h(
        "div",
        {
          fontFamily: "Display",
          fontSize: card.score.join("").length > 6 ? 92 : 132,
          letterSpacing: "-0.05em",
          color: WHITE,
          lineHeight: 1,
          alignItems: "center",
          gap: 20,
        },
        card.score[0]!,
        h("div", { color: "rgba(255,255,255,0.45)" }, ":"),
        card.score[1]!,
      )
    : h(
        "div",
        {
          fontFamily: "Display",
          fontSize: 76,
          color: WHITE,
          letterSpacing: "-0.04em",
          lineHeight: 1,
        },
        "vs",
      );
  const middle = h(
    "div",
    {
      position: "relative",
      width: INNER - 2 * width,
      height: FACE,
      alignItems: "center",
      justifyContent: "center",
    },
    big,
    card.scoreLine
      ? h(
          "div",
          {
            position: "absolute",
            top: card.score ? FACE + 4 : FACE / 2 + 54,
            left: 0,
            width: INNER - 2 * width,
            justifyContent: "center",
          },
          line(card.scoreLine, { fontFamily: "Text", fontSize: 28, color: SOFT }),
        )
      : null,
  );
  return h(
    "div",
    { flexGrow: 1, alignItems: "center", width: INNER },
    h(
      "div",
      {
        alignItems: "flex-start",
        justifyContent: "space-between",
        width: INNER,
        height: sideHeight(card),
      },
      side(a!, false),
      middle,
      side(b!, true),
    ),
  );
}

/** The size of the one face a page is about. */
const HERO = 264;
const HERO_GAP = 52;

function single(card: ShareCard, pictures: Pics): Node {
  const hero = card.hero!;
  const name = card.name ?? hero.name;
  const picture = hero.image ? pictures.get(hero.image) : undefined;
  // An event or a season without a mark of its own is its name alone; anyone else has a face,
  // letters at least.
  const shown = !!picture || (card.kind !== "tournament" && card.kind !== "season");
  const room = shown ? INNER - HERO - HERO_GAP : INNER;
  // A name runs to two lines before it is made smaller.
  const size = fit(name, shown ? 120 : 104, room, 2, 54);
  return h(
    "div",
    { alignItems: "center", gap: HERO_GAP, width: INNER, height: BOTTOM - TOP },
    shown ? face(hero, HERO, picture) : null,
    h(
      "div",
      { flexDirection: "column", width: room },
      line(card.eyebrow, { fontFamily: "Text", fontSize: 30, color: SOFT, maxWidth: room }),
      h(
        "div",
        {
          marginTop: 14,
          fontFamily: "Display",
          fontSize: size,
          letterSpacing: "-0.04em",
          lineHeight: 1.0,
          color: WHITE,
          width: room,
          lineClamp: 2,
        },
        name,
      ),
      card.sub
        ? line(card.sub, {
            marginTop: 16,
            fontFamily: "Text",
            fontSize: fit(card.sub, 32, room / 0.88, 1, 26),
            color: SOFT,
            maxWidth: room,
          })
        : null,
      card.facts?.length ? h("div", { marginTop: 38 }, facts(card.facts, room, pictures)) : null,
    ),
  );
}

/** A ranking: its name, and its first three side by side. */
function podium(card: ShareCard, pictures: Pics): Node {
  const places = card.podium ?? [];
  const gap = 36;
  const each = (INNER - gap * (places.length - 1)) / Math.max(1, places.length);
  const disc = 128;
  const place = (p: SharePlace) => {
    const room = each - disc - 22;
    // A team's long name gives way to its tag where it would not fit: "HLE".
    const name = !p.face.person && measure(p.face.name, 34) > room ? p.face.short : p.face.name;
    return h(
      "div",
      { alignItems: "center", gap: 22, width: each },
      face(p.face, disc, p.face.image ? pictures.get(p.face.image) : undefined),
      h(
        "div",
        { flexDirection: "column", width: room, gap: 6 },
        h("div", { fontFamily: "Display", fontSize: 34, color: DIM, lineHeight: 1 }, `#${p.rank}`),
        line(name, {
          fontFamily: "Display",
          fontSize: fit(name, 46, room, 1, 30),
          letterSpacing: "-0.03em",
          color: WHITE,
          maxWidth: room,
        }),
        line(p.value, { fontFamily: "Text", fontSize: 28, color: DIM, maxWidth: room }),
      ),
    );
  };
  const name = card.name ?? "";
  return h(
    "div",
    {
      flexDirection: "column",
      width: INNER,
      height: BOTTOM - TOP,
      justifyContent: "space-between",
    },
    h(
      "div",
      { flexDirection: "column" },
      line(card.eyebrow, { fontFamily: "Text", fontSize: 30, color: SOFT, maxWidth: INNER }),
      h(
        "div",
        {
          marginTop: 12,
          fontFamily: "Display",
          fontSize: fit(name, 92, INNER, 1, 56),
          letterSpacing: "-0.04em",
          lineHeight: 1,
          color: WHITE,
        },
        name,
      ),
      card.sub
        ? line(card.sub, {
            marginTop: 14,
            fontFamily: "Text",
            fontSize: 30,
            color: SOFT,
            maxWidth: INNER,
          })
        : null,
    ),
    h("div", { gap, width: INNER }, ...places.map(place)),
  );
}

/**
 * A face's picture as a data URI, or nothing if it cannot be had. Lichess answers a plain client
 * with 403, so the request says it is a browser.
 */
export async function picture(url: string | undefined): Promise<string | undefined> {
  if (!url) return undefined;
  try {
    const response = await fetch(commonsThumb(url), {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
        Accept: "image/png,image/jpeg,image/svg+xml,image/*;q=0.8",
      },
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) return undefined;
    const type = response.headers.get("content-type")?.split(";")[0] ?? "image/png";
    if (!/^image\/(png|jpeg|svg\+xml|webp|gif)$/.test(type)) return undefined;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > 3_000_000) return undefined;
    return `data:${type};base64,${bytes.toString("base64")}`;
  } catch {
    return undefined;
  }
}

/** Where the faces' light falls in the sky: where the layouts above put the faces. */
function lightsOf(card: ShareCard, pictures: Pics): Light[] {
  const reach = 560;
  if (card.sides)
    return card.sides.slice(0, 2).map((f, i) => {
      const [r, a] = f.glow ?? [0.8, 0.5];
      return {
        x: i === 0 ? INSET + FACE / 2 : WIDTH - INSET - FACE / 2,
        y: duelFaceY(card),
        r: Math.min(WIDTH * 0.46, reach * r),
        a,
        color: f.color ?? "#808080",
        k: FACE / 2,
      };
    });
  if (card.podium)
    return card.podium.slice(0, 3).map((p, i) => ({
      x: INSET + 64 + i * ((INNER + 36) / 3),
      y: BOTTOM - 64,
      r: reach * 0.55,
      a: 0.55,
      color: p.face.color ?? "#808080",
      k: 64,
    }));
  const hero = card.hero;
  const shown =
    hero &&
    ((hero.image && pictures.has(hero.image)) ||
      (card.kind !== "tournament" && card.kind !== "season"));
  if (!hero || !shown) return [];
  const [r, a] = hero.glow ?? [1, 0.85];
  return [
    {
      x: INSET + HERO / 2,
      y: TOP + (BOTTOM - TOP) / 2,
      r: Math.min(WIDTH * 0.46, reach * r),
      a,
      color: hero.color ?? "#808080",
      k: HERO / 2,
    },
  ];
}

/**
 * How bright a picture is where it is not transparent, from 0 (black) to 1: by its brightest
 * channel, so that a saturated red or blue counts as bright, as it shows on the night sky.
 */
function lightness(data: string): number | undefined {
  try {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><image href="${data}" width="48" height="48"/></svg>`;
    const px = new Resvg(svg).render().pixels;
    let sum = 0;
    let weight = 0;
    for (let i = 0; i < px.length; i += 4) {
      const a = px[i + 3]! / 255;
      sum += a * Math.max(px[i]!, px[i + 1]!, px[i + 2]!);
      weight += a;
    }
    // A picture that fills its square has a ground of its own, and needs no plate.
    if (weight > 0.9 * 48 * 48 || weight < 1) return undefined;
    return sum / weight / 255;
  } catch {
    return undefined;
  }
}

/** The pictures as they are drawn, each marked dark or not; faces of people are never dark marks. */
function shown(card: ShareCard, pictures: Map<string, string>): Pics {
  const people = new Set(
    [card.hero, ...(card.sides ?? []), ...(card.podium ?? []).map((p) => p.face)]
      .filter((f) => f?.person && f.image)
      .map((f) => f!.image!),
  );
  const out: Pics = new Map();
  for (const [url, data] of pictures) {
    const light = people.has(url) ? undefined : lightness(data);
    out.set(url, { data, dark: light !== undefined && light < 0.3 });
  }
  return out;
}

/** The picture, as JPEG. `pictures` are data URIs by the address the card names them by. */
export async function draw(card: ShareCard, given: Map<string, string>): Promise<Uint8Array> {
  await start();
  const pictures = shown(card, given);
  const sky = cardSky(WIDTH, HEIGHT, lightsOf(card, pictures));
  const body = card.sides
    ? h(
        "div",
        { flexDirection: "column", width: INNER, height: BOTTOM - TOP + 20, marginTop: -20 },
        line(card.eyebrow, { fontFamily: "Text", fontSize: 30, color: SOFT, maxWidth: INNER }),
        duel(card, pictures),
      )
    : card.podium
      ? podium(card, pictures)
      : single(card, pictures);
  const tree = h(
    "div",
    { width: WIDTH, height: HEIGHT, position: "relative", backgroundColor: GROUND, color: WHITE },
    img(sky, { position: "absolute", left: 0, top: 0, width: WIDTH, height: HEIGHT }),
    h(
      "div",
      {
        position: "absolute",
        left: INSET,
        top: 52,
        width: INNER,
        alignItems: "center",
        justifyContent: "space-between",
      },
      img(`data:image/svg+xml;base64,${Buffer.from(LOCKUP).toString("base64")}`, {
        height: 44,
        width: Math.round(44 * LOCKUP_RATIO),
      }),
      pill(card),
    ),
    h("div", { position: "absolute", left: INSET, top: TOP, width: INNER }, body),
  );
  const svg = await satori(tree as unknown as Parameters<typeof satori>[0], {
    width: WIDTH,
    height: HEIGHT,
    fonts: fonts(),
  });
  const image = new Resvg(svg, {
    fitTo: { mode: "width", value: WIDTH },
    background: GROUND,
  }).render();
  return jpeg.encode({ data: image.pixels, width: image.width, height: image.height }, QUALITY)
    .data;
}
