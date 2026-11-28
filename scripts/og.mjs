// The pictures a shared link and an email show, on the app's own sky (the sign-in page's, at an
// hour picked here), with the lockup in white over it.
// Usage (repo root), with the app running: BASE=http://localhost:5812 node scripts/og.mjs [zone]
//   zone: a time zone whose present hour gives the sky wanted (default: one at about 21:00).
// Out, in apps/web/public: og.png (1200 x 630) and email-header.png (1200 x 240, shown at 600 x 120).
import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pub = join(root, "apps/web/public");
const base = process.env.BASE ?? "http://localhost:5812";

/** A zone whose clock now reads about `hour`, from the whole-hour offsets. */
function zoneAt(hour) {
  const utc = new Date().getUTCHours();
  let offset = (((hour - utc) % 24) + 24) % 24;
  if (offset > 12) offset -= 24;
  // Etc/GMT zones carry the sign the other way round.
  return offset === 0 ? "Etc/GMT" : `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`;
}
const zone = process.argv[2] ?? zoneAt(21);

const logo = readFileSync(join(root, "apps/web/src/bearing/logo.tsx"), "utf8");
const LOCKUP = [
  ...logo.match(/const LOCKUP = \[([\s\S]*?)\] as const;/)[1].matchAll(/"([^"]+)"/g),
].map((m) => m[1]);
const [lx, ly, lw, lh] = logo
  .match(/const LOCKUP_VIEW = \[([^\]]+)\]/)[1]
  .split(",")
  .map(Number);
// On the sky the rise is drawn bright, the line and the word white.
const ON_SKY = ["#6A85FD", "#C3D1FE", "#FFFFFF", "#FFFFFF", "#FFFFFF"];
const lockup = (height) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${lx} ${ly} ${lw} ${lh}" height="${height}" width="${(height * lw) / lh}">` +
  LOCKUP.map((d, i) => `<path fill="${ON_SKY[i]}" d="${d}"/>`).join("") +
  `</svg>`;
const FONT = readFileSync(
  join(
    root,
    "apps/web/node_modules/@fontsource-variable/zalando-sans/files/zalando-sans-latin-wdth-normal.woff2",
  ),
).toString("base64");

const browser = await chromium.launch({ channel: "chrome" });
try {
  /** The sky alone, at a size, from the sign-in page. */
  async function sky(width, height) {
    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: 1,
      colorScheme: "dark",
      timezoneId: zone,
    });
    await page.goto(base + "/sign-in", { waitUntil: "load" });
    await page.addStyleTag({
      content:
        ".bx-sin-top, .bx-sin-main, .bx-sin-foot { visibility: hidden !important; } html { overflow: hidden !important; scrollbar-gutter: auto !important; }",
    });
    await page.waitForTimeout(4000);
    const shot = await page.screenshot();
    await page.close();
    return shot.toString("base64");
  }

  async function compose(width, height, scale, inner) {
    const back = await sky(width * scale > 1600 ? width : width * scale, height * scale);
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
    await page.setContent(
      `<html><head><style>@font-face{font-family:"Zalando Sans";src:url(data:font/woff2;base64,${FONT}) format("woff2");font-weight:100 900;font-stretch:75% 125%}` +
        `body{margin:0;width:${width}px;height:${height}px;background:url(data:image/png;base64,${back}) center/cover;font-family:"Zalando Sans";color:#fff;display:flex;flex-direction:column;justify-content:center;overflow:hidden}</style></head>` +
        `<body>${inner}</body></html>`,
    );
    await page.evaluate(() => document.fonts.ready);
    const shot = await page.screenshot();
    await page.close();
    return shot;
  }

  const og = await compose(
    1200,
    630,
    1,
    `<div style="padding:0 96px">${lockup(64)}` +
      `<div style="margin-top:36px;font-size:62px;font-weight:800;font-stretch:112%;letter-spacing:-0.035em;line-height:1.02;max-width:880px">Everything you follow, coming into view.</div>` +
      `<div style="margin-top:22px;font-size:26px;font-weight:600;color:#E2E9FF">Esports and chess, in your time.</div></div>`,
  );
  writeFileSync(join(pub, "og.png"), og);

  const header = await compose(600, 120, 2, `<div style="padding:0 40px">${lockup(26)}</div>`);
  writeFileSync(join(pub, "email-header.png"), header);
  console.log("written: og.png, email-header.png, sky at", zone);
} finally {
  await browser.close();
}
