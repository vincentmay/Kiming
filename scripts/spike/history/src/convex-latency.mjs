// Candidate D query latency against the LOCAL Convex backend from Node (no network shaping):
// first call (cold) and the median of 5 repeats (Convex's query cache makes repeats cheap).
// Usage: node convex-latency.mjs <convexUrl> <fixtures.json>
import fs from "node:fs";
import { ConvexHttpClient } from "convex/browser";
import { makeFunctionReference as f } from "convex/server";
const [url, fxFile] = process.argv.slice(2);
if (!/^http:\/\/127\.0\.0\.1:/.test(url)) throw new Error("local backend only");
const fx = JSON.parse(fs.readFileSync(fxFile, "utf8"));
const c = new ConvexHttpClient(url);
const P = fx.player.pid;
const O = fx.opponent.pid;
const cases = [
  ["search", "chess:search", { q: "Carlsen" }],
  ["player page (50)", "chess:playerPage", { p: P, paginationOpts: { numItems: 50, cursor: null } }],
  ["player year 2024 (50)", "chess:playerPage", { p: P, year: "2024", paginationOpts: { numItems: 50, cursor: null } }],
  ["player all rows", "chess:playerAll", { p: P }],
  ["filter 2024 black wins", "chess:playerFiltered", { p: P, year: "2024", c: "b", r: "w", limit: 50 }],
  ["filter opening B9x (all years)", "chess:playerFiltered", { p: P, ecoPrefix: "B9", limit: 50 }],
  ["h2h", "chess:h2h", { p: P, o: O }],
  ["game header", "chess:game", { key: fx.game }],
  ["20 game headers", "chess:games", { keys: Array.from({ length: 20 }, (_, i) => fx.game + i * 1000) }],
];
for (const [name, fn, args] of cases) {
  const times = [];
  let size = 0;
  for (let i = 0; i < 6; i++) {
    const t = performance.now();
    const r = await c.query(f(fn), args);
    times.push(performance.now() - t);
    size = JSON.stringify(r).length;
  }
  const rest = times.slice(1).sort((a, b) => a - b);
  console.log(`${name}\tfirst ${times[0].toFixed(0)} ms\tmedian ${rest[2].toFixed(1)} ms\tresponse ${size} B`);
}
