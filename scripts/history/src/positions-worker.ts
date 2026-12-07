/**
 * A thread of the position index's map (`positions.ts`): moves files in, one record per
 * position of each game out, into scratch files by the key's top byte.
 */
import fs from "node:fs";
import path from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import zlib from "node:zlib";
import type { RoundFile } from "@bearing/domain/chess-history";
import { gameKeys } from "@bearing/domain/positions";
import { type Batch, type GameMeta, RECORD, uciCode } from "./positions.ts";

const { objects, scratch, k, maxPly } = workerData as {
  objects: string;
  scratch: string;
  k: number;
  maxPly: number;
};
const fd = fs.openSync(objects, "r");
const SIZE = 1 << 20;
const out = Array.from({ length: 256 }, () => ({ buf: Buffer.alloc(SIZE), at: 0 }));
const flush = (part: number) => {
  const o = out[part]!;
  if (!o.at) return;
  fs.appendFileSync(path.join(scratch, `${k}-${part}.bin`), o.buf.subarray(0, o.at));
  o.at = 0;
};

let records = 0;
let unreadable = 0;

function onGame(meta: GameMeta, moves: string): void {
  const [, ref, day, elo, res] = meta;
  const list = moves ? moves.split(" ") : [];
  const { keys, next } = gameKeys(list, maxPly);
  if (keys.length - 1 < Math.min(list.length, maxPly)) unreadable++;
  const seen = new Set<string>();
  for (let p = 0; p < keys.length; p++) {
    const [hi, lo] = keys[p]!;
    const id = `${hi}:${lo}`;
    // A position the game came back to counts once: where it first stood.
    if (seen.has(id)) continue;
    seen.add(id);
    const part = hi >>> 24;
    const o = out[part]!;
    if (o.at + RECORD > SIZE) flush(part);
    const b = o.buf;
    const at = o.at;
    b.writeUInt32LE(hi, at);
    b.writeUInt32LE(lo, at + 4);
    b.writeUInt32LE(ref, at + 8);
    b.writeUInt32LE(day, at + 12);
    b.writeUInt16LE(Math.min(elo, 0xffff), at + 16);
    b.writeUInt16LE(uciCode(next[p]), at + 18);
    b[at + 20] = res;
    b[at + 21] = 0;
    b[at + 22] = 0;
    b[at + 23] = 0;
    o.at += RECORD;
    records++;
  }
}

parentPort!.on("message", (m: Batch | { end: true }) => {
  if ("end" in m) {
    for (let p = 0; p < 256; p++) flush(p);
    fs.closeSync(fd);
    parentPort!.postMessage({ records, unreadable });
    parentPort!.close();
    return;
  }
  for (const file of m.files) {
    const buf = Buffer.alloc(file.length);
    fs.readSync(fd, buf, 0, file.length, file.offset);
    const round = JSON.parse(zlib.gunzipSync(buf).toString("utf8")) as RoundFile;
    const moves = new Map(round.g.map((g) => [g[0], g[4]]));
    for (const meta of file.games) {
      const line = moves.get(meta[0]);
      if (line !== undefined) onGame(meta, line);
    }
  }
  parentPort!.postMessage({ ready: true });
});
parentPort!.postMessage({ ready: true });
