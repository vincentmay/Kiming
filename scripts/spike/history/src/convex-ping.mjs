// One cheap indexed query against the local backend, timed. Usage: node convex-ping.mjs <url>
import { ConvexHttpClient } from "convex/browser";
import { makeFunctionReference as f } from "convex/server";
const c = new ConvexHttpClient(process.argv[2]);
const t = performance.now();
try {
  const r = await c.query(f("chess:game"), { key: 319016 });
  console.log("game", JSON.stringify(r), (performance.now() - t).toFixed(0) + "ms");
  const t2 = performance.now();
  const s = await c.query(f("chess:playerPage"), { p: 34003, paginationOpts: { numItems: 5, cursor: null } });
  console.log("sides page", s.page.length, (performance.now() - t2).toFixed(0) + "ms");
} catch (e) {
  console.log("ERR", String(e).slice(0, 300), (performance.now() - t).toFixed(0) + "ms");
}
