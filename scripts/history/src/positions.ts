/**
 * The position index of one source ("games that reached this position"), built from that
 * source's served build: its header blocks say who played when and how it ended, its moves
 * files the moves. The layout is the contract in `packages/domain/src/positions.ts`.
 *
 * Map: threads (`positions-worker.ts`) replay the games and write a 24-byte record for every
 * position of every game, once per game, into 256 scratch files by the key's top byte.
 * Reduce: each scratch partition is sorted by key, and each key becomes a warm row (two games
 * or more: counts, first and latest game, best games, moves played next) or a cold entry (one
 * game). Shards are written in order into a pack like any build's (`store.ts`).
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";
import zlib from "node:zlib";
import {
  type BlockHeader,
  type HeaderBlock,
  type HistoryManifest,
  type HistorySource,
  historyKeys,
  historyRoot,
} from "@bearing/domain/chess-history";
import {
  type ColdShard,
  NEXT,
  type NextMove,
  type PositionsManifest,
  SLOTS,
  TOP,
  type WarmRow,
  type WarmShard,
  blocksDigest,
  dayOrdinal,
  positionsKeys,
} from "@bearing/domain/positions";
import { IMMUTABLE, PackWriter, SHORT, contentHash, json, openPack } from "./store.ts";

/** Bytes of one record in the scratch files. */
export const RECORD = 24;
/** No move followed: the game ended there, or the index stops there. */
export const NO_MOVE = 0xffff;

/** A game as the threads get it: [game id, ref, day (its end), mean Elo, result 0–3]. */
export type GameMeta = [string, number, number, number, number];

/** A batch of moves files for a thread: where each is in the pack, and its games. */
export interface Batch {
  files: { offset: number; length: number; games: GameMeta[] }[];
}

export interface PositionsSummary {
  source: HistorySource;
  build: string;
  built: string;
  games: number;
  skipped: number;
  unreadable: number;
  records: number;
  warm: number;
  cold: number;
  warmBytes: number;
  coldBytes: number;
  largest: { warm: number; cold: number };
  shards: number;
  maxPly: number;
  seconds: number;
}

/** "1-0" is 2, a draw 1, "0-1" 0, anything else 3 (no result). */
export function resultCode(result: string): number {
  return result === "1-0" ? 2 : result === "1/2-1/2" ? 1 : result === "0-1" ? 0 : 3;
}

/** A move's code in a record: from, to (chessops squares) and promotion; and back to UCI. */
const FILES = "abcdefgh";
const PROMO = ["", "n", "b", "r", "q", "k"];
export function uciCode(uci: string | undefined): number {
  if (!uci || uci.length < 4) return NO_MOVE;
  const sq = (s: string) => FILES.indexOf(s[0]!) + 8 * (Number(s[1]) - 1);
  const promo = uci.length > 4 ? PROMO.indexOf(uci[4]!) : 0;
  return sq(uci.slice(0, 2)) | (sq(uci.slice(2, 4)) << 6) | (Math.max(0, promo) << 12);
}
export function codeUci(code: number): string {
  const sq = (s: number) => `${FILES[s & 7]}${(s >> 3) + 1}`;
  return `${sq(code & 63)}${sq((code >> 6) & 63)}${PROMO[(code >> 12) & 7] ?? ""}`;
}

/**
 * The rating a game's place among the best is judged by: the players' mean, a rapid or blitz
 * game's less 300 (a classical game of the same players is the one to show), and nothing for a
 * mean no FIDE rating reaches (an online event writes the site's own, "3009").
 */
export function rankElo(mean: number, speed: string): number {
  if (mean > 2900) return 0;
  return speed === "r" || speed === "b" ? Math.max(0, mean - 300) : mean;
}

/**
 * A day the index may compare: a broadcast's games were played in 2020 or later, so an earlier
 * day is a slip of the board's software (1899-12-30, the spreadsheets' day nought), not a day.
 */
export function trustedDay(source: HistorySource, day: string): string {
  if (day.startsWith("1899-12-30")) return "";
  return source === "lichess-broadcast" && day < "2019" ? "" : day;
}

const gunzipJson = <T>(buf: Buffer): T => JSON.parse(zlib.gunzipSync(buf).toString("utf8")) as T;

/** The games of a build, from its header blocks, by moves file. */
function readGames(
  buildDir: string,
  source: HistorySource,
  log: (line: string) => void,
): {
  byFile: Map<string, GameMeta[]>;
  games: number;
  skipped: number;
  digest: string;
} {
  const root = historyRoot(source);
  const pack = openPack(buildDir);
  const byKey = new Map(pack.objects.map((o) => [o.key, o]));
  const manifestObject = byKey.get(historyKeys.games(root));
  if (!manifestObject) throw new Error(`${buildDir} has no ${historyKeys.games(root)}`);
  const manifest = gunzipJson<HistoryManifest>(pack.read(manifestObject));
  const byFile = new Map<string, GameMeta[]>();
  let games = 0;
  let skipped = 0;
  manifest.hashes.forEach((hash, block) => {
    const object = byKey.get(historyKeys.block(root, block, hash));
    if (!object) throw new Error(`${buildDir}: block ${block} is missing`);
    const headers = gunzipJson<HeaderBlock>(pack.read(object)).g;
    const ids = Object.keys(headers).sort();
    if (ids.length > SLOTS)
      throw new Error(`block ${block}: ${ids.length} games, ${SLOTS} at most`);
    ids.forEach((gid, slot) => {
      const h = headers[gid] as BlockHeader;
      // A set position is not a game: its moves only lead to where an exhibition began.
      if (h[18] === "s") return void skipped++;
      const elos = [h[4], h[8]].filter((e) => e > 0);
      const mean = elos.length ? Math.round(elos.reduce((a, b) => a + b, 0) / elos.length) : 0;
      const elo = rankElo(mean, h[17]);
      const file = historyKeys.round(root, h[14], h[15]);
      let list = byFile.get(file);
      if (!list) byFile.set(file, (list = []));
      const day = trustedDay(source, h[0]);
      list.push([gid, block * SLOTS + slot, dayOrdinal(day, true), elo, resultCode(h[9])]);
      games++;
    });
    if (block % 2048 === 2047) log(`  headers: ${block + 1} of ${manifest.hashes.length} blocks`);
  });
  pack.close();
  return { byFile, games, skipped, digest: blocksDigest(manifest.hashes) };
}

/**
 * Build the index of one source from its served build, into `out` (a pack). `shards` per tier
 * (a power of two, at least 256), positions to `maxPly`.
 */
export async function buildPositions(opts: {
  source: HistorySource;
  buildDir: string;
  out: string;
  scratch: string;
  threads: number;
  shards: number;
  maxPly: number;
  log: (line: string) => void;
}): Promise<PositionsSummary> {
  const { source, buildDir, out, threads, shards, maxPly, log } = opts;
  const bits = Math.log2(shards);
  if (!Number.isInteger(bits) || bits < 8 || bits > 20) throw new Error(`shards: ${shards}`);
  const t0 = Date.now();
  const lap = (what: string) => log(`${what} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  const root = historyRoot(source);
  const { byFile, games, skipped, digest } = readGames(buildDir, source, log);
  lap(`${games} games in ${byFile.size} moves files; ${skipped} set positions left out`);

  // ---- Map ----
  const scratch = path.join(opts.scratch, `positions-${Date.now()}`);
  fs.mkdirSync(scratch, { recursive: true });
  const pack = openPack(buildDir);
  const where = new Map(pack.objects.map((o) => [o.key, o]));
  pack.close();
  const files = [...byFile].map(([key, list]) => {
    const o = where.get(key);
    if (!o) throw new Error(`${buildDir}: ${key} is missing`);
    return { offset: o.offset, length: o.length, games: list };
  });
  byFile.clear();
  let records = 0;
  let unreadable = 0;
  let sent = 0;
  const BATCH = 100;
  const workerUrl = new URL("./positions-worker.ts", import.meta.url);
  await Promise.all(
    Array.from({ length: threads }, (_, k) => {
      const worker = new Worker(workerUrl, {
        workerData: { objects: path.join(buildDir, "objects.bin"), scratch, k, maxPly },
      });
      return new Promise<void>((resolve, reject) => {
        const give = () => {
          if (sent >= files.length) return worker.postMessage({ end: true });
          const batch: Batch = { files: files.slice(sent, sent + BATCH) };
          sent += batch.files.length;
          if (Math.floor(sent / 20_000) !== Math.floor((sent - batch.files.length) / 20_000))
            lap(`  map: ${sent} of ${files.length} moves files`);
          worker.postMessage(batch);
        };
        worker.on("message", (m: { ready?: true; records?: number; unreadable?: number }) => {
          if (m.records !== undefined) {
            records += m.records;
            unreadable += m.unreadable ?? 0;
            return;
          }
          give();
        });
        worker.on("error", reject);
        worker.on("exit", (code) => (code ? reject(new Error(`worker ${k}: ${code}`)) : resolve()));
      });
    }),
  );
  lap(`map: ${records} positions of games; ${unreadable} games stopped at a move not legal`);

  // ---- Reduce ----
  const build = contentHash(
    `${source}:${digest}:${new Date().toISOString()}:${randomBytes(8).toString("hex")}`,
  );
  const writer = new PackWriter(out);
  const perPart = shards / 256;
  const fragShift = 32 - bits;
  let warm = 0;
  let cold = 0;
  let warmBytes = 0;
  let coldBytes = 0;
  const largest = { warm: 0, cold: 0 };
  for (let part = 0; part < 256; part++) {
    const bufs: Buffer[] = [];
    for (let k = 0; k < threads; k++) {
      const f = path.join(scratch, `${k}-${part}.bin`);
      if (fs.existsSync(f)) bufs.push(fs.readFileSync(f));
    }
    const all = Buffer.concat(bufs);
    bufs.length = 0;
    const n = all.length / RECORD;
    const hi = new Uint32Array(n);
    const lo = new Uint32Array(n);
    const ref = new Uint32Array(n);
    const day = new Uint32Array(n);
    const elo = new Uint16Array(n);
    const next = new Uint16Array(n);
    const res = new Uint8Array(n);
    for (let i = 0, o = 0; i < n; i++, o += RECORD) {
      hi[i] = all.readUInt32LE(o);
      lo[i] = all.readUInt32LE(o + 4);
      ref[i] = all.readUInt32LE(o + 8);
      day[i] = all.readUInt32LE(o + 12);
      elo[i] = all.readUInt16LE(o + 16);
      next[i] = all.readUInt16LE(o + 18);
      res[i] = all[o + 20]!;
    }
    const order = new Uint32Array(n);
    for (let i = 0; i < n; i++) order[i] = i;
    // By key, then the best games first (higher Elo, then the older).
    order.sort(
      (a, b) =>
        hi[a]! - hi[b]! ||
        lo[a]! - lo[b]! ||
        elo[b]! - elo[a]! ||
        (day[a] || 0xffffffff) - (day[b] || 0xffffffff) ||
        ref[a]! - ref[b]!,
    );
    const rows: WarmRow[][] = Array.from({ length: perPart }, () => []);
    const colds: number[][] = Array.from({ length: perPart }, () => []);
    const prevWarm = new Float64Array(perPart);
    const prevCold = new Float64Array(perPart);
    const base = part * perPart;
    let i = 0;
    while (i < n) {
      const a = order[i]!;
      let j = i + 1;
      while (j < n && hi[order[j]!] === hi[a] && lo[order[j]!] === lo[a]) j++;
      const shard = (hi[a]! >>> fragShift) - base;
      const frag = ((hi[a]! << bits) | (lo[a]! >>> fragShift)) >>> 0;
      if (j - i === 1) {
        colds[shard]!.push(frag - prevCold[shard]!, ref[a]!);
        prevCold[shard] = frag;
        cold++;
      } else {
        let w = 0;
        let d = 0;
        let l = 0;
        let first = 0;
        let firstRef = 0;
        let second = 0;
        let last = 0;
        let lastRef = ref[a]!;
        const top: number[] = [];
        const moves = new Map<number, [number, number, number, number]>();
        for (let q = i; q < j; q++) {
          const x = order[q]!;
          const r = res[x]!;
          if (r === 2) w++;
          else if (r === 1) d++;
          else if (r === 0) l++;
          const dx = day[x]!;
          if (dx) {
            if (!first || dx < first || (dx === first && ref[x]! < firstRef)) {
              second = first;
              first = dx;
              firstRef = ref[x]!;
            } else if (!second || dx < second) second = dx;
            if (dx > last) {
              last = dx;
              lastRef = ref[x]!;
            }
          }
          if (top.length < TOP) top.push(ref[x]!);
          const m = next[x]!;
          if (m !== NO_MOVE) {
            let t = moves.get(m);
            if (!t) moves.set(m, (t = [0, 0, 0, 0]));
            t[0]++;
            if (r === 2) t[1]++;
            else if (r === 1) t[2]++;
            else if (r === 0) t[3]++;
          }
        }
        const nexts: NextMove[] = [...moves]
          .sort((x, y) => y[1][0] - x[1][0] || x[0] - y[0])
          .slice(0, NEXT)
          .map(([code, t]) => [codeUci(code), ...t]);
        rows[shard]!.push([
          frag - prevWarm[shard]!,
          lo[a]! & 0xff,
          j - i,
          w,
          d,
          l,
          first,
          first ? firstRef : -1,
          second,
          last ? lastRef : -1,
          top,
          nexts,
        ]);
        prevWarm[shard] = frag;
        warm++;
      }
      i = j;
    }
    for (let s = 0; s < perPart; s++) {
      const shard = base + s;
      const w: WarmShard = { v: 1, w: rows[s]! };
      const c: ColdShard = { v: 1, c: colds[s]! };
      const before = writer.bytes;
      writer.put(positionsKeys.warm(root, shard, build), json(w), IMMUTABLE);
      const mid = writer.bytes;
      writer.put(positionsKeys.cold(root, shard, build), json(c), IMMUTABLE);
      warmBytes += mid - before;
      coldBytes += writer.bytes - mid;
      largest.warm = Math.max(largest.warm, mid - before);
      largest.cold = Math.max(largest.cold, writer.bytes - mid);
    }
    if (part % 32 === 31) lap(`  reduce: ${part + 1} of 256 parts`);
  }
  const manifest: PositionsManifest = {
    v: 1,
    kind: "positions",
    build,
    built: new Date().toISOString(),
    shards,
    maxPly,
    games,
    blocks: digest,
  };
  writer.put(positionsKeys.manifest(root), json(manifest), SHORT);
  writer.close();
  fs.rmSync(scratch, { recursive: true, force: true });
  const summary: PositionsSummary = {
    source,
    build,
    built: manifest.built,
    games,
    skipped,
    unreadable,
    records,
    warm,
    cold,
    warmBytes,
    coldBytes,
    largest,
    shards,
    maxPly,
    seconds: (Date.now() - t0) / 1000,
  };
  fs.writeFileSync(path.join(out, "summary.json"), JSON.stringify(summary, null, 1) + "\n");
  return summary;
}
