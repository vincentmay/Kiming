// Node check of the position lookup against the local shard files, and its CPU time.
// Usage: node lookup-test.mjs <workDir>
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { lookup, positionAfter } from "./lookup.mjs";
const work = process.argv[2];
const fx = JSON.parse(fs.readFileSync(path.join(work, "fixtures.json"), "utf8"));
const get = async (p) => zlib.gunzipSync(fs.readFileSync(path.join(work, p)));
// the test game's moves from its round file
const gh = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(work, "A", "gh", `${fx.game >> 10}.json.gz`))));
const hdr = gh.g.find((r) => r[0] === fx.game);
const round = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(work, "A", "r", `${hdr[8]}.json.gz`))));
const mv = round.g.find((r) => r[0] === fx.game)[4].split(" ");
for (const p of fx.positions) {
  const sans = p.san ? p.san.split(" ") : mv.slice(0, p.ply);
  const t = performance.now();
  const r = await lookup(get, positionAfter(sans));
  console.log(p.name, (performance.now() - t).toFixed(1) + "ms", JSON.stringify({ ...r, ids: r.ids.slice(0, 5) }));
}
