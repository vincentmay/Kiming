// Candidate D: JSONL files for `npx convex import` (local backend only) and the billed-size sums
// computed with Convex's own getDocumentSize (convex/values).
// Usage: node build-d-convex.mjs <workDir> <outDir>
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { getDocumentSize } from "convex/values";

const [work, outDir] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const players = JSON.parse(fs.readFileSync(path.join(work, "players.json"), "utf8"));
const events = JSON.parse(fs.readFileSync(path.join(work, "events.json"), "utf8"));
const strip = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));
const stats = {};
async function table(name, rows) {
  const ws = fs.createWriteStream(path.join(outDir, `${name}.jsonl`));
  let n = 0;
  let size = 0;
  for await (const r of rows) {
    const doc = strip(r);
    size += getDocumentSize(doc);
    n++;
    if (!ws.write(JSON.stringify(doc) + "\n")) await new Promise((res) => ws.once("drain", res));
  }
  await new Promise((r) => ws.end(r));
  stats[name] = { rows: n, docBytes: size, avg: +(size / n).toFixed(1) };
  console.log(name, stats[name]);
}
async function* lines(f) {
  for await (const l of readline.createInterface({ input: fs.createReadStream(f), crlfDelay: Infinity })) if (l) yield JSON.parse(l);
}
await table(
  "chessPlayers",
  players.map((p) => ({ pid: p.pid, name: p.name, fide: p.fide, n: p.n })),
);
await table(
  "chessEvents",
  events.map((name, eid) => ({ eid, name })),
);
await table(
  "chessGames",
  (async function* () {
    for await (const g of lines(path.join(work, "games.ndjson"))) yield { key: g.id, d: g.d ?? "", w: g.w, b: g.b, we: g.we, be: g.be, res: g.res, eco: g.eco, n: g.n, ev: g.ev, rd: g.rd };
  })(),
);
await table(
  "chessSides",
  (async function* () {
    for await (const s of lines(path.join(work, "sides.ndjson"))) yield { p: s.p, d: s.d ?? "", g: s.g, c: s.c, o: s.o, on: players[s.o].name, r: s.r, eco: s.eco, ev: s.ev };
  })(),
);
fs.writeFileSync(path.join(outDir, "stats.json"), JSON.stringify(stats, null, 1));
