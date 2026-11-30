// Position index ("games that reached this position"), warm/cold design of HISTORY-ARCHITECTURE §3.
// Map phase (worker threads): replay every game with chessops, hash every position after ply 1
// with a 64-bit Zobrist key (two uint32 halves), dedupe per game, write 16-byte records into
// 256 partition files by the key's top byte.
// Reduce phase: per partition sort by key, split into warm (>=2 games: W/D/L + top 20 games by
// average Elo) and cold (1 game: key fragment + game id), write binary shards keyed by the
// top SHARD_BITS of the key.
// Usage: node posindex.mjs <games.ndjson.gz> <outDir> [shardBits=12] [workers=12]
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import readline from "node:readline";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { fileURLToPath } from "node:url";

import { hashPos } from "./zobrist.mjs";

const SELF = fileURLToPath(import.meta.url);

if (isMainThread && process.argv[1] === SELF) {
  const [inFile, outDir, sb = "12", wk = "12"] = process.argv.slice(2);
  const SHARD_BITS = Number(sb);
  const W = Number(wk);
  const tmp = path.join(outDir, "tmp");
  fs.mkdirSync(tmp, { recursive: true });
  const t0 = Date.now();
  const lap = (m) => console.log(`${m} ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  const results = await Promise.all(
    Array.from(
      { length: W },
      (_, k) =>
        new Promise((res, rej) => {
          const w = new Worker(SELF, { workerData: { inFile, k, W, tmp } });
          w.on("message", res);
          w.on("error", rej);
        }),
    ),
  );
  const tot = results.reduce((a, r) => ({ games: a.games + r.games, recs: a.recs + r.recs, bad: a.bad + r.bad, plies: a.plies + r.plies }), { games: 0, recs: 0, bad: 0, plies: 0 });
  lap(`map: ${JSON.stringify(tot)}`);

  // reduce
  const warmDir = path.join(outDir, "warm");
  const coldDir = path.join(outDir, "cold");
  fs.mkdirSync(warmDir, { recursive: true });
  fs.mkdirSync(coldDir, { recursive: true });
  const SH = 32 - SHARD_BITS; // bits of hi below the shard prefix
  let warmEntries = 0;
  let coldEntries = 0;
  let warmBytes = 0;
  let coldBytes = 0;
  let warmGz = 0;
  let coldGz = 0;
  let warmFiles = 0;
  let coldFiles = 0;
  const maxShard = { warm: 0, cold: 0 };
  const perShardBits = SHARD_BITS - 8; // shards per partition = 2^perShardBits
  for (let part = 0; part < 256; part++) {
    const bufs = [];
    for (let k = 0; k < W; k++) {
      const f = path.join(tmp, `${k}-${part}.bin`);
      if (fs.existsSync(f)) bufs.push(fs.readFileSync(f));
    }
    const all = Buffer.concat(bufs);
    const n = all.length / 16;
    const hiA = new Uint32Array(n);
    const loA = new Uint32Array(n);
    const gid = new Uint32Array(n);
    const elo = new Uint16Array(n);
    const res = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      hiA[i] = all.readUInt32LE(i * 16);
      loA[i] = all.readUInt32LE(i * 16 + 4);
      gid[i] = all.readUInt32LE(i * 16 + 8);
      elo[i] = all.readUInt16LE(i * 16 + 12);
      res[i] = all[i * 16 + 14];
    }
    const idx = new Uint32Array(n);
    for (let i = 0; i < n; i++) idx[i] = i;
    idx.sort((a, b) => hiA[a] - hiA[b] || loA[a] - loA[b] || elo[b] - elo[a]);
    // group per shard
    const shards = new Map();
    let i = 0;
    while (i < n) {
      let j = i + 1;
      while (j < n && hiA[idx[j]] === hiA[idx[i]] && loA[idx[j]] === loA[idx[i]]) j++;
      const a = idx[i];
      const shard = hiA[a] >>> SH;
      let s = shards.get(shard);
      if (!s) shards.set(shard, (s = { warm: [], cold: [] }));
      // fragment: low SH bits of hi + top (32-SH) bits of lo => 32 bits; check byte from lo
      const frag = (((hiA[a] << (32 - SH)) | (loA[a] >>> SH)) >>> 0) & 0xffffffff;
      const check = loA[a] & 0xff;
      if (j - i === 1) s.cold.push([frag >>> 0, gid[a]]);
      else {
        let w = 0,
          d = 0,
          l = 0;
        const top = [];
        for (let q = i; q < j; q++) {
          const r = res[idx[q]];
          if (r === 2) w++;
          else if (r === 1) d++;
          else if (r === 0) l++;
          if (top.length < 20) top.push(gid[idx[q]]);
        }
        s.warm.push([frag >>> 0, check, w, d, l, top]);
      }
      i = j;
    }
    for (const [shard, s] of shards) {
      // warm
      s.warm.sort((x, y) => x[0] - y[0]);
      const wb = [];
      let prev = 0;
      for (const [frag, check, w, d, l, top] of s.warm) {
        varint(wb, frag - prev);
        prev = frag;
        wb.push(check);
        varint(wb, w);
        varint(wb, d);
        varint(wb, l);
        wb.push(top.length);
        for (const g of top) varint(wb, g);
      }
      const wbuf = Buffer.from(wb);
      const wgz = zlib.gzipSync(wbuf, { level: 9 });
      fs.writeFileSync(path.join(warmDir, `${shard.toString(16)}.bin.gz`), wgz);
      warmEntries += s.warm.length;
      warmBytes += wbuf.length;
      warmGz += wgz.length;
      warmFiles++;
      maxShard.warm = Math.max(maxShard.warm, wgz.length);
      // cold
      s.cold.sort((x, y) => x[0] - y[0]);
      const cb = [];
      prev = 0;
      for (const [frag, g] of s.cold) {
        varint(cb, frag - prev);
        prev = frag;
        varint(cb, g);
      }
      const cbuf = Buffer.from(cb);
      const cgz = zlib.gzipSync(cbuf, { level: 9 });
      fs.writeFileSync(path.join(coldDir, `${shard.toString(16)}.bin.gz`), cgz);
      coldEntries += s.cold.length;
      coldBytes += cbuf.length;
      coldGz += cgz.length;
      coldFiles++;
      maxShard.cold = Math.max(maxShard.cold, cgz.length);
    }
    if (part % 32 === 31) lap(`reduce part ${part}`);
  }
  const stats = { ...tot, SHARD_BITS, warmEntries, coldEntries, warmBytes, coldBytes, warmGz, coldGz, warmFiles, coldFiles, maxShard, seconds: (Date.now() - t0) / 1000 };
  fs.writeFileSync(path.join(outDir, "posindex-stats.json"), JSON.stringify(stats, null, 1));
  lap(JSON.stringify(stats));
  fs.rmSync(tmp, { recursive: true, force: true });
} else if (!isMainThread) {
  const { inFile, k, W, tmp } = workerData;
  const { Chess } = await import("chessops/chess");
  const { parseSan } = await import("chessops/san");
  const bufs = Array.from({ length: 256 }, () => ({ b: Buffer.alloc(1 << 20), o: 0 }));
  const flush = (p) => {
    const x = bufs[p];
    if (x.o) fs.appendFileSync(path.join(tmp, `${k}-${p}.bin`), x.b.subarray(0, x.o));
    x.o = 0;
  };
  let games = 0,
    recs = 0,
    bad = 0,
    plies = 0;
  const rl = readline.createInterface({ input: fs.createReadStream(inFile).pipe(zlib.createGunzip()), crlfDelay: Infinity });
  let line_no = 0;
  for await (const line of rl) {
    if (line_no++ % W !== k) continue;
    const g = JSON.parse(line);
    games++;
    const pos = Chess.default();
    const seen = new Set();
    const avg = g.we && g.be ? (g.we + g.be) >> 1 : g.we || g.be || 0;
    const r = g.res === "1-0" ? 2 : g.res === "1/2-1/2" ? 1 : g.res === "0-1" ? 0 : 3;
    for (const san of g.mv.split(" ")) {
      const m = parseSan(pos, san);
      if (!m) {
        bad++;
        break;
      }
      pos.play(m);
      plies++;
      const [h, l] = hashPos(pos);
      const key = h.toString(36) + ":" + l.toString(36);
      if (seen.has(key)) continue;
      seen.add(key);
      const p = h >>> 24;
      const x = bufs[p];
      if (x.o + 16 > x.b.length) flush(p);
      x.b.writeUInt32LE(h, x.o);
      x.b.writeUInt32LE(l, x.o + 4);
      x.b.writeUInt32LE(g.id, x.o + 8);
      x.b.writeUInt16LE(Math.min(avg, 65535), x.o + 12);
      x.b[x.o + 14] = r;
      x.b[x.o + 15] = 0;
      x.o += 16;
      recs++;
    }
  }
  for (let p = 0; p < 256; p++) flush(p);
  parentPort.postMessage({ games, recs, bad, plies });
}

function varint(arr, v) {
  v = v >>> 0;
  while (v >= 0x80) {
    arr.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  arr.push(v);
}
