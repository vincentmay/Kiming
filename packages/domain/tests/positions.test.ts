import { Chess } from "chessops/chess";
import { makeFen } from "chessops/fen";
import { parseSan } from "chessops/san";
import { describe, expect, test } from "vite-plus/test";
import {
  type WarmShard,
  dayOrdinal,
  findCold,
  findWarm,
  gameKeys,
  lastKnownPly,
  positionKey,
  positionKeyOfFen,
  splitKey,
  withoutSelf,
} from "../src/positions.ts";

function after(moves: string): Chess {
  const pos = Chess.default();
  for (const san of moves.split(" ").filter(Boolean)) pos.play(parseSan(pos, san)!);
  return pos;
}

describe("positionKey", () => {
  test("transpositions meet; the side to move and castling rights tell positions apart", () => {
    expect(positionKey(after("e4 e5 Nf3 Nc6"))).toEqual(positionKey(after("Nf3 Nc6 e4 e5")));
    expect(positionKey(after("Nf3"))).not.toEqual(positionKey(after("Nf3 Nf6 Ng1 Ng8")));
    // Back where they began, but White's king has moved: no more castling.
    expect(positionKey(after("e4 e5 Ke2 Ke7 Ke1 Ke8"))).not.toEqual(
      positionKey(after("e4 e5 Nf3 Nf6 Ng1 Ng8")),
    );
  });

  test("an en-passant square counts only where a pawn could take", () => {
    // 1.e4: no black pawn beside e4, so the position is 1.e4 whatever FEN says of e3.
    const pos = after("e4");
    const fen = makeFen(pos.toSetup()).replace(" e3 ", " - ");
    expect(positionKeyOfFen(fen)).toEqual(positionKey(pos));
    // 1.e4 a6 2.e5 d5: White's e-pawn could take on d6.
    expect(positionKey(after("e4 a6 e5 d5"))).not.toEqual(positionKey(after("e4 d5 e5 a6")));
  });

  test("the move counters do not matter", () => {
    const pos = after("e4 e5");
    const fen = makeFen(pos.toSetup()).replace(/ \d+ \d+$/, " 7 40");
    expect(positionKeyOfFen(fen)).toEqual(positionKey(pos));
    expect(positionKeyOfFen("not a position")).toBeUndefined();
  });
});

describe("gameKeys", () => {
  test("a key for every position up to the depth, and the move played from each", () => {
    const { keys, next } = gameKeys(["e4", "e5", "Nf3", "Nc6", "Bb5"], 3);
    expect(keys).toHaveLength(4);
    expect(keys[0]).toEqual(positionKey(Chess.default()));
    expect(keys[3]).toEqual(positionKey(after("e4 e5 Nf3")));
    expect(next).toEqual(["e2e4", "e7e5", "g1f3", "b8c6"]);
  });

  test("castling is the king taking its rook; a move that cannot be made ends the game there", () => {
    const { keys, next } = gameKeys(["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "O-O", "Qxh9"], 20);
    expect(next[6]).toBe("e1h1");
    expect(keys).toHaveLength(8);
    expect(next).toHaveLength(7);
  });
});

describe("splitKey and dayOrdinal", () => {
  test("the shard is the top bits, the fragment the 32 after them", () => {
    expect(splitKey([0xabcdef12, 0x34567890], 4096)).toEqual({
      shard: 0xabc,
      frag: 0xdef12345,
      check: 0x90,
    });
    expect(() => splitKey([0, 0], 1000)).toThrow();
  });

  test("days sort, and a day known to the year alone spans the year", () => {
    expect(dayOrdinal("1972-07-11", true)).toBe(dayOrdinal("1972-07-11", false));
    expect(dayOrdinal("1972", false)).toBeLessThan(dayOrdinal("1972-01-01", true) + 1);
    expect(dayOrdinal("1972", true)).toBeGreaterThan(dayOrdinal("1972-12-30", false));
    expect(dayOrdinal("1972-07", true)).toBeLessThan(dayOrdinal("1972-08-01", false));
    expect(dayOrdinal("", true)).toBe(0);
  });
});

describe("the shards", () => {
  const shard: WarmShard = {
    v: 1,
    w: [
      [10, 1, 2, 1, 1, 0, 1000, 5, 2000, 7, [5, 7], [["e2e4", 2, 1, 1, 0]]],
      [0, 2, 3, 0, 3, 0, 900, 8, 950, 9, [8, 9, 10], []],
      [5, 3, 2, 0, 0, 2, 0, -1, 0, -1, [11, 12], []],
    ],
  };

  test("a warm row is found by fragment and check byte, the rows coded by difference", () => {
    expect(findWarm(shard, 10, 1)?.games).toBe(2);
    expect(findWarm(shard, 10, 2)?.games).toBe(3);
    expect(findWarm(shard, 15, 3)?.black).toBe(2);
    expect(findWarm(shard, 10, 9)).toBeUndefined();
    expect(findWarm(shard, 12, 1)).toBeUndefined();
  });

  test("a cold position names its one game", () => {
    const cold = { v: 1 as const, c: [100, 7, 20, 9, 0, 11] };
    expect(findCold(cold, 100)).toBe(7);
    expect(findCold(cold, 120)).toBe(9);
    expect(findCold(cold, 110)).toBeUndefined();
  });

  test("the game looked at comes off its own position's numbers", () => {
    const entry = findWarm(shard, 10, 1)!;
    const less = withoutSelf(entry, { ref: 5, result: "1-0", next: "e2e4" });
    expect(less).toMatchObject({ games: 1, white: 0, draws: 1, first: 2000, firstRef: -1 });
    expect(less.top).toEqual([7]);
    expect(less.next).toEqual([["e2e4", 1, 0, 1, 0]]);
    expect(withoutSelf(entry, { ref: 7, result: "1/2-1/2" })).toMatchObject({
      first: 1000,
      firstRef: 5,
      lastRef: -1,
      draws: 0,
    });
  });
});

describe("lastKnownPly", () => {
  test("finds the last known position in a handful of lookups", async () => {
    const asked: number[] = [];
    const found = await lastKnownPly(60, async (ply) => {
      asked.push(ply);
      return ply <= 23;
    });
    expect(found).toBe(23);
    expect(asked.length).toBeLessThanOrEqual(7);
    expect(await lastKnownPly(60, async () => true)).toBe(60);
    expect(await lastKnownPly(60, async () => false)).toBe(0);
    expect(await lastKnownPly(0, async () => false)).toBe(0);
  });
});
