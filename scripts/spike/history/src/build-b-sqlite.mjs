// Candidate B: static SQLite read over HTTP range requests (sql.js-httpvfs, chunked mode).
// hdr.sqlite: players, events, games headers, sides (clustered by player, date).
// mv.sqlite:  moves by game id (to compare "game open" against the per-round files).
// Usage: node build-b-sqlite.mjs <workDir> <outDir> [pageSize=4096] [chunkMB=10]
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import zlib from "node:zlib";
import { DatabaseSync } from "node:sqlite";

const [work, outDir, ps = "4096", chunkMB = "10"] = process.argv.slice(2);
const PAGE = Number(ps);
// EXCLUDE_MONTH=yyyy-mm builds the file as it was before that month, to measure an update
const skip = (d) => !!process.env.EXCLUDE_MONTH && (d || "").startsWith(process.env.EXCLUDE_MONTH);
fs.mkdirSync(outDir, { recursive: true });
const t0 = Date.now();
const lap = (m) => console.log(`${m} ${((Date.now() - t0) / 1000).toFixed(1)}s`);

async function* lines(f) {
  const input = f.endsWith(".gz") ? fs.createReadStream(f).pipe(zlib.createGunzip()) : fs.createReadStream(f);
  for await (const l of readline.createInterface({ input, crlfDelay: Infinity })) if (l) yield JSON.parse(l);
}

function open(name) {
  const f = path.join(outDir, name);
  for (const x of [f, f + "-journal"]) if (fs.existsSync(x)) fs.rmSync(x);
  const db = new DatabaseSync(f);
  db.exec(`pragma page_size=${PAGE}; pragma journal_mode=off; pragma synchronous=off;`);
  return db;
}

// ---- headers db
const db = open("hdr.sqlite");
db.exec(`
create table players(pid integer primary key, name text, fide integer, n integer);
create table events(eid integer primary key, name text);
create table games(id integer primary key, d text, w integer, b integer, we integer, be integer, res text, eco text, n integer, ev integer, rd text);
create table sides(p integer, d text, g integer, c text, o integer, oname text, r text, eco text, ev integer, primary key(p, d, g, c)) without rowid;
`);
const players = JSON.parse(fs.readFileSync(path.join(work, "players.json"), "utf8"));
const events = JSON.parse(fs.readFileSync(path.join(work, "events.json"), "utf8"));
db.exec("begin");
{
  const ins = db.prepare("insert into players values (?,?,?,?)");
  for (const p of players) ins.run(p.pid, p.name, p.fide ?? null, p.n);
  const ie = db.prepare("insert into events values (?,?)");
  events.forEach((e, i) => ie.run(i, e));
}
{
  const ins = db.prepare("insert into games values (?,?,?,?,?,?,?,?,?,?,?)");
  for await (const g of lines(path.join(work, "games.ndjson"))) if (!skip(g.d)) ins.run(g.id, g.d, g.w, g.b, g.we, g.be, g.res, g.eco, g.n, g.ev, g.rd);
}
{
  const ins = db.prepare("insert into sides values (?,?,?,?,?,?,?,?,?)");
  for await (const s of lines(path.join(work, "sides.ndjson"))) if (!skip(s.d)) ins.run(s.p, s.d ?? "", s.g, s.c, s.o, players[s.o].name, s.r, s.eco, s.ev);
}
db.exec("commit");
lap("hdr rows");
db.exec("create index sides_po on sides(p, o, d)");
db.exec("analyze; vacuum;");
db.close();
lap("hdr indexed+vacuumed");

// ---- moves db
const mv = open("mv.sqlite");
mv.exec("create table moves(id integer primary key, mv text)");
mv.exec("begin");
{
  const ins = mv.prepare("insert into moves values (?,?)");
  for await (const g of lines(path.join(work, "games.ndjson.gz"))) if (!skip(g.d)) ins.run(g.id, g.mv);
}
mv.exec("commit; vacuum;");
mv.close();
lap("mv");

// ---- split into chunks + configs
const CH = Number(chunkMB) * 1024 * 1024;
const stats = {};
for (const name of ["hdr", "mv"]) {
  const f = path.join(outDir, `${name}.sqlite`);
  const buf = fs.readFileSync(f);
  const dir = path.join(outDir, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir);
  let n = 0;
  for (let o = 0; o < buf.length; o += CH, n++) fs.writeFileSync(path.join(dir, `db.${String(n).padStart(3, "0")}`), buf.subarray(o, o + CH));
  const config = { serverMode: "chunked", requestChunkSize: PAGE, databaseLengthBytes: buf.length, serverChunkSize: CH, urlPrefix: "db.", suffixLength: 3 };
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify(config));
  stats[name] = { bytes: buf.length, chunks: n };
}
fs.writeFileSync(path.join(outDir, "stats.json"), JSON.stringify(stats, null, 1));
lap(JSON.stringify(stats));
