// A local copy of Kiming's Trackmania cups (`races`, convex/nadeoHistory.ts) for the drivers'
// rating study (RATINGS-V2.md §10.1): `races.jsonl` in the data folder, one cup a line, the
// field still packed (`unpackField` in @bearing/domain/nadeo).
//
//   RATINGS_DATA=C:/Users/vmay1/kiming-ratings-data node scripts/research/ratings/trackmania/pull.mjs --prod
//
// Reads through `nadeoHistory:page` (internal), 1,500 cups a call: all ~7,000 cups are about
// five calls and 17 MB of database reads.

import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const CLI = resolve(process.env.CONVEX_CLI ?? "apps/web/node_modules/convex/bin/main.js");
const CWD = resolve(process.env.CONVEX_CWD ?? "apps/web");
const prod = process.argv.includes("--prod");
const out = resolve(process.env.RATINGS_DATA ?? ".local/ux/ratings", "trackmania");
mkdirSync(out, { recursive: true });
const lines = [];
let cursor = null;
for (;;) {
  const args = JSON.stringify({ paginationOpts: { numItems: 1500, cursor } });
  const text = execFileSync(
    process.execPath,
    [CLI, "run", "nadeoHistory:page", args, ...(prod ? ["--prod"] : [])],
    { cwd: CWD, encoding: "utf8", maxBuffer: 128 * 1024 * 1024 },
  );
  const page = JSON.parse(text.slice(text.indexOf("{")));
  for (const { _id, _creationTime, ...row } of page.page) lines.push(JSON.stringify(row));
  process.stdout.write(`\r${lines.length} cups`);
  if (page.isDone) break;
  cursor = page.continueCursor;
}
writeFileSync(join(out, "races.jsonl"), `${lines.join("\n")}\n`);
console.log(`\nwritten to ${join(out, "races.jsonl")}`);
