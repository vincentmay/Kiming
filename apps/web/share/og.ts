// The pictures of the site as a whole, on the top card's sky (the hero's): og.png, which a
// shared link to the first page and the like shows; share/<kind>.jpg, the standing picture of
// each kind of page, for one without a picture of its own; and the header of the emails. Drawn by
// the same code that draws a page's own picture on the backend (apps/web/convex/lib/share/sky.ts).
// Usage (from apps/web): pnpm dlx tsx share/og.ts
import { Resvg } from "@resvg/resvg-wasm";
import jpeg from "jpeg-js";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ShareKind } from "@bearing/domain/share";
import satori from "satori";
import { LOCKUP, LOCKUP_RATIO } from "../convex/lib/share/assets.ts";
import { fonts, start } from "../convex/lib/share/draw.ts";
import { cardSky } from "../convex/lib/share/sky.ts";
import type { Light } from "../src/ui/sky/nebula.ts";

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
const BRAND = (w: number, h: number): Light[] => [
  { x: w * 0.78, y: h * 0.42, r: w * 0.4, a: 0.9, color: "#6A85FD", k: 40 },
  { x: w * 0.98, y: h * 0.1, r: w * 0.3, a: 0.7, color: "#8B5CF6", k: 30 },
];

async function picture(w: number, h: number, scale: number, content: Node) {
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
  return new Resvg(svg, { fitTo: { mode: "width", value: w * scale } }).render();
}

/** A headline over a line of text, under the lockup, at the left of a preview's picture. */
const preview = (headline: string, size: number, line: string) =>
  picture(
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
          fontSize: size,
          lineHeight: 1.02,
          letterSpacing: "-0.04em",
        },
        headline,
      ),
      div({ marginTop: 24, fontFamily: "Text", fontSize: 28, color: "#E2E9FF" }, line),
    ),
  );

await start();
writeFileSync(
  join(pub, "og.png"),
  (
    await preview(
      "Everything you follow, coming into view.",
      70,
      "Esports and chess, in your time.",
    )
  ).asPng(),
);

/** What each kind of page is, for whoever is sent a link to one. */
const KINDS: Record<ShareKind, [string, string]> = {
  match: ["Match", "Score, maps, line-ups and head-to-head."],
  team: ["Team", "Line-up, next matches, results and rating."],
  player: ["Player", "Team, role, rating and matches."],
  tournament: ["Event", "Stages, bracket, standings and results."],
  org: ["Club", "Its teams and players, game by game."],
  compare: ["Side by side", "Ratings, form and head-to-head record."],
  ranking: ["Ranking", "The official standings and Kiming’s own ratings."],
  season: ["Season", "Every step, from the first event to the final."],
};
mkdirSync(join(pub, "share"), { recursive: true });
for (const [kind, [headline, line]] of Object.entries(KINDS)) {
  const image = await preview(headline, 128, line);
  writeFileSync(
    join(pub, "share", `${kind}.jpg`),
    jpeg.encode({ data: image.pixels, width: image.width, height: image.height }, 88).data,
  );
}

writeFileSync(
  join(pub, "email-header.png"),
  await picture(
    600,
    120,
    2,
    div({ position: "absolute", left: 40, top: 0, height: 120, alignItems: "center" }, lockup(26)),
  ).then((image) => image.asPng()),
);
console.log("written: og.png, share/*.jpg, email-header.png");
