// A local copy of Kiming's `results` table for the ratings' backtests (RATINGS.md §3.5, §16):
// every series of the six team games, as `results.jsonl` in the data folder.
//
//   node scripts/research/ratings/pull.mjs [--prod]      # run in apps/web's parent: the repo root
//
// Reads through `results:exportPage` (internal), 4,000 rows a call: with all years in (about
// 216,000 series) that is about 55 calls and 65 MB of database reads, once. `--prod` reads
// production; without it, the development deployment. Line-ups are copied as before
// (`npx convex data lineups --format jsonl`, RATINGS.md §3.5).

import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const CLI = resolve(process.env.CONVEX_CLI ?? "apps/web/node_modules/convex/bin/main.js");
const CWD = resolve(process.env.CONVEX_CWD ?? "apps/web");
const prod = process.argv.includes("--prod");
const out = resolve(process.env.RATINGS_DATA ?? ".local/ux/ratings");
mkdirSync(out, { recursive: true });
const lines = [];
let cursor = null;
for (;;) {
  const args = JSON.stringify({ paginationOpts: { numItems: 4000, cursor } });
  // The CLI run by Node itself: no shell, so the JSON reaches it whole on every system.
  const text = execFileSync(
    process.execPath,
    [CLI, "run", "results:exportPage", args, ...(prod ? ["--prod"] : [])],
    { cwd: CWD, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  const page = JSON.parse(text.slice(text.indexOf("{")));
  for (const row of page.rows) lines.push(JSON.stringify(row));
  process.stdout.write(`\r${lines.length} results`);
  if (page.isDone) break;
  cursor = page.continueCursor;
}
writeFileSync(join(out, "results.jsonl"), `${lines.join("\n")}\n`);
console.log(`\nwritten to ${join(out, "results.jsonl")}`);
