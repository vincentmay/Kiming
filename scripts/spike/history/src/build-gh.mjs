// Game-header blocks for the files-only designs: gh/<id >> 10>.json.gz holds 1,024 consecutive
// games' headers (who, when, result, eco, round file). Used by "open game by id" and to show the
// games a position lookup returns. Usage: node build-gh.mjs <workDir>
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import readline from "node:readline";
const work = process.argv[2];
const players = JSON.parse(fs.readFileSync(path.join(work, "players.json"), "utf8"));
const dir = path.join(work, "A", "gh");
fs.mkdirSync(dir, { recursive: true });
let block = [];
let cur = 0;
let files = 0;
let bytes = 0;
const flush = () => {
  if (!block.length) return;
  const gz = zlib.gzipSync(JSON.stringify({ v: 1, b: cur, g: block }), { level: 9 });
  fs.writeFileSync(path.join(dir, `${cur}.json.gz`), gz);
  files++;
  bytes += gz.length;
  block = [];
};
for await (const l of readline.createInterface({ input: fs.createReadStream(path.join(work, "games.ndjson")) })) {
  const g = JSON.parse(l);
  const b = g.id >> 10;
  if (b !== cur) {
    flush();
    cur = b;
  }
  block.push([g.id, g.d, players[g.w].name, players[g.b].name, g.we, g.be, g.res, g.eco, g.rd]);
}
flush();
console.log(JSON.stringify({ files, bytes, avg: Math.round(bytes / files) }));
