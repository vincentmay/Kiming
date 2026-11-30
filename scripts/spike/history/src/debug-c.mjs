// Logs every request candidate C makes, to see how DuckDB-WASM reads Parquet over HTTP.
import { chromium } from "playwright";
const [origin, base] = process.argv.slice(2);
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
page.on("request", (r) => console.log(">", r.method(), r.url().slice(0, 90), r.headers()["range"] || ""));
page.on("requestfinished", async (r) => {
  const s = await r.sizes();
  const resp = await r.response();
  console.log("<", resp.status(), r.url().slice(0, 90), s.responseBodySize, resp.headers()["content-encoding"] || "");
});
page.on("console", (m) => console.log("console", m.type(), m.text().slice(0, 300)));
page.on("worker", (w) => w.on("console", (m) => console.log("wconsole", m.text().slice(0, 300))));
await page.goto(`${origin}/?c=c&base=${encodeURIComponent(base)}`);
await page.waitForFunction(() => window.ready === true);
console.log(await page.evaluate(() => window.ops.player({ pid: 34003 })));
console.log(await page.evaluate(() => window.ops.game({ id: 319016 })));
await browser.close();
