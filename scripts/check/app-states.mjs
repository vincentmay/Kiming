// Screenshots of the states that are not the normal one (vp dev on :5810): waiting for data,
// could not load, nothing followed yet, nothing found, and a link that leads nowhere.
// Usage: node scripts/check/app-states.mjs [out-dir]

import { APP, folder, keepLocal, launch } from "./browser.mjs";
const out = folder(process.argv[2] ?? ".local/states");
const browser = await launch();
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  locale: "en-GB",
  timezoneId: "Europe/Berlin",
});
await context.addInitScript(keepLocal);
const page = await context.newPage();

await page.goto(APP + "/?world=slow");
await page.waitForSelector(".bx-wt");
await page.screenshot({ path: `${out}/waiting.png` });

await page.goto(APP + "/?world=fail");
await page.waitForSelector(".bx-problem");
await page.screenshot({ path: `${out}/failed.png` });

await page.goto(APP + "/match/no-such-match", { waitUntil: "networkidle" });
await page.waitForSelector(".bx-problem");
await page.screenshot({ path: `${out}/not-found.png` });

await page.goto(APP + "/search", { waitUntil: "networkidle" });
await page.locator(".bx-pal-inp input").fill("zzzz");
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/nothing-found.png` });

// With nothing followed: stored as an empty list, which is what unfollowing everything leaves.
await page.evaluate(() => localStorage.setItem("bearing.follows.v1", "[]"));
for (const [name, path] of [
  ["today-unfollowed", "/"],
  ["following-empty", "/following"],
]) {
  await page.goto(APP + path, { waitUntil: "networkidle" });
  await page.waitForSelector(".bx-tabs");
  await page.evaluate(() => window.bearing?.pause());
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/${name}.png` });
}
console.log(`states -> ${out}`);
await browser.close();
