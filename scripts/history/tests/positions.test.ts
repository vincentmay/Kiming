import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import {
  type BlockHeader,
  type HeaderBlock,
  type HistoryManifest,
  type RoundFile,
  historyKeys,
  historyRoot,
} from "@bearing/domain/chess-history";
import {
  type ColdShard,
  type PositionsManifest,
  type WarmShard,
  dayOrdinal,
  findCold,
  findWarm,
  gameKeys,
  positionsKeys,
  splitKey,
  trustedDay,
} from "@bearing/domain/positions";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { buildPositions, codeUci, rankElo, uciCode } from "../src/positions.ts";
import { LICHESS_BROADCASTS } from "@bearing/domain/chess-history";
import { PackWriter, SHORT, json, openPack } from "../src/store.ts";
import { HASHED, KEY } from "../writer/worker.ts";

const root = historyRoot("lichess-broadcast");

describe("the records", () => {
  test("a move's code goes there and back", () => {
    for (const uci of ["e2e4", "e1h1", "a7a8q", "h2h1n", "b7c8r"])
      expect(codeUci(uciCode(uci))).toBe(uci);
  });

  test("the best games are classical ones by FIDE's ratings", () => {
    expect(rankElo(2780, "s")).toBe(2780);
    expect(rankElo(2780, "b")).toBe(2480);
    expect(rankElo(3009, "b")).toBe(0);
    expect(rankElo(2500, "")).toBe(2500);
  });

  test("a broadcast's day before 2019 is a slip, not a day", () => {
    expect(trustedDay("lichess-broadcast", "1899-12-30")).toBe("");
    expect(trustedDay("lichess-broadcast", "2010-01-01")).toBe("");
    expect(trustedDay("lichess-broadcast", "2024-03-01")).toBe("2024-03-01");
    expect(trustedDay("lumbra", "1899-12-30")).toBe("");
    expect(trustedDay("lumbra", "1910")).toBe("1910");
  });
});

describe("buildPositions", () => {
  let dir: string;
  const games: [string, string, string, string][] = [
    // id, day, result, moves
    ["aaaa0001", "2021-01-05", "1-0", "e4 e5 Nf3 Nc6 Bb5 a6"],
    ["aaaa0002", "2022-03-01", "1/2-1/2", "e4 e5 Nf3 Nc6 Bc4 Bc5"],
    ["aaaa0003", "2023-07-09", "0-1", "Nf3 Nc6 e4 e5 Bb5 Nf6"],
    ["aaaa0004", "1899-12-30", "1-0", "d4 d5"],
  ];

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "positions-"));
    const build = path.join(dir, "build");
    const pack = new PackWriter(build);
    const round: RoundFile = {
      v: 1,
      round: "r1",
      name: "1",
      event: "Test",
      g: games.map(([id, , result, moves]) => [id, "", "", result, moves, null, null]),
      attribution: LICHESS_BROADCASTS,
    };
    pack.put(historyKeys.round(root, "r1", "aaaaaaaaaaaa"), json(round));
    const header = (day: string, result: string, speed: "s" | "b"): BlockHeader => [
      day,
      "",
      "White, A",
      "",
      2700,
      "",
      "Black, B",
      "",
      2700,
      result,
      "",
      "",
      0,
      "1",
      "r1",
      "aaaaaaaaaaaa",
      6,
      speed,
    ];
    const block: HeaderBlock = {
      v: 1,
      block: 0,
      e: ["Test"],
      g: Object.fromEntries(
        games.map(([id, day, result], i) => [id, header(day, result, i === 1 ? "b" : "s")]),
      ),
      attribution: LICHESS_BROADCASTS,
    };
    pack.put(historyKeys.block(root, 0, "bbbbbbbbbbbb"), json(block));
    const manifest: HistoryManifest = {
      v: 1,
      kind: "games",
      source: "lichess-broadcast",
      built: "",
      games: games.length,
      players: 0,
      from: "2021-01",
      to: "2023-07",
      hashes: ["bbbbbbbbbbbb"],
      attribution: LICHESS_BROADCASTS,
    };
    pack.put(historyKeys.games(root), json(manifest), SHORT);
    pack.close();
    await buildPositions({
      source: "lichess-broadcast",
      buildDir: build,
      out: path.join(dir, "out"),
      scratch: dir,
      threads: 2,
      shards: 256,
      maxPly: 4,
      log: () => {},
    });
  }, 60_000);
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  const read = <T>(key: string): T => {
    const pack = openPack(path.join(dir, "out"));
    const o = pack.objects.find((x) => x.key === key)!;
    const body = JSON.parse(zlib.gunzipSync(pack.read(o)).toString("utf8")) as T;
    pack.close();
    return body;
  };
  const manifest = () => read<PositionsManifest>(positionsKeys.manifest(root));
  const at = (moves: string) => {
    const m = manifest();
    const key = gameKeys(moves.split(" "), 10).keys.at(-1)!;
    const { shard, frag, check } = splitKey(key, m.shards);
    return {
      warm: findWarm(read<WarmShard>(positionsKeys.warm(root, shard, m.build)), frag, check),
      cold: findCold(read<ColdShard>(positionsKeys.cold(root, shard, m.build)), frag),
    };
  };

  test("a manifest for the build, every name one the writer takes", () => {
    const m = manifest();
    expect(m).toMatchObject({ kind: "positions", shards: 256, maxPly: 4, games: 4 });
    const keys = openPack(path.join(dir, "out")).objects.map((o) => o.key);
    expect(keys).toHaveLength(2 * 256 + 1);
    for (const key of keys) expect(KEY.test(key)).toBe(true);
    expect(keys.filter((k) => !HASHED.test(k))).toEqual([positionsKeys.manifest(root)]);
  });

  test("a position several games reached: counts, first, moves on, best game", () => {
    // After 1.e4 e5 2.Nf3 Nc6, reached by all three games (the third by transposition).
    const { warm } = at("e4 e5 Nf3 Nc6");
    expect(warm).toMatchObject({ games: 3, white: 1, draws: 1, black: 1 });
    expect(warm!.first).toBe(dayOrdinal("2021-01-05", true));
    expect(warm!.firstRef).toBe(0);
    expect(warm!.second).toBe(dayOrdinal("2022-03-01", true));
    expect(warm!.lastRef).toBe(2);
    // The deepest position still knows the moves played from it.
    expect(warm!.next).toEqual([
      ["f1b5", 2, 1, 0, 1],
      ["f1c4", 1, 0, 1, 0],
    ]);
    // The blitz game ranks behind the classical ones of the same rating.
    expect(warm!.top.at(-1)).toBe(1);
    const start = at("e4");
    expect(start.warm?.next.map((m) => m[0])).toEqual(["e7e5"]);
  });

  test("a position one game reached names it; a slip of a day is no day", () => {
    expect(at("Nf3").warm).toBeUndefined();
    expect(at("Nf3").cold).toBe(2);
    expect(at("d4 d5").cold).toBe(3);
    // Every game began from the start; the first dated is 2021's, not the slip of 1899.
    const start = at("");
    expect(start.warm?.games).toBe(4);
    expect(start.warm?.first).toBe(dayOrdinal("2021-01-05", true));
    expect(at("e4 e5 Nf3 Nc6 Bb5").cold).toBeUndefined();
  });
});
