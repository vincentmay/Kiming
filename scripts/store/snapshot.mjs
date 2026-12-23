// Takes a read-only snapshot of the store in the shape of `world.json` (what lists read: the
// frame, the settled matches of the last 120 days, the live ones) and writes it to a path.
//
//   node scripts/research/snapshot.mjs <file with VITE_CONVEX_URL=...> <out.json>

import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";

const require = createRequire(new URL("../../apps/web/package.json", import.meta.url));
const { ConvexHttpClient } = require("convex/browser");

const [envPath, out] = process.argv.slice(2);
const url = /^VITE_CONVEX_URL=(.+)$/m.exec(readFileSync(envPath, "utf8"))?.[1]?.trim();
const client = new ConvexHttpClient(url);
const frame = await client.query("world:frame", {});
const since = Date.now() - 120 * 86_400_000;
const [settled, live] = await Promise.all([
  client.query("world:settled", { since }),
  client.query("world:live", {}),
]);
writeFileSync(
  out,
  JSON.stringify({ ...frame, takenAt: new Date().toISOString(), matches: [...settled, ...live] }),
);
console.log(`snapshot: ${settled.length} settled, ${live.length} live -> ${out}`);
