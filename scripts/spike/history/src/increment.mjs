// Cost of one month of new games (the nightly increments summed over a month), per candidate.
// Takes the last month present in the sample (by date) as "new".
// Usage: node increment.mjs <workDir> <yyyy-mm>
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
const [work, month] = process.argv.slice(2);
const players = new Set();
const rounds = new Set();
const blocks = new Set();
let games = 0;
const all = [];
for await (const l of readline.createInterface({ input: fs.createReadStream(path.join(work, "games.ndjson")) })) {
  const g = JSON.parse(l);
  if (!(g.d || "").startsWith(month)) continue;
  games++;
  players.add(g.w);
  players.add(g.b);
  rounds.add(g.rd);
  blocks.add(g.id >> 10);
  all.push(g);
}
let pBytes = 0;
for (const p of players) pBytes += fs.statSync(path.join(work, "A", "p", `${p}.json.gz`)).size;
let rBytes = 0;
for (const r of rounds) rBytes += fs.statSync(path.join(work, "A", "r", `${r}.json.gz`)).size;
const out = { month, games, players: players.size, playerFileBytes: pBytes, rounds: rounds.size, roundFileBytes: rBytes, headerBlocks: blocks.size };
fs.writeFileSync(path.join(work, `month-${month}.ndjson`), all.map((g) => JSON.stringify(g)).join("\n"));
console.log(JSON.stringify(out));
