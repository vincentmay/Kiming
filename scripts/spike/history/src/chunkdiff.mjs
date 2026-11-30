// How many 10 MB SQLite chunks change when a month of games is added (candidate B update cost).
// Usage: node chunkdiff.mjs <B-before> <B-after>
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
const [a, b] = process.argv.slice(2);
for (const db of ["hdr", "mv"]) {
  const h = (d) => Object.fromEntries(fs.readdirSync(path.join(d, db)).filter((f) => f.startsWith("db.")).map((f) => [f, crypto.createHash("sha1").update(fs.readFileSync(path.join(d, db, f))).digest("hex")]));
  const x = h(a);
  const y = h(b);
  const changed = Object.keys(y).filter((k) => x[k] !== y[k]);
  console.log(db, `chunks after: ${Object.keys(y).length}, changed or new: ${changed.length}`);
}
