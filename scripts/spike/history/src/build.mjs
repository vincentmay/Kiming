// From the canonical games.ndjson.gz build:
//  - players.json, events.json (dictionaries)
//  - A/p/<pid>.json.gz  per-player game lists (candidate A)
//  - A/r/<round>.json.gz per-round moves files (shared by all candidates)
//  - sides.ndjson / games.ndjson (flat rows for SQLite, Parquet, Convex)
// Usage: node build.mjs <games.ndjson.gz> <outDir>
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import readline from "node:readline";

const [inFile, outDir] = process.argv.slice(2);
const t0 = Date.now();
const lap = (m) => console.log(`${m} ${((Date.now() - t0) / 1000).toFixed(1)}s`);

const norm = (s) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9, ]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const players = new Map(); // key -> {pid,name,fide,n}
const events = new Map(); // name -> eid
const rounds = new Map(); // roundId -> {rid, ev, rn, games: []}
const games = [];
// Broadcasts hold no player with ~3,000 games, so four top players are merged into one
// synthetic "Kasparov-size" test player (~3,150 games). Unknown names never form a player.
const MERGE = new Set(["f25059530", "f14204118", "f35009192", "f2020009"]);
let unknown = 0;
function player(name, fide) {
  let key = fide ? `f${fide}` : `n:${norm(name)}`;
  if (MERGE.has(key)) {
    key = "merged";
    name = "Kasparov-size test player";
    fide = null;
  }
  if (!name || name === "?" || key === "n:") key = `u:${unknown++}`;
  let p = players.get(key);
  if (!p) {
    p = { pid: players.size, name, fide, n: 0 };
    players.set(key, p);
  }
  p.n++;
  return p.pid;
}

const rl = readline.createInterface({ input: fs.createReadStream(inFile).pipe(zlib.createGunzip()), crlfDelay: Infinity });
for await (const line of rl) {
  const g = JSON.parse(line);
  const w = player(g.w, g.wf);
  const b = player(g.b, g.bf);
  let eid = events.get(g.ev);
  if (eid === undefined) events.set(g.ev, (eid = events.size));
  const rkey = g.r || `ev${eid}`;
  let r = rounds.get(rkey);
  if (!r) rounds.set(rkey, (r = { rid: rounds.size, key: rkey, ev: eid, rn: g.rn, games: [] }));
  r.games.push(g.id);
  games.push({ id: g.id, d: g.d, w, b, we: g.we, be: g.be, res: g.res, eco: g.eco, n: g.n, ev: eid, rid: r.rid, mv: g.mv, op: g.op });
}
lap(`read ${games.length} games, ${players.size} players, ${events.size} events, ${rounds.size} rounds`);

const pl = [...players.values()];
const evNames = [...events.keys()];
const rk = [...rounds.values()];
fs.mkdirSync(path.join(outDir, "A", "p"), { recursive: true });
fs.mkdirSync(path.join(outDir, "A", "r"), { recursive: true });
fs.writeFileSync(path.join(outDir, "players.json"), JSON.stringify(pl));
fs.writeFileSync(path.join(outDir, "events.json"), JSON.stringify(evNames));
fs.writeFileSync(path.join(outDir, "rounds.json"), JSON.stringify(rk.map((r) => [r.key, r.ev, r.rn])));

// flat rows
const gs = fs.createWriteStream(path.join(outDir, "games.ndjson"));
const ss = fs.createWriteStream(path.join(outDir, "sides.ndjson"));
const res2 = (res, c) => (res === "1/2-1/2" ? "d" : res === "1-0" ? (c === "w" ? "w" : "l") : res === "0-1" ? (c === "b" ? "w" : "l") : "u");
const byPlayer = new Map();
for (const g of games) {
  gs.write(JSON.stringify({ id: g.id, d: g.d, w: g.w, b: g.b, we: g.we, be: g.be, res: g.res, eco: g.eco, n: g.n, ev: g.ev, rd: rk[g.rid].key }) + "\n");
  for (const c of ["w", "b"]) {
    const p = c === "w" ? g.w : g.b;
    const o = c === "w" ? g.b : g.w;
    const row = { p, d: g.d, g: g.id, c, o, r: res2(g.res, c), eco: g.eco, ev: g.ev };
    ss.write(JSON.stringify(row) + "\n");
    let arr = byPlayer.get(p);
    if (!arr) byPlayer.set(p, (arr = []));
    arr.push(g);
  }
}
await new Promise((r) => gs.end(r));
await new Promise((r) => ss.end(r));
lap("flat rows written");

// A: per-player files
let aBytes = 0;
let aFiles = 0;
let aMax = { bytes: 0 };
for (const [pid, arr] of byPlayer) {
  arr.sort((x, y) => (x.d < y.d ? 1 : x.d > y.d ? -1 : y.id - x.id));
  const oIdx = new Map();
  const eIdx = new Map();
  const rIdx = new Map();
  const o = [];
  const e = [];
  const r = [];
  const rows = arr.map((g) => {
    const c = g.w === pid ? 0 : 1;
    const opp = c === 0 ? g.b : g.w;
    let oi = oIdx.get(opp);
    if (oi === undefined) {
      oIdx.set(opp, (oi = o.length));
      o.push([opp, pl[opp].name, pl[opp].fide]);
    }
    let ei = eIdx.get(g.ev);
    if (ei === undefined) {
      eIdx.set(g.ev, (ei = e.length));
      e.push([g.ev, evNames[g.ev]]);
    }
    let ri = rIdx.get(g.rid);
    if (ri === undefined) {
      rIdx.set(g.rid, (ri = r.length));
      r.push([rk[g.rid].key, rk[g.rid].rn]);
    }
    const rr = res2(g.res, c === 0 ? "w" : "b");
    return [g.id, g.d, c, oi, rr, g.eco, g.n, ei, ri, c === 0 ? g.we : g.be, c === 0 ? g.be : g.we];
  });
  const body = JSON.stringify({ v: 1, p: { id: pid, name: pl[pid].name, fide: pl[pid].fide }, o, e, r, g: rows });
  const gz = zlib.gzipSync(body, { level: 9 });
  fs.writeFileSync(path.join(outDir, "A", "p", `${pid}.json.gz`), gz);
  aBytes += gz.length;
  aFiles++;
  if (gz.length > aMax.bytes) aMax = { bytes: gz.length, pid, games: arr.length, raw: body.length };
}
lap(`A player files: ${aFiles} files, ${aBytes} bytes gz, max ${JSON.stringify(aMax)}`);

// round moves files
let rBytes = 0;
let rFiles = 0;
const gById = games; // id == index
for (const r of rk) {
  const body = JSON.stringify({
    v: 1,
    r: r.key,
    ev: evNames[r.ev],
    rn: r.rn,
    g: r.games.map((id) => {
      const g = gById[id];
      return [g.id, pl[g.w].name, pl[g.b].name, g.res, g.mv];
    }),
  });
  const gz = zlib.gzipSync(body, { level: 9 });
  fs.writeFileSync(path.join(outDir, "A", "r", `${r.key}.json.gz`), gz);
  rBytes += gz.length;
  rFiles++;
}
lap(`round files: ${rFiles} files, ${rBytes} bytes gz`);

const top = pl
  .slice()
  .sort((a, b) => b.n - a.n)
  .slice(0, 15)
  .map((p) => `${p.pid} ${p.name} ${p.fide} ${p.n}`);
console.log("top players:\n" + top.join("\n"));
fs.writeFileSync(
  path.join(outDir, "stats.json"),
  JSON.stringify({ games: games.length, players: pl.length, events: evNames.length, rounds: rk.length, aFiles, aBytes, aMax, rFiles, rBytes }, null, 1),
);
lap("done");
