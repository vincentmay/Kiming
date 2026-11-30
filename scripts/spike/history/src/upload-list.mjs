// Lists the sample objects the measurements need on R2 (tab-separated: key, local file, encoding).
// Usage: node upload-list.mjs <workDir> > list.tsv
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { lookup, positionAfter } from "./lookup.mjs";
const work = process.argv[2];
const fx = JSON.parse(fs.readFileSync(path.join(work, "fixtures.json"), "utf8"));
const keys = new Set();
const add = (k) => keys.add(k.replace(/\\/g, "/"));
add(`A/p/${fx.player.pid}.json.gz`);
add(`A/p/${fx.opponent.pid}.json.gz`);
const gz = (k) => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(work, k))));
const get = async (p) => {
  add(p);
  return zlib.gunzipSync(fs.readFileSync(path.join(work, p)));
};
const hdrOf = (id) => {
  const k = `A/gh/${id >> 10}.json.gz`;
  add(k);
  return gz(k).g.find((r) => r[0] === id);
};
add(`A/r/${hdrOf(fx.game)[8]}.json.gz`);
for (const san of fx.positionsSan) {
  const r = await lookup(get, positionAfter(san.split(" ")));
  for (const id of r.ids) {
    const h = hdrOf(id);
    if (r.tier === "cold") add(`A/r/${h[8]}.json.gz`);
  }
}
for (const d of ["B/hdr", "B/mv"]) for (const f of fs.readdirSync(path.join(work, d))) add(`${d}/${f}`);
for (const f of ["sides", "games", "players", "events"]) add(`C/${f}.parquet`);
for (const k of keys) console.log([k, path.join(work, k), k.endsWith(".gz") ? "gzip" : ""].join("\t"));
