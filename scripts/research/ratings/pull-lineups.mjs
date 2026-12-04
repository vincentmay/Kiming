// A local copy of Kiming's event line-ups for the ratings' backtests (RATINGS-V2.md §2): every
// PandaScore event line-up of the six team games, as `lineups.jsonl` in the data folder, in the
// shape `data.ts` reads (`src: "events"`).
//
//   node scripts/research/ratings/pull-lineups.mjs [--prod]   # run in the repo root
//
// Reads through `ratings:changedLineups` (internal, read-only) from the beginning of time, a page
// of 2,000 rows a call. `convex data` cannot page past 8,191 rows, hence this. `CONVEX_CLI`
// points at another checkout's CLI when this one has no node_modules.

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
  const args = JSON.stringify({ since: 0, paginationOpts: { numItems: 2000, cursor } });
  const text = execFileSync(
    process.execPath,
    [CLI, "run", "ratings:changedLineups", args, ...(prod ? ["--prod"] : [])],
    { cwd: CWD, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
  );
  const page = JSON.parse(text.slice(text.indexOf("{")));
  for (const row of page.rows) lines.push(JSON.stringify({ ...row, src: "events" }));
  process.stdout.write(`\r${lines.length} line-ups`);
  if (page.isDone) break;
  cursor = page.continueCursor;
}
writeFileSync(join(out, "lineups.jsonl"), `${lines.join("\n")}\n`);
console.log(`\nwritten to ${join(out, "lineups.jsonl")}`);
