// The pictures of the site as a whole, on the top card's sky (the hero's): og.png, which a
// shared link to any page without its own picture shows, and the header of the emails. Drawn by
// the same code that draws a page's own picture on the backend (apps/web/convex/shareSky.ts).
// Usage (from apps/web): pnpm dlx tsx share/og.ts
import { Resvg } from "@resvg/resvg-wasm";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import satori from "satori";
import { LOCKUP, LOCKUP_RATIO } from "../convex/shareAssets.ts";
import { fonts, start } from "../convex/shareDraw.ts";
import { type SkyLight, cardSky } from "../convex/shareSky.ts";

const pub = join(dirname(fileURLToPath(import.meta.url)), "../public");
type Node = { type: string; props: Record<string, unknown> };
const div = (style: Record<string, unknown>, ...children: (Node | string)[]): Node => ({
  type: "div",
  props: { style: { display: "flex", ...style }, children },
});
const lockup = (height: number): Node => ({
  type: "img",
  props: {
    src: `data:image/svg+xml;base64,${Buffer.from(LOCKUP).toString("base64")}`,
    style: { height, width: Math.round(height * LOCKUP_RATIO) },
  },
});

/** The brand's own light in the sky: its indigo and the violet beside it. */
const BRAND = (w: number, h: number): SkyLight[] => [
  { x: w * 0.78, y: h * 0.42, r: w * 0.4, a: 0.9, color: "#6A85FD", k: 40 },
  { x: w * 0.98, y: h * 0.1, r: w * 0.3, a: 0.7, color: "#8B5CF6", k: 30 },
];

async function picture(w: number, h: number, scale: number, content: Node): Promise<Uint8Array> {
  const sky = cardSky(w * scale, h * scale, BRAND(w * scale, h * scale));
  const tree = div(
    { width: w, height: h, position: "relative", color: "#fff" },
    { type: "img", props: { src: sky, style: { position: "absolute", width: w, height: h } } },
    content,
  );
  const svg = await satori(tree as unknown as Parameters<typeof satori>[0], {
    width: w,
    height: h,
    fonts: fonts(),
  });
  return new Resvg(svg, { fitTo: { mode: "width", value: w * scale } }).render().asPng();
}

await start();
writeFileSync(
  join(pub, "og.png"),
  await picture(
    1200,
    630,
    1,
    div(
      {
        position: "absolute",
        left: 96,
        top: 0,
        height: 630,
        flexDirection: "column",
        justifyContent: "center",
      },
      lockup(60),
      div(
        {
          marginTop: 40,
          width: 860,
          fontFamily: "Display",
          fontSize: 70,
          lineHeight: 1.02,
          letterSpacing: "-0.04em",
        },
        "Everything you follow, coming into view.",
      ),
      div(
        { marginTop: 24, fontFamily: "Text", fontSize: 28, color: "#E2E9FF" },
        "Esports and chess, in your time.",
      ),
    ),
  ),
);
writeFileSync(
  join(pub, "email-header.png"),
  await picture(
    600,
    120,
    2,
    div({ position: "absolute", left: 40, top: 0, height: 120, alignItems: "center" }, lockup(26)),
  ),
);
console.log("written: og.png, email-header.png");
