import { Chess } from "chessops/chess";
import { parseFen } from "chessops/fen";
import { parseSan } from "chessops/san";
import { makeUci } from "chessops/util";
import { type HistorySource, fnv1a } from "./chess-history.ts";

/**
 * "Games that reached this position": the position index of the chess history, as files. What
 * the importer (`scripts/history/src/positions.ts`) writes and the game pages read back; this
 * file is the contract between the two, beside `chess-history.ts`.
 *
 * Each source keeps its own index under its own root, so that games under different licences
 * never share a file; a page reads both and adds them up:
 *
 *     <root>/positions.json                manifest: the build, the shard count, the depth
 *     <root>/x/w<shard>.<build>.json        warm: positions two games or more reached
 *     <root>/x/c<shard>.<build>.json        cold: positions one game alone reached
 *
 * A position is known by a 64-bit Zobrist key of its pieces, castling rights, en-passant file
 * (Polyglot's rule: only where a pawn could take) and side to move, so transpositions meet and
 * the move counters do not matter. The key's top bits pick the shard; the next 32 bits, the
 * fragment, find the position in it (warm entries add a check byte). Each game counts once per
 * position, from the start (ply 0) to `maxPly`; a set position (`GameMark` "s") is left out.
 *
 * A game is named in the index by its place in the header blocks (`ref`): the block number
 * times `SLOTS`, plus its place among the block's game ids sorted. The manifest says which
 * blocks it was built against (`blocks`, a digest of the games manifest's hashes): an index
 * of another build names other games, and is not read.
 */

export const POSITIONS_VERSION = 1;
/** A ref's block is `ref / SLOTS`, its place in the block `ref % SLOTS`. */
export const SLOTS = 4096;

export const positionsKeys = {
  manifest: (root: string) => `${root}/positions.json`,
  warm: (root: string, shard: number, build: string) => `${root}/x/w${shard}.${build}.json`,
  cold: (root: string, shard: number, build: string) => `${root}/x/c${shard}.${build}.json`,
};

export interface PositionsManifest {
  v: 1;
  kind: "positions";
  /** The build's own hash, twelve hex characters: every shard's name carries it. */
  build: string;
  built: string;
  /** Shards per tier, a power of two. */
  shards: number;
  /** The deepest position indexed: the one after this many plies. */
  maxPly: number;
  games: number;
  /** `blocksDigest` of the games manifest the refs point into. */
  blocks: string;
}

/**
 * One position two games or more reached, in a warm shard:
 * [fragment less the one before (the first: the fragment), check byte, games, White won,
 * drawn, Black won, first day (`dayOrdinal`, its end; 0 where no game is dated), the game of
 * that day, the second day (the earliest of the other games; 0 none), the latest game,
 * the best games (by the players' mean Elo, then the oldest first; at most `TOP`), the moves
 * played next (most played first; at most `NEXT`)].
 */
export type WarmRow = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number[],
  NextMove[],
];

/** A move played from a position: [SAN, games, White won, drawn, Black won]. */
export type NextMove = [string, number, number, number, number];

export const TOP = 8;
export const NEXT = 10;

export interface WarmShard {
  v: 1;
  w: WarmRow[];
}

/** Positions one game alone reached: [fragment less the one before, ref, ...] in one list. */
export interface ColdShard {
  v: 1;
  c: number[];
}

/** The digest of the games manifest's hashes that an index names (`PositionsManifest.blocks`). */
export function blocksDigest(hashes: readonly string[]): string {
  return fnv1a(hashes.join(",")).toString(16).padStart(8, "0");
}

// ---------------------------------------------------------------------------------------------
// The key

/** xorshift32 from a fixed seed: the same numbers in the importer and the browser. */
function zobristTables(): { hi: Uint32Array; lo: Uint32Array } {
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

let tables: ReturnType<typeof zobristTables> | undefined;
const ROLE: Record<string, number> = { pawn: 0, knight: 1, bishop: 2, rook: 3, queen: 4, king: 5 };
/** The rooks' squares of the four castling rights, as chessops counts (a1 = 0). */
const CASTLE = [7, 0, 63, 56];

/** A position's key, as two unsigned 32-bit halves. */
export function positionKey(pos: Chess): [number, number] {
  const Z = (tables ??= zobristTables());
  let h = 0;
  let l = 0;
  for (const [sq, p] of pos.board) {
    const i = (ROLE[p.role]! * 2 + (p.color === "white" ? 0 : 1)) * 64 + sq;
    h ^= Z.hi[i]!;
    l ^= Z.lo[i]!;
  }
  const rights = pos.castles.castlingRights;
  for (let k = 0; k < 4; k++)
    if (rights.has(CASTLE[k]!)) {
      h ^= Z.hi[768 + k]!;
      l ^= Z.lo[768 + k]!;
    }
  if (pos.epSquare !== undefined) {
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
      h ^= Z.hi[772 + file]!;
      l ^= Z.lo[772 + file]!;
    }
  }
  if (pos.turn === "black") {
    h ^= Z.hi[780]!;
    l ^= Z.lo[780]!;
  }
  return [h >>> 0, l >>> 0];
}

/**
 * A game's positions from the start, as far as its moves can be followed and no further than
 * `maxPly`: the key after each ply (`keys[0]` the starting position), and the move played from
 * each (`next[p]`, UCI as chessops writes it: castling as the king taking its rook).
 */
export function gameKeys(
  moves: readonly string[],
  maxPly: number,
): { keys: [number, number][]; next: (string | undefined)[] } {
  const pos = Chess.default();
  const keys: [number, number][] = [positionKey(pos)];
  const next: (string | undefined)[] = [];
  for (let i = 0; i < moves.length && i < maxPly; i++) {
    const move = parseSan(pos, moves[i]!.replace(/[!?]+$/, ""));
    if (!move) break;
    next.push(makeUci(move));
    pos.play(move);
    keys.push(positionKey(pos));
  }
  if (next.length === maxPly && moves.length > maxPly) {
    // The move after the deepest position, where the game went on.
    const move = parseSan(pos, moves[maxPly]!.replace(/[!?]+$/, ""));
    if (move) next.push(makeUci(move));
  }
  return { keys, next };
}

/** The key of a position written in full (FEN), or undefined for one that cannot be read. */
export function positionKeyOfFen(fen: string): [number, number] | undefined {
  return parseFen(fen).unwrap(
    (setup) =>
      Chess.fromSetup(setup).unwrap(
        (pos) => positionKey(pos),
        () => undefined,
      ),
    () => undefined,
  );
}

/** Where a key is filed among `shards` shards: the shard, the fragment, the check byte. */
export function splitKey(
  [hi, lo]: [number, number],
  shards: number,
): { shard: number; frag: number; check: number } {
  const bits = Math.log2(shards);
  if (!Number.isInteger(bits) || bits < 1 || bits > 24) throw new Error(`shards: ${shards}`);
  return {
    shard: hi >>> (32 - bits),
    frag: ((hi << bits) | (lo >>> (32 - bits))) >>> 0,
    check: lo & 0xff,
  };
}

// ---------------------------------------------------------------------------------------------
// Days

/**
 * A day as a number that sorts: year × 512 + month × 32 + day. A day known only to the month
 * or the year is its first day (`end` false) or its last (`end` true); "" is 0, not known.
 * The index keeps the end of each game's day, so that a game counts as earlier than another
 * only where it certainly was.
 */
/**
 * A day the index may compare: a broadcast's games were played in 2020 or later, so an earlier
 * day is a slip of the board's software (1899-12-30, the spreadsheets' day nought), not a day.
 */
export function trustedDay(source: HistorySource, day: string): string {
  if (day.startsWith("1899-12-30")) return "";
  return source === "lichess-broadcast" && day < "2019" ? "" : day;
}

export function dayOrdinal(day: string, end: boolean): number {
  const year = Number(day.slice(0, 4));
  if (!day || !Number.isFinite(year) || year <= 0) return 0;
  const month = day.length >= 7 ? Number(day.slice(5, 7)) : end ? 12 : 1;
  const date = day.length >= 10 ? Number(day.slice(8, 10)) : end ? 31 : 1;
  return year * 512 + month * 32 + date;
}

// ---------------------------------------------------------------------------------------------
// Reading the shards

/** A warm position, read out of its row. */
export interface WarmEntry {
  games: number;
  white: number;
  draws: number;
  black: number;
  first: number;
  firstRef: number;
  second: number;
  lastRef: number;
  top: number[];
  next: NextMove[];
}

/** The position in a warm shard, if it is there. */
export function findWarm(shard: WarmShard, frag: number, check: number): WarmEntry | undefined {
  let at = 0;
  for (const row of shard.w) {
    at += row[0];
    if (at > frag) return undefined;
    if (at === frag && row[1] === check)
      return {
        games: row[2],
        white: row[3],
        draws: row[4],
        black: row[5],
        first: row[6],
        firstRef: row[7],
        second: row[8],
        lastRef: row[9],
        top: row[10],
        next: row[11],
      };
  }
  return undefined;
}

/** The one game that reached a cold position, if it is there. */
export function findCold(shard: ColdShard, frag: number): number | undefined {
  let at = 0;
  const c = shard.c;
  for (let i = 0; i < c.length; i += 2) {
    at += c[i]!;
    if (at > frag) return undefined;
    if (at === frag) return c[i + 1];
  }
  return undefined;
}

/**
 * The game this position's numbers should leave out: the game being looked at, in its own
 * source, which reached every position of its own line. Its result comes off the counts, its
 * next move off the moves, its ref off the games.
 */
export interface Self {
  ref: number;
  /** "1-0", "0-1", "1/2-1/2", or anything else for no result. */
  result: string;
  /** The move it played next from here, where it went on. */
  next?: string;
}

export function withoutSelf(entry: WarmEntry, self: Self): WarmEntry {
  const r = self.result;
  const less = (n: number, on: boolean) => Math.max(0, n - (on ? 1 : 0));
  const next = entry.next
    .map((m): NextMove => {
      if (m[0] !== self.next) return m;
      return [
        m[0],
        less(m[1], true),
        less(m[2], r === "1-0"),
        less(m[3], r === "1/2-1/2"),
        less(m[4], r === "0-1"),
      ];
    })
    .filter((m) => m[1] > 0);
  return {
    ...entry,
    games: less(entry.games, true),
    white: less(entry.white, r === "1-0"),
    draws: less(entry.draws, r === "1/2-1/2"),
    black: less(entry.black, r === "0-1"),
    // The first game is the game itself: the earliest of the others is the second day.
    ...(entry.firstRef === self.ref && { first: entry.second, firstRef: -1 }),
    lastRef: entry.lastRef === self.ref ? -1 : entry.lastRef,
    top: entry.top.filter((ref) => ref !== self.ref),
    next,
  };
}

// ---------------------------------------------------------------------------------------------
// The novelty

/**
 * The last ply of a game still on known ground: the deepest position, from the start, that
 * games before it had reached. Positions are assumed known up to a point and new after it,
 * as games go (a transposition back into known ground later is rare), so a binary search
 * finds it with a handful of lookups. `known(ply)` says whether the position after `ply` was
 * known; ply `from` (0, the starting position, unless a search before got further) is taken as
 * known. Returns a ply from `from` to `last`: `last` itself when every position looked at was.
 */
export async function lastKnownPly(
  last: number,
  known: (ply: number) => Promise<boolean>,
  from = 0,
): Promise<number> {
  let lo = Math.min(from, last);
  let hi = last;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (await known(mid)) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
