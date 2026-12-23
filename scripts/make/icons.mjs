// Every icon the app is known by, drawn from the mark below. The app itself draws the mark with the
// word, as one (apps/web/src/ui/logo.tsx).
// Usage (repo root): node scripts/make/icons.mjs
//
// Out, in apps/web/public:
//   favicon.svg            the mark on nothing, in the colours of the viewer's theme
//   favicon.ico            16, 32 and 48 px, for whatever does not take the SVG
//   apple-touch-icon.png   180 px, the mark on the night sky, square (iOS rounds it, and would
//                          fill anything transparent with black)
//   icon-192.png, icon-512.png                  the rounded tile, transparent outside it
//   icon-maskable-192.png, icon-maskable-512.png  the sky to every edge, the mark in the safe zone
//   icon-monochrome-512.png  the mark alone in white, for Android's themed icons
//   mask-icon.svg          one colour, for Safari's pinned tabs
//   (the picture a shared link shows is apps/web/share/og.ts's, on the top card's sky)
// and favicon.svg at the repo root as well, where T3 Code and other tools look for a project's icon.
import { chromium } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const pub = join(root, "apps/web/public");

// The mark: the three discs and the horizon, lowest first, in a square of 64.
const MARK = [
  "M7.76 40.73A7.45 7.45 0 0 1 22.67 40.73Z",
  "M24.55 33.28A7.45 7.45 0 1 1 39.45 33.28A7.45 7.45 0 1 1 24.55 33.28Z",
  "M41.33 25.82A7.45 7.45 0 1 1 56.24 25.82A7.45 7.45 0 1 1 41.33 25.82Z",
  "M4 42.61H60V45.63H4Z",
];
// The same up to 24 px, on the pixel grid.
const SMALL = [
  "M0 44A10 10 0 0 1 20 44Z",
  "M22 34A10 10 0 1 1 42 34A10 10 0 1 1 22 34Z",
  "M44 24A10 10 0 1 1 64 24A10 10 0 1 1 44 24Z",
  "M0 48H64V56H0Z",
];
// The indigo scale (apps/web/src/styles/bearing.css). Three exposures of one rise: on a light
// ground the highest is the darkest, on a dark one the lightest.
const I = {
  50: "#F3F5FF",
  200: "#C3D1FE",
  300: "#9FB5FE",
  400: "#6A85FD",
  500: "#4761F0",
  600: "#3140D6",
  700: "#2232AE",
  800: "#172881",
  900: "#0D1C52",
  950: "#050F2F",
};
const LIGHT = [I[200], I[400], I[600], "#020307"];
const DARK = [I[700], I[500], I[300], "#FFFFFF"];
// On the night of a tile the rise is brighter all through, so that the lowest disc still shows.
const NIGHT = [I[500], I[300], "#E2E9FF", "#FFFFFF"];

const paths = (d, colors) => d.map((p, i) => `<path fill="${colors[i]}" d="${p}"/>`).join("");

/** The night the app's moments are drawn on: deep indigo, a little lighter at the top. */
const sky = (w, h, rx = 0) =>
  `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">` +
  `<stop offset="0" stop-color="${I[800]}"/><stop offset="1" stop-color="${I[950]}"/></linearGradient>` +
  `<radialGradient id="r" cx="0.75" cy="0.15" r="0.8"><stop offset="0" stop-color="${I[600]}" stop-opacity="0.45"/>` +
  `<stop offset="1" stop-color="${I[600]}" stop-opacity="0"/></radialGradient></defs>` +
  `<rect width="${w}" height="${h}" rx="${rx}" fill="url(#g)"/><rect width="${w}" height="${h}" rx="${rx}" fill="url(#r)"/>`;

const svg = (view, body, size) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view}"${size ? ` width="${size[0]}" height="${size[1]}"` : ""}>${body}</svg>`;

/** The mark at `scale` of a square of side 64, centred on its own bounds. */
function placed(d, colors, scale) {
  // MARK spans x 4..60 and y 18.37..45.63; SMALL spans 0..64 and 14..56.
  const [x0, y0, x1, y1] = d === SMALL ? [0, 14, 64, 56] : [4, 18.37, 60, 45.63];
  const s = (64 * scale) / Math.max(x1 - x0, y1 - y0);
  const tx = 32 - ((x0 + x1) / 2) * s;
  const ty = 32 - ((y0 + y1) / 2) * s;
  return `<g transform="translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${s.toFixed(4)})">${paths(d, colors)}</g>`;
}

const adaptive =
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><style>` +
  `.a{fill:${LIGHT[0]}}.b{fill:${LIGHT[1]}}.c{fill:${LIGHT[2]}}.l{fill:${LIGHT[3]}}` +
  `@media (prefers-color-scheme:dark){.a{fill:${DARK[0]}}.b{fill:${DARK[1]}}.c{fill:${DARK[2]}}.l{fill:${DARK[3]}}}` +
  `</style>` +
  SMALL.map((p, i) => `<path class="${"abcl"[i]}" d="${p}"/>`).join("") +
  `</svg>\n`;

// One set of colours for every tab bar, light or dark: the middle of the scale.
const EITHER = [I[300], I[400], I[600], I[500]];
const tile = (rx) => svg("0 0 64 64", sky(64, 64, rx) + placed(MARK, NIGHT, 0.7));
const maskable = svg("0 0 64 64", sky(64, 64) + placed(MARK, NIGHT, 0.56));
const white = ["#fff", "#fff", "#fff", "#fff"];
const mono = svg("0 0 64 64", placed(MARK, white, 0.56));
const pinned = svg("0 0 64 64", placed(SMALL, ["#000", "#000", "#000", "#000"], 1));

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
async function png(markup, w, h = w) {
  await page.setViewportSize({ width: w, height: h });
  const sized = markup.replace("<svg ", `<svg width="${w}" height="${h}" `);
  await page.setContent(
    `<html><body style="margin:0;background:transparent">${sized}</body></html>`,
  );
  return page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: w, height: h } });
}

/** An .ico holding PNGs, which every browser since Vista reads. */
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const at = 6 + i * 16;
    head.writeUInt8(size >= 256 ? 0 : size, at);
    head.writeUInt8(size >= 256 ? 0 : size, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((x) => x.data)]);
}

try {
  const favicon = svg("0 0 64 64", paths(SMALL, EITHER));
  const sizes = [16, 32, 48];
  const icoImages = [];
  for (const size of sizes) icoImages.push({ size, data: await png(favicon, size) });

  const out = {
    "favicon.ico": ico(icoImages),
    "apple-touch-icon.png": await png(tile(0), 180),
    "icon-192.png": await png(tile(14), 192),
    "icon-512.png": await png(tile(14), 512),
    "icon-maskable-192.png": await png(maskable, 192),
    "icon-maskable-512.png": await png(maskable, 512),
    "icon-monochrome-512.png": await png(mono, 512),
  };
  for (const [name, data] of Object.entries(out)) writeFileSync(join(pub, name), data);
  writeFileSync(join(pub, "favicon.svg"), adaptive);
  writeFileSync(join(pub, "mask-icon.svg"), pinned + "\n");
  writeFileSync(join(root, "favicon.svg"), adaptive);
  console.log("icons written:", [...Object.keys(out), "favicon.svg", "mask-icon.svg"].join(", "));
} finally {
  await browser.close();
}
