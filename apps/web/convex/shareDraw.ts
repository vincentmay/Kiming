"use node";

// The picture a shared page shows, 1200 by 630: the sky at night, the lockup, and the page's
// own card. Laid out by satori (to SVG), drawn by resvg (to PNG). Used by shareRender.ts; nothing
// here touches the store.
import { Resvg, initWasm } from "@resvg/resvg-wasm";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import satori from "satori";
import type { ShareCard, ShareFace } from "./shareCard";
import { FONTS, LOCKUP, LOCKUP_RATIO } from "./shareAssets";
import { type SkyLight, cardSky } from "./shareSky";

export const WIDTH = 1200;
export const HEIGHT = 630;
/** The room inside the margins. */
const INSET = 72;
const INNER = WIDTH - 2 * INSET;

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

let ready: Promise<void> | undefined;
/** Makes resvg ready, once. */
export function start(): Promise<void> {
  ready ??= (async () => {
    const require = createRequire(import.meta.url);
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

/** A team's mark stands free; a person's face is round; without either, a disc with letters. */
function face(f: ShareFace, size: number, picture: string | undefined): Node {
  if (picture && !f.person)
    return img(picture, { width: size, height: size, objectFit: "contain" });
  if (picture)
    return img(picture, {
      width: size,
      height: size,
      borderRadius: size / 2,
      objectFit: "cover",
      border: "3px solid rgba(255,255,255,0.35)",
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
      border: "3px solid rgba(255,255,255,0.3)",
      color: f.ink ?? WHITE,
      fontFamily: "Display",
      fontSize: size * 0.3,
      letterSpacing: "-0.02em",
    },
    f.short,
  );
}

/** Long names step down in size so that they keep to one line. */
function fit(text: string, size: number, room: number): number {
  const width = text.length * size * 0.6;
  return width <= room ? size : Math.max(size * 0.55, Math.floor(room / (text.length * 0.6)));
}

function pill(card: ShareCard): Node | null {
  if (!card.state) return null;
  const live = card.state === "live";
  return h(
    "div",
    {
      alignItems: "center",
      gap: 10,
      padding: "10px 20px",
      borderRadius: 999,
      background: live ? WHITE : "rgba(255,255,255,0.16)",
      color: live ? "#2232AE" : WHITE,
      fontFamily: "Display",
      fontSize: 24,
    },
    live ? h("div", { width: 12, height: 12, borderRadius: 6, background: "#3140D6" }) : null,
    live ? "Live" : card.state === "final" ? "Final" : (card.when ?? "Coming up"),
  );
}

function duel(card: ShareCard, pictures: (string | undefined)[]): Node {
  const [a, b] = card.sides!;
  const side = (f: ShareFace, picture: string | undefined, right: boolean) =>
    h(
      "div",
      {
        flexDirection: "column",
        alignItems: right ? "flex-end" : "flex-start",
        width: 330,
        gap: 22,
        opacity: f.lost ? 0.62 : 1,
      },
      face(f, 150, picture),
      h(
        "div",
        {
          fontFamily: "Display",
          fontSize: fit(f.name, 58, 330),
          letterSpacing: "-0.035em",
          color: WHITE,
          lineHeight: 1,
          textAlign: right ? "right" : "left",
        },
        f.name,
      ),
      f.line
        ? h("div", { fontFamily: "Text", fontSize: 24, color: DIM, lineHeight: 1 }, f.line)
        : null,
    );
  const under = card.scoreLine
    ? h("div", { fontFamily: "Text", fontSize: 24, color: SOFT }, card.scoreLine)
    : null;
  const middle = card.score
    ? h(
        "div",
        { flexDirection: "column", alignItems: "center", gap: 14 },
        h(
          "div",
          {
            fontFamily: "Display",
            fontSize: card.score.join("").length > 6 ? 84 : 120,
            letterSpacing: "-0.05em",
            color: WHITE,
            lineHeight: 1,
            alignItems: "center",
            gap: 18,
          },
          card.score[0]!,
          h("div", { color: "rgba(255,255,255,0.45)" }, ":"),
          card.score[1]!,
        ),
        under,
      )
    : h(
        "div",
        { flexDirection: "column", alignItems: "center", gap: 12 },
        h(
          "div",
          { fontFamily: "Display", fontSize: 64, color: WHITE, letterSpacing: "-0.04em" },
          "vs",
        ),
        under,
      );
  return h(
    "div",
    { alignItems: "center", justifyContent: "space-between", width: INNER, flexGrow: 1 },
    side(a!, pictures[0], false),
    middle,
    side(b!, pictures[1], true),
  );
}

function single(card: ShareCard, picture: string | undefined): Node {
  const hero = card.hero!;
  const name = card.name ?? hero.name;
  // An event without a mark of its own is its name alone; anyone else has a face, letters at least.
  const shown = picture || card.kind !== "tournament";
  const room = shown ? INNER - 210 - 48 : INNER;
  // A name runs to two lines before it is made smaller.
  const size = Math.min(88, fit(name, 88, room * 1.8));
  return h(
    "div",
    { alignItems: "center", gap: 48, width: INNER, flexGrow: 1 },
    shown ? face(hero, 210, picture) : null,
    h(
      "div",
      { flexDirection: "column", gap: 18, width: room },
      h(
        "div",
        {
          fontFamily: "Display",
          fontSize: size,
          letterSpacing: "-0.04em",
          lineHeight: 1.02,
          color: WHITE,
          width: room,
          lineClamp: 2,
        },
        name,
      ),
      card.sub ? h("div", { fontFamily: "Text", fontSize: 30, color: SOFT }, card.sub) : null,
      card.facts?.length
        ? h(
            "div",
            { gap: 44, marginTop: 14 },
            ...card.facts.map((f) =>
              h(
                "div",
                { flexDirection: "column", gap: 6 },
                h(
                  "div",
                  {
                    fontFamily: "Display",
                    fontSize: 46,
                    color: WHITE,
                    letterSpacing: "-0.03em",
                    lineHeight: 1,
                  },
                  f.value,
                ),
                h("div", { fontFamily: "Text", fontSize: 21, color: DIM }, f.label),
              ),
            ),
          )
        : null,
    ),
  );
}

/**
 * A face's picture as a data URI, or nothing if it cannot be had. Lichess answers a plain client
 * with 403, so the request says it is a browser.
 */
export async function picture(url: string | undefined): Promise<string | undefined> {
  if (!url) return undefined;
  try {
    const response = await fetch(url, {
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

/** The picture, as PNG. `pictures` are data URIs for the faces: both sides, or the one shown. */
export async function draw(card: ShareCard, pictures: (string | undefined)[]): Promise<Uint8Array> {
  await start();
  // Whoever is shown lights the sky around their face in their colour, as on the page: the
  // faces' centres are where the layout below puts them.
  const lights: SkyLight[] = [];
  const reach = 560;
  if (card.sides) {
    card.sides.slice(0, 2).forEach((f, i) => {
      const [r, a] = f.glow ?? [0.8, 0.5];
      lights.push({
        x: i === 0 ? INSET + 75 : WIDTH - INSET - 75,
        y: 318,
        r: Math.min(WIDTH * 0.46, reach * r),
        a,
        color: f.color ?? "#808080",
        k: 75,
      });
    });
  } else if (card.hero && (pictures[0] || card.kind !== "tournament")) {
    const [r, a] = card.hero.glow ?? [1, 0.85];
    lights.push({
      x: INSET + 105,
      y: 368,
      r: Math.min(WIDTH * 0.46, reach * r),
      a,
      color: card.hero.color ?? "#808080",
      k: 105,
    });
  }
  const t0 = Date.now();
  const sky = cardSky(WIDTH, HEIGHT, lights);
  const t1 = Date.now();
  const tree = h(
    "div",
    {
      width: WIDTH,
      height: HEIGHT,
      position: "relative",
      backgroundColor: "#0D1C52",
      color: WHITE,
    },
    img(sky, {
      position: "absolute",
      left: 0,
      top: 0,
      width: WIDTH,
      height: HEIGHT,
    }),
    h(
      "div",
      {
        position: "absolute",
        left: INSET,
        top: 56,
        width: INNER,
        height: HEIGHT - 56 - 60,
        flexDirection: "column",
      },
      h(
        "div",
        { alignItems: "center", justifyContent: "space-between", width: INNER },
        img(`data:image/svg+xml;base64,${Buffer.from(LOCKUP).toString("base64")}`, {
          height: 40,
          width: Math.round(40 * LOCKUP_RATIO),
        }),
        pill(card),
      ),
      h(
        "div",
        {
          marginTop: 34,
          fontFamily: "Text",
          fontSize: 27,
          color: SOFT,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
          maxWidth: INNER,
        },
        card.eyebrow,
      ),
      card.sides ? duel(card, pictures) : single(card, pictures[0]),
    ),
  );
  const svg = await satori(tree as unknown as Parameters<typeof satori>[0], {
    width: WIDTH,
    height: HEIGHT,
    fonts: fonts(),
  });
  const t2 = Date.now();
  const out = new Resvg(svg, { fitTo: { mode: "width", value: WIDTH } }).render().asPng();
  console.log(`sky ${t1 - t0} ms, layout ${t2 - t1} ms, raster ${Date.now() - t2} ms`);
  return out;
}
