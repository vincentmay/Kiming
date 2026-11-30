// "Games that reached this position": isomorphic lookup over the warm/cold shards.
// getBytes(path) must return the decompressed bytes (Uint8Array) of a shard file.
import { Chess } from "chessops/chess";
import { parseSan } from "chessops/san";
import { hashPos, shardOf, readVarints } from "./zobrist.mjs";

export function positionAfter(sans) {
  const pos = Chess.default();
  for (const s of sans) {
    const m = parseSan(pos, s);
    if (!m) throw new Error(`illegal ${s}`);
    pos.play(m);
  }
  return pos;
}

export async function lookup(getBytes, pos, shardBits = 12) {
  const key = hashPos(pos);
  const { shard, frag, check } = shardOf(key, shardBits);
  const hex = shard.toString(16);
  const [warm, cold] = await Promise.all([getBytes(`PI/warm/${hex}.bin.gz`), getBytes(`PI/cold/${hex}.bin.gz`)]);
  // warm: delta frag, check byte (raw), w, d, l, k, k game ids — check byte is a raw byte, so decode by hand
  let i = 0;
  let prev = 0;
  const rv = () => {
    let v = 0;
    let s = 0;
    for (;;) {
      const b = warm[i++];
      v += (b & 0x7f) * 2 ** s;
      if (!(b & 0x80)) return v;
      s += 7;
    }
  };
  while (i < warm.length) {
    const f = prev + rv();
    prev = f;
    const c = warm[i++];
    const w = rv();
    const d = rv();
    const l = rv();
    const k = warm[i++];
    const ids = [];
    for (let q = 0; q < k; q++) ids.push(rv());
    if (f === frag && c === check) return { tier: "warm", w, d, l, total: w + d + l, ids };
    if (f > frag) break;
  }
  const cv = readVarints(cold);
  prev = 0;
  for (let q = 0; q < cv.length; q += 2) {
    const f = prev + cv[q];
    prev = f;
    if (f === frag) return { tier: "cold", total: 1, ids: [cv[q + 1]], verify: true };
    if (f > frag) break;
  }
  return { tier: "none", total: 0, ids: [] };
}
