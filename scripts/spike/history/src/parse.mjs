// Parse Lichess broadcast PGN (.pgn.zst) into the canonical NDJSON.gz form.
// One line per game: headers plus SAN moves, comments/variations/NAGs/clocks stripped.
// Usage: node parse.mjs <inDir> <out.ndjson.gz>
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import readline from "node:readline";
import crypto from "node:crypto";

const [inDir, outFile] = process.argv.slice(2);
const files = fs
  .readdirSync(inDir)
  .filter((f) => f.endsWith(".pgn.zst"))
  .sort();
const out = zlib.createGzip({ level: 6 });
const ws = fs.createWriteStream(outFile);
out.pipe(ws);

const seen = new Set();
let id = 0;
let dup = 0;
let skipped = 0;
const t0 = Date.now();

function cleanMoves(text) {
  // drop comments { ... } and ; to end of line
  let s = text.replace(/\{[^}]*\}/g, " ").replace(/;[^\n]*/g, " ");
  // drop variations (nested)
  let prev;
  do {
    prev = s;
    s = s.replace(/\([^()]*\)/g, " ");
  } while (s !== prev);
  s = s.replace(/\$\d+/g, " ");
  const toks = s.split(/\s+/);
  const san = [];
  for (let t of toks) {
    if (!t) continue;
    t = t.replace(/^\d+\.(\.\.)?/, "");
    if (!t) continue;
    if (t === "1-0" || t === "0-1" || t === "1/2-1/2" || t === "*") continue;
    t = t.replace(/[!?]+$/, "");
    if (t) san.push(t);
  }
  return san;
}

function emit(h, moveText) {
  if (h.Variant && h.Variant !== "Standard") {
    skipped++;
    return;
  }
  if (h.FEN) {
    skipped++;
    return;
  }
  const san = cleanMoves(moveText);
  if (san.length === 0) {
    skipped++;
    return;
  }
  const date = (h.Date && !h.Date.includes("?") ? h.Date : h.UTCDate || "").replace(/\./g, "-");
  const key = crypto
    .createHash("sha1")
    .update(`${h.WhiteFideId || h.White}|${h.BlackFideId || h.Black}|${date}|${san.join(" ")}`)
    .digest("base64");
  if (seen.has(key)) {
    dup++;
    return;
  }
  seen.add(key);
  const url = h.GameURL || "";
  const parts = url.split("/");
  const rec = {
    id: id++,
    g: parts[parts.length - 1] || null,
    r: parts[parts.length - 2] || null,
    ev: h.BroadcastName || h.Event || null,
    rn: h.Round || h.StudyName || null,
    d: date || null,
    w: h.White || "?",
    b: h.Black || "?",
    wf: h.WhiteFideId && h.WhiteFideId !== "0" ? Number(h.WhiteFideId) : null,
    bf: h.BlackFideId && h.BlackFideId !== "0" ? Number(h.BlackFideId) : null,
    we: h.WhiteElo ? Number(h.WhiteElo) || null : null,
    be: h.BlackElo ? Number(h.BlackElo) || null : null,
    wt: h.WhiteTitle || null,
    bt: h.BlackTitle || null,
    res: h.Result || "*",
    eco: h.ECO || null,
    op: h.Opening || null,
    tc: h.TimeControl || null,
    n: san.length,
    mv: san.join(" "),
  };
  out.write(JSON.stringify(rec) + "\n");
}

for (const f of files) {
  const rl = readline.createInterface({
    input: fs.createReadStream(path.join(inDir, f)).pipe(zlib.createZstdDecompress()),
    crlfDelay: Infinity,
  });
  let h = null;
  let moves = [];
  let inMoves = false;
  for await (const line of rl) {
    if (line.startsWith("[")) {
      if (inMoves && h) {
        emit(h, moves.join(" "));
        h = null;
        moves = [];
        inMoves = false;
      }
      if (!h) h = {};
      const m = /^\[(\w+)\s+"(.*)"\]\s*$/.exec(line);
      if (m) h[m[1]] = m[2].replace(/\\"/g, '"');
    } else if (line.trim() === "") {
      continue;
    } else {
      inMoves = true;
      moves.push(line);
    }
  }
  if (h && moves.length) emit(h, moves.join(" "));
  console.log(`${f}: total ${id} games, dup ${dup}, skipped ${skipped}, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
out.end();
await new Promise((r) => ws.on("finish", r));
console.log(`DONE ${id} games, dup ${dup}, skipped ${skipped}, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
