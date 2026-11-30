import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import {
  type DirectoryShard,
  GAME_BLOCKS,
  type HeaderBlock,
  type HistoryManifest,
  PLAYER_SHARDS,
  type PlayerList,
  type PlayerStats,
  type RoundFile,
  blockOf,
  historyRoot,
  shardOf,
} from "@bearing/domain/chess-history";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { build, displayName } from "../src/build.ts";
import type { CanonicalGame } from "../src/canonical.ts";
import { openPack, type Pack, SHORT } from "../src/store.ts";
import { Uploaded, encodeBatch, plan, signBatch } from "../src/upload.ts";
import worker from "../writer/worker.ts";

const root = historyRoot("lichess-broadcast");
let n = 0;
function game(
  over: Partial<CanonicalGame> & { white: CanonicalGame["white"]; black: CanonicalGame["black"] },
): CanonicalGame {
  n++;
  const id = `g${String(n).padStart(7, "0")}`;
  return {
    id: `lichess-broadcast:${id}`,
    schema: 1,
    license: "CC-BY-SA-4.0",
    source: "lichess-broadcast",
    month: "2026-10",
    game: id,
    round: "round001",
    tour: "test-open",
    url: `https://lichess.org/broadcast/test-open/round-1/round001/${id}`,
    broadcast: "Test Open 2026",
    event: "Test Open",
    roundName: "1",
    board: n,
    date: `2026-10-${String((n % 28) + 1).padStart(2, "0")}`,
    time: "12:00:00",
    result: "1-0",
    termination: null,
    eco: "B90",
    opening: "Sicilian Defense: Najdorf Variation",
    timeControl: "90+30",
    speed: "s",
    moves: `e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 ${"Nb1 Nb8 Nc3 Nc6 ".repeat(n % 3)}`.trim(),
    plies: 10 + 4 * (n % 3),
    clocks: null,
    evals: null,
    ...over,
  };
}

const CARLSEN = { name: "Carlsen, Magnus", fide: 1503014, elo: 2830, title: "GM" };
const PRAGG = { name: "Praggnanandhaa R", fide: 25059530, elo: 2750, title: "GM" };

let dir: string;
let pack: Pack;
let search: Awaited<ReturnType<typeof build>>["search"];
const read = <T>(key: string): T => {
  const o = pack.objects.find((x) => x.key === key);
  if (!o) throw new Error(`no ${key}`);
  return JSON.parse(zlib.gunzipSync(pack.read(o)).toString()) as T;
};
const find = (prefix: string) => pack.objects.filter((o) => o.key.startsWith(`${root}/${prefix}`));

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "kiming-history-"));
  const games: CanonicalGame[] = [];
  // Twelve games between two FIDE players: each has files of their own.
  for (let i = 0; i < 12; i++)
    games.push(
      game({
        white: i % 2 ? PRAGG : CARLSEN,
        black: i % 2 ? CARLSEN : PRAGG,
        result: i % 3 ? "1-0" : "1/2-1/2",
        round: i < 6 ? "round001" : "round002",
      }),
    );
  // The same game broadcast twice (another broadcaster's copy): one game.
  games.push({ ...games[0]!, id: "lichess-broadcast:copy0001", game: "copy0001" });
  // A player without FIDE id, three games: listed in their directory shard.
  for (let i = 0; i < 3; i++)
    games.push(
      game({ white: { name: "Doe, Johnathan" }, black: CARLSEN, result: "0-1", round: "round003" }),
    );
  const file = path.join(dir, "2026-10.ndjson.gz");
  fs.writeFileSync(file, zlib.gzipSync(games.map((g) => JSON.stringify(g)).join("\n") + "\n"));
  const out = await build([file], path.join(dir, "served"), () => {});
  search = out.search;
  pack = openPack(path.join(dir, "served"));
});

afterAll(() => {
  pack?.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("build", () => {
  test("names carry their content's hash; manifests alone are short-lived", () => {
    for (const o of pack.objects) {
      if (o.cache === SHORT) expect(o.key).toMatch(/\/(players|games)\.json$/);
      else expect(o.key).toMatch(/\.[0-9a-f]{12}\.json$/);
    }
  });

  test("a player of ten games or more has a list and numbers of their own", () => {
    const manifest = read<HistoryManifest>(`${root}/players.json`);
    expect(manifest).toMatchObject({ kind: "players", games: 15, players: 3, from: "2026-10" });
    expect(manifest.hashes).toHaveLength(PLAYER_SHARDS);
    const shard = shardOf("fide-1503014", PLAYER_SHARDS);
    const dir = read<DirectoryShard>(`${root}/d/${shard}.${manifest.hashes[shard]}.json`);
    const entry = dir.players["fide-1503014"]!;
    expect(entry).toMatchObject({ n: 15, name: "Carlsen, Magnus", title: "GM" });
    const list = read<PlayerList>(`${root}/p/fide-1503014.${entry.list}.json`);
    expect(list.player).toEqual({
      id: "fide-1503014",
      name: "Carlsen, Magnus",
      fide: 1503014,
      title: "GM",
    });
    expect(list.attribution.license).toBe("CC BY-SA 4.0");
    expect(list.g).toHaveLength(15);
    // Newest first.
    const days = list.g.map((r) => r[1]);
    expect([...days].sort().reverse()).toEqual(days);
    const stats = read<PlayerStats>(`${root}/s/fide-1503014.${entry.stats}.json`);
    expect(stats.all[0]).toBe(15);
    expect(stats.openings[0]![0]).toBe("Sicilian Defense");
    expect(stats.opponents.map((o) => o[0])).toEqual(["fide-25059530", "name-doe-johnathan"]);
  });

  test("a player of fewer games lives in their directory shard, marked unresolved", () => {
    const manifest = read<HistoryManifest>(`${root}/players.json`);
    const shard = shardOf("name-doe-johnathan", PLAYER_SHARDS);
    const dir = read<DirectoryShard>(`${root}/d/${shard}.${manifest.hashes[shard]}.json`);
    const doe = dir.players["name-doe-johnathan"]!;
    expect(doe).toMatchObject({ n: 3, unresolved: true });
    expect(doe.list).toBeUndefined();
    expect(doe.games?.g).toHaveLength(3);
    expect(doe.games?.player.maybe).toBeUndefined();
    expect(find("p/name-")).toHaveLength(0);
  });

  test("a round's moves are one file, named in every list that reaches it", () => {
    const rounds = find("r/");
    expect(
      rounds.map((o) => o.key.split("/").at(-1)!.split(".")[0]!).sort((a, b) => a.localeCompare(b)),
    ).toEqual(["round001", "round002", "round003"]);
    const r1 = read<RoundFile>(rounds.find((o) => o.key.includes("/round001."))!.key);
    expect(r1.g).toHaveLength(6);
    expect(r1.g[0]).toEqual([
      expect.stringMatching(/^g/),
      "fide-1503014",
      "fide-25059530",
      "1/2-1/2",
      expect.stringMatching(/^e4 c5/),
      null,
      null,
    ]);
    expect(r1.url).toBe("https://lichess.org/broadcast/test-open/round-1/round001");
  });

  test("a game's header is found by its id alone", () => {
    const manifest = read<HistoryManifest>(`${root}/games.json`);
    expect(manifest.hashes).toHaveLength(GAME_BLOCKS);
    const gid = "g0000001";
    const b = blockOf(gid, GAME_BLOCKS);
    const block = read<HeaderBlock>(`${root}/h/${b}.${manifest.hashes[b]}.json`);
    const h = block.g[gid]!;
    expect(h[1]).toBe("fide-1503014");
    expect(block.e[h[12]]).toBe("Test Open 2026");
    expect(h[14]).toBe("round001");
    expect(find("r/round001.")[0]!.key).toContain(h[15]);
  });

  test("the duplicate broadcast is dropped", () => {
    const all = pack.objects.filter((o) => o.key.includes("/h/"));
    const ids = all.flatMap((o) => Object.keys(read<HeaderBlock>(o.key).g));
    expect(ids).toHaveLength(15);
    expect(ids).not.toContain("copy0001");
  });

  test("search rows are the FIDE players with files of their own", () => {
    expect(search.map((r) => r.key).sort()).toEqual(["fide-1503014", "fide-25059530"]);
    expect(search.find((r) => r.key === "fide-1503014")).toMatchObject({
      name: "Magnus Carlsen",
      handle: "Carlsen",
      title: "GM",
      games: 15,
    });
  });
});

test("displayName", () => {
  expect(displayName("Carlsen, Magnus")).toEqual({ name: "Magnus Carlsen", handle: "Carlsen" });
  expect(displayName("Praggnanandhaa R")).toEqual({
    name: "Praggnanandhaa R",
    handle: "Praggnanandhaa R",
  });
});

describe("upload", () => {
  test("everything but the manifests first; nothing twice", () => {
    const state = path.join(dir, "uploaded.txt");
    const up = new Uploaded(state);
    const first = plan(pack, up);
    expect(first.manifests).toHaveLength(2);
    expect(first.files.length).toBe(pack.objects.length - 2);
    up.add(first.files.slice(0, 5));
    expect(plan(pack, new Uploaded(state)).files.length).toBe(first.files.length - 5);
  });

  describe("the writer", () => {
    const secret = "test-secret";
    const puts: { key: string; options: unknown }[] = [];
    const deleted: string[][] = [];
    const env = {
      HMAC_SECRET: secret,
      HISTORY: {
        put: async (key: string, _: unknown, options: unknown) => void puts.push({ key, options }),
        delete: async (keys: string[]) => void deleted.push(keys),
      },
    };
    const request = (body: Buffer, sig?: string, ts = String(Date.now())) =>
      new Request("https://writer.test/put", {
        method: "POST",
        headers: { "x-kiming-ts": ts, "x-kiming-sig": sig ?? signBatch(secret, ts, body) },
        body: new Uint8Array(body),
      });
    const files = [
      {
        key: `${root}/r/abc.0123456789ab.json`,
        cache: "public, max-age=31536000, immutable",
        body: zlib.gzipSync("{}"),
      },
      { key: `${root}/players.json`, cache: "public, max-age=300", body: zlib.gzipSync("[]") },
    ];

    test("puts a signed batch, gzipped, with its cache time", async () => {
      const res = await worker.fetch(request(encodeBatch(files)), env);
      expect(await res.json()).toEqual({ written: 2 });
      expect(puts[0]).toEqual({
        key: files[0]!.key,
        options: {
          httpMetadata: {
            contentType: "application/json",
            contentEncoding: "gzip",
            cacheControl: "public, max-age=31536000, immutable",
          },
        },
      });
    });

    test("deletes files named by a hash, never a manifest", async () => {
      const ask = (keys: string[]) => {
        const body = Buffer.from(JSON.stringify({ keys }));
        const ts = String(Date.now());
        return worker.fetch(
          new Request("https://writer.test/delete", {
            method: "POST",
            headers: { "x-kiming-ts": ts, "x-kiming-sig": signBatch(secret, ts, body) },
            body: new Uint8Array(body),
          }),
          env,
        );
      };
      expect(await (await ask([files[0]!.key])).json()).toEqual({ deleted: 1 });
      expect(deleted).toEqual([[files[0]!.key]]);
      expect((await ask([`${root}/players.json`])).status).toBe(400);
    });

    test("refuses a wrong signature, an old request, and names outside the layout", async () => {
      const body = encodeBatch(files);
      expect((await worker.fetch(request(body, "0".repeat(64)), env)).status).toBe(401);
      const old = String(Date.now() - 10 * 60_000);
      expect((await worker.fetch(request(body, undefined, old), env)).status).toBe(401);
      for (const key of ["lemma/x.json", `${root}/../../x.json`, "chess/x/v1/a/b/c.json"]) {
        const bad = encodeBatch([{ ...files[0]!, key }]);
        expect((await worker.fetch(request(bad), env)).status).toBe(400);
      }
    });
  });
});
