import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import {
  type DirectoryShard,
  GAME_BLOCKS,
  type HeaderBlock,
  type HistoryManifest,
  PEOPLE_ROOT,
  PEOPLE_SHARDS,
  PLAYER_SHARDS,
  type PeopleManifest,
  type PeopleShard,
  type PlayerList,
  type PlayerStats,
  blockOf,
  gamesOf,
  historyRoot,
  shardOf,
} from "@bearing/domain/chess-history";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import { build, markOf } from "../src/build.ts";
import type { CanonicalGame } from "../src/canonical.ts";
import type { WikiPerson } from "../src/people.ts";
import { type Pack, openPack } from "../src/store.ts";

const root = historyRoot("lichess-broadcast");
let n = 0;
function game(
  over: Partial<CanonicalGame> & Pick<CanonicalGame, "white" | "black">,
): CanonicalGame {
  n++;
  const id = `p${String(n).padStart(7, "0")}`;
  return {
    id: `lichess-broadcast:${id}`,
    schema: 1,
    license: "CC-BY-SA-4.0",
    source: "lichess-broadcast",
    month: "2024-05",
    game: id,
    round: "roundpp1",
    tour: "test-open",
    url: null,
    broadcast: "Test Open 2024",
    event: "Test Open",
    roundName: "1",
    board: n,
    date: `2024-05-${String((n % 28) + 1).padStart(2, "0")}`,
    time: "12:00:00",
    result: "1-0",
    termination: null,
    eco: "B90",
    opening: "Sicilian Defense",
    timeControl: "90+30",
    speed: "s",
    moves: `e4 c5 Nf3 d6 ${"Nc3 Nc6 Nb1 Nb8 ".repeat(n % 4)}`.trim(),
    plies: 4 + 4 * (n % 4),
    clocks: [5400, 5400],
    evals: null,
    ...over,
  };
}

const KASPAROV = { name: "Kasparov, Garry", fide: 4100018, elo: 2812, title: "GM" };
const KARPOV = { name: "Karpov, Anatoly", fide: 4100026, elo: 2617, title: "GM" };
const person = (over: Partial<WikiPerson> & Pick<WikiPerson, "q" | "id" | "name">): WikiPerson => ({
  names: [over.name],
  aka: [over.name],
  links: 10,
  ...over,
});
const PEOPLE: WikiPerson[] = [
  person({
    q: "Q28614",
    id: "fide-4100018",
    fide: 4100018,
    name: "Garry Kasparov",
    family: "Kasparov",
    aka: ["Garry Kasparov", "Garri Kasparow", "Harry Kasparov"],
    born: 1963,
    country: "HR",
    title: "GM",
    picture: "a/ab/Kasparov.jpg/250px-Kasparov.jpg",
    credit: "Owen Williams, CC BY 3.0, Wikimedia Commons",
    links: 150,
  }),
  person({ q: "Q130077", id: "fide-4100026", fide: 4100026, name: "Anatoly Karpov", links: 120 }),
  person({
    q: "Q41314",
    id: "wd-Q41314",
    name: "Bobby Fischer",
    family: "Fischer",
    aka: ["Bobby Fischer", "Robert James Fischer"],
    born: 1943,
    died: 2008,
    links: 140,
  }),
  person({
    q: "Q170456",
    id: "wd-Q170456",
    name: "Wilhelm Steinitz",
    family: "Steinitz",
    aka: ["Wilhelm Steinitz", "William Steinitz"],
    born: 1836,
    died: 1900,
  }),
];

let dir: string;
let pack: Pack;
let search: Awaited<ReturnType<typeof build>>["search"];
let summary: Awaited<ReturnType<typeof build>>["summary"];
const read = <T>(key: string): T => {
  const o = pack.objects.find((x) => x.key === key);
  if (!o) throw new Error(`no ${key}`);
  return JSON.parse(zlib.gunzipSync(pack.read(o)).toString()) as T;
};

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "kiming-people-"));
  const games: CanonicalGame[] = [];
  // Ten real games between Kasparov and Karpov: both have files of their own.
  for (let i = 0; i < 10; i++)
    games.push(
      game({ white: i % 2 ? KARPOV : KASPAROV, black: i % 2 ? KASPAROV : KARPOV, result: "1-0" }),
    );
  // Casablanca Chess: the moves of an old game up to the set position, without result or clock,
  // and the exhibition game played from it.
  games.push(
    game({
      tour: "casablanca-chess-2024",
      broadcast: "Casablanca Chess 2024",
      event: "World Championship 34th-KK4",
      white: KASPAROV,
      black: KARPOV,
      result: "*",
      clocks: null,
      speed: "",
    }),
    game({
      tour: "casablanca-chess-2024",
      broadcast: "Casablanca Chess 2024",
      event: "Morocco Chess Week",
      white: KASPAROV,
      black: KARPOV,
      result: "0-1",
      elo: undefined,
    } as Partial<CanonicalGame> & Pick<CanonicalGame, "white" | "black">),
    // An old game shown again: Steinitz died in 1900.
    game({
      white: { name: "Chigorin, Mikhail" },
      black: { name: "Steinitz, William" },
      result: "*",
      clocks: null,
    }),
    // A living namesake playing: never taken for him.
    game({ white: { name: "Steinitz, William" }, black: { name: "Doe, Johnathan" } }),
  );
  const file = path.join(dir, "2024-05.ndjson.gz");
  fs.writeFileSync(file, zlib.gzipSync(games.map((g) => JSON.stringify(g)).join("\n") + "\n"));
  const out = await build([file], path.join(dir, "served"), () => {}, "lichess-broadcast", PEOPLE);
  search = out.search;
  summary = out.summary;
  pack = openPack(path.join(dir, "served"));
});

afterAll(() => {
  pack?.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const listOf = (pid: string) => {
  const manifest = read<HistoryManifest>(`${root}/players.json`);
  const shard = shardOf(pid, PLAYER_SHARDS);
  const entry = read<DirectoryShard>(`${root}/d/${shard}.${manifest.hashes[shard]}.json`).players[
    pid
  ]!;
  return {
    list: read<PlayerList>(`${root}/p/${pid}.${entry.list}.json`),
    stats: read<PlayerStats>(`${root}/s/${pid}.${entry.stats}.json`),
  };
};

describe("exhibitions", () => {
  test("are told by their names; the moves to a set position are no game", () => {
    const base = { event: null, tour: null, result: "1-0" as const, clocks: [1] };
    expect(markOf({ ...base, broadcast: "Casablanca Chess 2024" })).toBe("e");
    expect(markOf({ ...base, broadcast: "GM Igor Kovalenko charity simul" })).toBe("e");
    expect(markOf({ ...base, broadcast: "Simultan mit IM Souleidis" })).toBe("e");
    expect(markOf({ ...base, broadcast: "Babula vs Ropovik Exhibition Match" })).toBe("e");
    expect(markOf({ ...base, broadcast: "Legends of Chess" })).toBeUndefined();
    expect(markOf({ ...base, broadcast: "Tata Steel Masters" })).toBeUndefined();
    expect(markOf({ ...base, broadcast: "Casablanca Chess 2024", result: "*", clocks: null })).toBe(
      "s",
    );
    // An old game naming someone long dead: only without result or clock.
    expect(
      markOf({ ...base, broadcast: "Tata Steel Masters", result: "*", clocks: null }, true),
    ).toBe("s");
    expect(markOf({ ...base, broadcast: "Tata Steel Masters" }, true)).toBeUndefined();
    // The broadcast's name, not a section's copied header.
    expect(
      markOf({
        ...base,
        broadcast: "Hungarian Youth Championship 2026 | Blitz",
        event: "Hungarian Youth Championship 2026, Simultan",
      }),
    ).toBeUndefined();
    expect(markOf({ ...base, broadcast: null, event: "Simultan Wien" })).toBe("e");
  });

  test("are marked on the rows and headers, and counted for nothing", () => {
    const { list, stats } = listOf("fide-4100018");
    const games = gamesOf(list);
    expect(games).toHaveLength(12);
    expect(games.filter((g) => g.mark === "s")).toHaveLength(1);
    expect(games.filter((g) => g.mark === "e")).toHaveLength(1);
    expect(stats.all[0]).toBe(10);
    expect(stats.marked).toBe(2);
    expect(summary.marked).toEqual({ e: 1, s: 2 });
    const set = games.find((g) => g.mark === "s")!;
    const manifest = read<HistoryManifest>(`${root}/games.json`);
    const b = blockOf(set.id, GAME_BLOCKS);
    const header = read<HeaderBlock>(`${root}/h/${b}.${manifest.hashes[b]}.json`).g[set.id]!;
    expect(header[18]).toBe("s");
  });
});

describe("people", () => {
  test("a FIDE player is their Wikidata person; their opponents carry their pictures", () => {
    const { list } = listOf("fide-4100026");
    expect(list.player.qid).toBe("Q130077");
    expect(list.player.unresolved).toBeUndefined();
    expect(list.o.find((o) => o[0] === "fide-4100018")).toEqual([
      "fide-4100018",
      "Kasparov, Garry",
      "GM",
      "a/ab/Kasparov.jpg/250px-Kasparov.jpg",
    ]);
  });

  test("everyone of note has a card in the people files, games or none", () => {
    const manifest = read<PeopleManifest>(`${PEOPLE_ROOT}/people.json`);
    expect(manifest).toMatchObject({ kind: "people", people: 4 });
    expect(manifest.hashes).toHaveLength(PEOPLE_SHARDS);
    const shard = shardOf("wd-Q41314", PEOPLE_SHARDS);
    const cards = read<PeopleShard>(`${PEOPLE_ROOT}/q/${shard}.${manifest.hashes[shard]}.json`);
    expect(cards.people["wd-Q41314"]).toEqual({
      q: "Q41314",
      name: "Bobby Fischer",
      family: "Fischer",
      born: 1943,
      died: 2008,
    });
    expect(cards.attribution.license).toBe("CC0 1.0");
  });

  test("search is given every person, by every name, with games or none", () => {
    const fischer = search.find((r) => r.key === "wd-Q41314");
    expect(fischer).toEqual({
      key: "wd-Q41314",
      name: "Bobby Fischer",
      handle: "Fischer",
      games: 0,
      person: { q: "Q41314", aka: ["Robert James Fischer"], fame: 140, born: 1943, died: 2008 },
    });
    const kasparov = search.find((r) => r.key === "fide-4100018");
    expect(kasparov).toMatchObject({
      name: "Garry Kasparov",
      handle: "Kasparov",
      title: "GM",
      games: 12,
      person: {
        q: "Q28614",
        aka: ["Garri Kasparow", "Harry Kasparov"],
        fame: 150,
        image:
          "https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Kasparov.jpg/250px-Kasparov.jpg",
        credit: "Owen Williams, CC BY 3.0, Wikimedia Commons",
      },
    });
    // One row a player: a person of note is not also a plain FIDE row.
    expect(search.filter((r) => r.key === "fide-4100018")).toHaveLength(1);
    expect(summary.people).toEqual({ cards: 4, withGames: 2, byName: 0, ghosts: 1 });
  });
});
