// Lists SAN tokens chessops cannot play, to check the parser. Usage: node badsan.mjs <games.ndjson.gz>
import fs from "node:fs";
import zlib from "node:zlib";
import readline from "node:readline";
import { Chess } from "chessops/chess";
import { parseSan } from "chessops/san";
const rl = readline.createInterface({ input: fs.createReadStream(process.argv[2]).pipe(zlib.createGunzip()) });
const toks = new Map();
let bad = 0;
for await (const line of rl) {
  const g = JSON.parse(line);
  const pos = Chess.default();
  const mv = g.mv.split(" ");
  for (let i = 0; i < mv.length; i++) {
    const m = parseSan(pos, mv[i]);
    if (!m) {
      bad++;
      const k = `${mv[i]}@${i === mv.length - 1 ? "last" : "mid"}`;
      toks.set(k, (toks.get(k) || 0) + 1);
      if (bad < 4) console.log(g.id, g.ev, i, mv.slice(Math.max(0, i - 3), i + 3).join(" "));
      break;
    }
    pos.play(m);
  }
}
console.log(bad, [...toks].sort((a, b) => b[1] - a[1]).slice(0, 20));
