// Phone-profile measurements with Playwright: iPhone 13 viewport/UA on Chrome, CPU ×4 slower,
// DevTools "Fast 4G" (9 Mb/s down ×0.9, 1.5 Mb/s up ×0.9, 60 ms ×2.75 = 165 ms latency).
// Every run is a fresh context (cold HTTP cache); ops run in order inside one page.
// Usage: node measure.mjs <pageOrigin> <dataBase> <convexUrl> <out.json> [runs=3] [cands=a,b,c,d,p] [throttle=1]
import fs from "node:fs";
import { chromium, devices } from "playwright";

const [origin, base, convexUrl, out, runsS = "3", candsS = "a,b,c,d,p", thr = "1"] = process.argv.slice(2);
const RUNS = Number(runsS);
const fx = JSON.parse(fs.readFileSync(process.env.FIXTURES, "utf8"));
const P = fx.player.pid;
const O = fx.opponent.pid;
const flt = { year: "2024", c: "b", r: "w" };
const plans = {
  a: [["player", { pid: P }], ["filter", flt], ["h2h", { opp: O }], ["game", { id: fx.game }]],
  b: [["player", { pid: P }], ["playerAll", {}], ["filter", flt], ["h2h", { opp: O }], ["game", { id: fx.game }]],
  c: [["player", { pid: P }], ["playerAll", {}], ["filter", flt], ["h2h", { opp: O }], ["game", { id: fx.game }], ["archive", { year: "2024" }]],
  d: [["search", { name: "Carlsen" }], ["player", { pid: P }], ["playerAll", {}], ["filter", flt], ["h2h", { opp: O }], ["game", { id: fx.game }]],
  p: fx.positionsSan.map((s) => ["pos", { san: s }]),
};
const browser = await chromium.launch({ channel: "chrome" });
const results = [];
for (const c of candsS.split(",")) {
  for (let run = 0; run < RUNS; run++) {
    const ctx = await browser.newContext({ ...devices["iPhone 13"], defaultBrowserType: undefined });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    if (thr === "1") {
      await cdp.send("Network.enable");
      await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 165, downloadThroughput: (9e6 / 8) * 0.9, uploadThroughput: (1.5e6 / 8) * 0.9 });
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    }
    let bytes = 0;
    let reqs = 0;
    page.on("requestfinished", async (r) => {
      reqs++;
      try {
        const s = await r.sizes();
        let body = s.responseBodySize;
        // sync XHR from workers (sql.js-httpvfs, DuckDB) reports 0: use the range or Content-Length
        if (!body) {
          const m = /bytes=(\d+)-(\d+)/.exec(r.headers()["range"] || "");
          const resp = await r.response();
          body = m ? Number(m[2]) - Number(m[1]) + 1 : Number(resp?.headers()["content-length"] || 0);
          if (r.method() === "HEAD") body = 0;
        }
        bytes += body + s.responseHeadersSize;
      } catch {}
    });
    page.on("console", (m) => m.type() === "error" && console.log("console:", m.text()));
    const url = `${origin}/?c=${c}&base=${encodeURIComponent(base)}&convex=${encodeURIComponent(convexUrl)}`;
    const t0 = Date.now();
    await page.goto(url);
    await page.waitForFunction(() => window.ready === true, null, { timeout: 120000 });
    const pageLoad = Date.now() - t0;
    const row = { cand: c, run, pageLoadMs: pageLoad, pageBytes: bytes, ops: [] };
    for (const [op, args] of plans[c]) {
      await new Promise((r) => setTimeout(r, 300));
      bytes = 0;
      reqs = 0;
      let res;
      let ms;
      try {
        ({ res, ms } = await page.evaluate(
          async ([op, args]) => {
            const t = performance.now();
            const res = await window.ops[op](args);
            return { res, ms: performance.now() - t };
          },
          [op, args],
        ));
      } catch (e) {
        res = { error: String(e).slice(0, 300) };
      }
      await new Promise((r) => setTimeout(r, 500)); // let requestfinished events land
      row.ops.push({ op, args, ms: ms && Math.round(ms), bytes, reqs, res });
      console.log(c, run, op, ms && Math.round(ms) + "ms", bytes + "B", reqs + "req", JSON.stringify(res));
    }
    results.push(row);
    await ctx.close();
  }
}
await browser.close();
fs.writeFileSync(out, JSON.stringify({ origin, base, throttle: thr === "1", runs: RUNS, fixtures: fx, results }, null, 1));
