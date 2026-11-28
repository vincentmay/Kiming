// Screenshots of pages of a running app, light and dark, phone and wide, for a look by eye.
//
//   node scripts/research/shot.mjs <base url> <out dir> <path> [<path>...]
//
// A path may end in `#click=<css selector>` to press something before the picture is taken.

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const [base, out, ...paths] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome" });
const sizes = { phone: { width: 390, height: 844 }, wide: { width: 1280, height: 900 } };
for (const scheme of ["light", "dark"])
  for (const [size, viewport] of Object.entries(sizes)) {
    const page = await browser.newPage({ viewport, colorScheme: scheme });
    for (const raw of paths) {
      const [path, click] = raw.split("#click=");
      await page.goto(base + path, { waitUntil: "load" });
      await page.waitForTimeout(4000);
      if (click) {
        await page.locator(click).first().click();
        await page.waitForTimeout(600);
      }
      const name = `${path.replace(/[^a-z0-9]+/gi, "-")}${click ? "-pressed" : ""}-${size}-${scheme}.png`;
      await page.screenshot({ path: join(out, name), fullPage: true });
      console.log(name);
    }
    await page.close();
  }
await browser.close();
