// 64-bit Zobrist key (two uint32 halves) for a chessops position, shared by the index builder
// and the browser lookup. Polyglot layout (12 piece kinds × 64 squares, 4 castling rights,
// 8 en-passant files, side to move) with this spike's own seeded random numbers.
function zobristTables() {
  let s = 0x9e3779b9 >>> 0;
  const rnd = () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s;
  };
  const n = 12 * 64 + 4 + 8 + 1;
  const hi = new Uint32Array(n);
  const lo = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    hi[i] = rnd();
    lo[i] = rnd();
  }
  return { hi, lo };
}
const Z = zobristTables();
const ROLE = { pawn: 0, knight: 1, bishop: 2, rook: 3, queen: 4, king: 5 };
export function hashPos(pos) {
  let h = 0;
  let l = 0;
  for (const [sq, p] of pos.board) {
    const i = (ROLE[p.role] * 2 + (p.color === "white" ? 0 : 1)) * 64 + sq;
    h ^= Z.hi[i];
    l ^= Z.lo[i];
  }
  const cr = pos.castles.castlingRights;
  const castle = [7, 0, 63, 56]; // h1 a1 h8 a8
  for (let k = 0; k < 4; k++)
    if (cr.has(castle[k])) {
      h ^= Z.hi[768 + k];
      l ^= Z.lo[768 + k];
    }
  if (pos.epSquare !== undefined) {
    // polyglot rule: only if a pawn of the side to move stands beside the pushed pawn
    const file = pos.epSquare & 7;
    const rank = pos.turn === "white" ? 4 : 3;
    let can = false;
    for (const df of [-1, 1]) {
      const f = file + df;
      if (f < 0 || f > 7) continue;
      const p = pos.board.get(rank * 8 + f);
      if (p && p.role === "pawn" && p.color === pos.turn) can = true;
    }
    if (can) {
      h ^= Z.hi[772 + file];
      l ^= Z.lo[772 + file];
    }
  }
  if (pos.turn === "black") {
    h ^= Z.hi[780];
    l ^= Z.lo[780];
  }
  return [h >>> 0, l >>> 0];
}

// Shard id and 32-bit fragment for a key, as written by posindex.mjs.
export function shardOf([h, l], shardBits) {
  const SH = 32 - shardBits;
  return { shard: h >>> SH, frag: ((h << (32 - SH)) | (l >>> SH)) >>> 0, check: l & 0xff };
}

export function readVarints(buf) {
  const out = [];
  let v = 0;
  let s = 0;
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i];
    v += (b & 0x7f) * 2 ** s;
    if (b & 0x80) s += 7;
    else {
      out.push(v);
      v = 0;
      s = 0;
    }
  }
  return out;
}
