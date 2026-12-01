import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import {
  type DirectoryShard,
  type HeaderBlock,
  type HistoryManifest,
  LUMBRA_GIGABASE,
  type PlayerList,
  type RoundFile,
  blockOf,
  gamesOf,
  historyRoot,
  shardOf,
  statsOf,
} from "@bearing/domain/chess-history";
import { afterAll, beforeAll, describe, expect, test } from "vite-plus/test";
import type { SearchRow } from "../src/build.ts";
import type { CanonicalGame } from "../src/canonical.ts";
import {
  Broadcasts,
  LUMBRA_BLOCKS,
  LUMBRA_SHARDS,
  PACK_GAMES,
  buildLumbra,
  correspondence,
  packsOf,
  speedOfLumbra,
} from "../src/lumbra-build.ts";
import { type LumbraGame, lumbraId } from "../src/lumbra.ts";
import type { WikiPerson } from "../src/people.ts";
import { type Pack, openPack } from "../src/store.ts";

const root = historyRoot("lumbra");
const FISCHER: WikiPerson = {
  q: "Q41314",
  id: "wd-Q41314",
  name: "Bobby Fischer",
  family: "Fischer",
  names: [],
  aka: ["Bobby Fischer", "Robert James Fischer"],
  born: 1943,
  died: 2008,
  links: 96,
  picture: "a/ab/Fischer.jpg/120px-Fischer.jpg",
};
const SPASSKY: WikiPerson = {
  q: "Q182725",
  id: "fide-600024",
  name: "Boris Spassky",
  family: "Spassky",
  names: [],
  aka: ["Boris Spassky", "Boris Vasilievich Spassky"],
  fide: 600024,
  born: 1937,
  died: 2025,
  links: 75,
};

let n = 0;
function game(over: Partial<LumbraGame> & Pick<LumbraGame, "white" | "black">): LumbraGame {
  n++;
  const moves =
    over.moves ??
    `e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 ${"Nb1 Nb8 Nc3 Nc6 ".repeat(n % 20)}${["h3", "a3", "b3", "g3"][Math.floor(n / 20) % 4]}`;
  const date = over.date === undefined ? "1972-07-11" : over.date;
  const g: LumbraGame = {
    id: "",
    schema: 1,
    license: "CC-BY-NC-4.0",
    source: "lumbra",
    edition: "2026-11-11",
    game: "",
    dedup: String(n),
    event: "Reykjavik World Championship",
    site: "Reykjavik",
    date,
    round: String(n),
    result: "1-0",
    eco: "B90",
    timeControl: null,
    speed: "",
    mode: null,
    origin: "Historical Archive",
    quality: 3,
    imported: "2026-11-01",
    moves,
    plies: moves.split(" ").length,
    ...over,
  };
  g.game = lumbraId({ ...g, white: g.white.name, black: g.black.name });
  g.id = `lumbra:${g.game}`;
  return g;
}

let dir: string;
let pack: Pack;
let search: SearchRow[];
let order: string[];
let summary: Awaited<ReturnType<typeof buildLumbra>>["summary"];
const read = <T>(key: string): T => {
  const o = pack.objects.find((x) => x.key === key);
  if (!o) throw new Error(`no ${key}`);
  return JSON.parse(zlib.gunzipSync(pack.read(o)).toString()) as T;
};
const list = (pid: string): PlayerList | undefined => {
  const manifest = read<HistoryManifest>(`${root}/players.json`);
  const s = shardOf(pid, manifest.hashes.length);
  const entry = read<DirectoryShard>(`${root}/d/${s}.${manifest.hashes[s]}.json`).players[pid];
  if (!entry) return undefined;
  if (entry.games) return { v: 1, ...entry.games, attribution: LUMBRA_GIGABASE };
  return read<PlayerList>(`${root}/p/${pid}.${entry.list}.json`);
};

const gz = (file: string, rows: unknown[]) =>
  fs.writeFileSync(file, zlib.gzipSync(rows.map((r) => JSON.stringify(r)).join("\n") + "\n"));

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "kiming-lumbra-"));
  const old: LumbraGame[] = [];
  // The 1972 match, 21 games, written "Fischer, Robert James" and "Spassky, Boris V".
  for (let i = 0; i < 21; i++)
    old.push(
      game({
        white:
          i % 2
            ? { name: "Spassky, Boris V", elo: 2660 }
            : { name: "Fischer, Robert James", elo: 2785 },
        black:
          i % 2
            ? { name: "Fischer, Robert James", elo: 2785 }
            : { name: "Spassky, Boris V", elo: 2660 },
        result: i % 3 ? "1/2-1/2" : "1-0",
      }),
    );
  // One of them again, the given name spelt otherwise: one game.
  old.push({
    ...old[0]!,
    white: { name: "Fischer, Robert J" },
    game: "Lcopy0000001",
    id: "lumbra:Lcopy0000001",
  });
  // And one from another source, its last move written otherwise: one game too.
  const long = old.find((g) => g.plies > 60)!;
  old.push({
    ...long,
    moves: `${long.moves.split(" ").slice(0, -1).join(" ")} a4`,
    date: "1972-07",
    game: "Lnear0000001",
    id: "lumbra:Lnear0000001",
  });
  // A game in 1957, with an Elo someone guessed afterwards, a year without month or day.
  old.push(
    game({
      date: "1957",
      white: { name: "Fischer, Robert James", elo: 2500 },
      black: { name: "Rare, Opponent" },
    }),
  );
  // Correspondence: left out.
  old.push(
    game({
      white: { name: "Fischer, Robert James" },
      black: { name: "Doe, John" },
      mode: "Correspondence",
    }),
  );
  // An exhibition.
  old.push(
    game({
      event: "Simul Exhibition",
      white: { name: "Fischer, Robert James" },
      black: { name: "Rare, Opponent" },
    }),
  );
  const y1972 = path.join(dir, "1972.ndjson.gz");
  const y1957 = path.join(dir, "1957.ndjson.gz");
  gz(
    y1972,
    old.filter((g) => g.date?.startsWith("1972")),
  );
  gz(
    y1957,
    old.filter((g) => g.date?.startsWith("1957")),
  );
  // 2024: a game the broadcasts have, one they do not, and many games of a club player.
  const recent: LumbraGame[] = [];
  const shared = game({
    date: "2024-05-01",
    white: { name: "Carlsen, Magnus", fide: 1503014 },
    black: { name: "Caruana, Fabiano", fide: 2020009 },
    origin: "LichessBroadcastAPI",
  });
  recent.push(shared);
  recent.push(
    game({
      date: "2024-05-02",
      white: { name: "Carlsen, Magnus", fide: 1503014 },
      black: { name: "Caruana, Fabiano", fide: 2020009 },
    }),
  );
  for (let i = 0; i < PACK_GAMES + 5; i++)
    recent.push(
      game({
        date: `2024-06-${String((i % 28) + 1).padStart(2, "0")}`,
        event: `Club ${i % 3}`,
        white: { name: "Club, Player Longname" },
        black: { name: "Other, Person Longname" },
        // Each a different length: no two alike.
        moves: `d4 d5 ${"Nf3 Nf6 Ng1 Ng8 ".repeat(1 + i)}c4 e6`,
      }),
    );
  const y2024 = path.join(dir, "2024.ndjson.gz");
  gz(y2024, recent);
  const broadcast = path.join(dir, "broadcast.ndjson.gz");
  const a: Partial<CanonicalGame>[] = [
    {
      date: "2024-05-01",
      white: { name: "Carlsen, Magnus", fide: 1503014 },
      black: { name: "Caruana, Fabiano", fide: 2020009 },
      moves: shared.moves,
      eco: "B90",
      opening: "Sicilian Defense: Najdorf Variation",
    },
    ...Array.from({ length: 9 }, () => ({
      date: "2023-01-01",
      white: { name: "A, B" },
      black: { name: "C, D" },
      moves: "e4",
      eco: "B90",
      opening: "Sicilian Defense",
    })),
  ];
  gz(broadcast, a);
  const searchA: SearchRow[] = [
    { key: "fide-1503014", name: "Magnus Carlsen", handle: "Carlsen", games: 800 },
    {
      key: "wd-Q41314",
      name: "Bobby Fischer",
      handle: "Fischer",
      games: 0,
      person: { q: "Q41314", aka: [], fame: 96 },
    },
  ];
  const out = await buildLumbra({
    parts: [y1957, y1972, y2024],
    broadcasts: [broadcast],
    people: [FISCHER, SPASSKY],
    searchA,
    edition: "2026-11-11",
    out: path.join(dir, "served"),
    log: () => {},
  });
  ({ search, order, summary } = out);
  pack = openPack(path.join(dir, "served"));
});

afterAll(() => {
  pack?.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("pieces", () => {
  test("correspondence, and speeds from control or event", () => {
    expect(correspondence({ mode: "Correspondence", event: "x" })).toBe(true);
    expect(correspondence({ mode: null, event: "Corr" })).toBe(true);
    expect(correspondence({ mode: null, event: "Corrientes Open" })).toBe(false);
    expect(speedOfLumbra({ speed: "", event: "World Blitz Championship" })).toBe("b");
    expect(speedOfLumbra({ speed: "", event: "Melody Amber Rapid" })).toBe("r");
    expect(speedOfLumbra({ speed: "", event: "Linares" })).toBe("s");
    expect(speedOfLumbra({ speed: "r", event: "Linares" })).toBe("r");
  });

  test("moves files keep their names when a game is added elsewhere", () => {
    const games = (n: number, event: string) => Array.from({ length: n }, (_, i) => ({ event, i }));
    const before = [...games(600, "Olympiad"), ...games(40, "Hastings"), ...games(30, "Wijk")];
    const packs = packsOf("1980", before, (g) => g.event);
    // A big event in files of its own, at most PACK_GAMES each; small ones share buckets.
    expect(packs.filter(([id]) => id.includes("-e")).map(([, g]) => g.length)).toEqual([
      PACK_GAMES,
      PACK_GAMES,
      100,
    ]);
    expect(packs.flatMap(([, g]) => g)).toHaveLength(670);
    const after = packsOf("1980", [...before, ...games(1, "Hastings")], (g) => g.event);
    const ids = (p: typeof packs) => p.map(([id, g]) => `${id}:${g.length}`);
    const changed = ids(after).filter((x) => !ids(packs).includes(x));
    expect(changed).toHaveLength(1);
  });

  test("the openings Lichess names a code, where it is one family", () => {
    const b = new Broadcasts();
    for (let i = 0; i < 10; i++)
      b.add({
        date: null,
        white: { name: "a" },
        black: { name: "b" },
        moves: "e4",
        eco: "B90",
        opening: "Sicilian Defense: Najdorf",
      });
    for (let i = 0; i < 5; i++)
      b.add({
        date: null,
        white: { name: "a" },
        black: { name: "b" },
        moves: "e4",
        eco: "A00",
        opening: i % 2 ? "Polish Opening" : "Grob Opening",
      });
    expect(b.openingOf("B90")).toBe("Sicilian Defense");
    expect(b.openingOf("A00")).toBe("");
    expect(b.openingOf(null)).toBe("");
  });
});

describe("buildLumbra", () => {
  test("left out: the broadcasts' game, copies under another spelling or transcription, correspondence", () => {
    expect(summary.correspondence).toBe(1);
    expect(summary.inBroadcasts.moves).toBe(1);
    expect(summary.inBroadcasts.broadcastSource).toBe(1);
    expect(summary.twice).toBe(2);
    expect(summary.kept).toBe(21 + 1 + 1 + 1 + PACK_GAMES + 5);
  });

  test("Fischer's games are on his Wikidata id, Spassky's on his FIDE id", () => {
    const fischer = list("wd-Q41314")!;
    expect(fischer.player).toMatchObject({
      id: "wd-Q41314",
      name: "Fischer, Bobby",
      qid: "Q41314",
    });
    expect(fischer.attribution.license).toBe("CC BY-NC 4.0");
    expect(fischer.g).toHaveLength(23);
    const spassky = list("fide-600024")!;
    expect(spassky.g).toHaveLength(21);
    const games = gamesOf(fischer);
    // Newest first; a year alone is a year alone.
    expect(games.at(-1)!.day).toBe("1957");
    expect(games.at(-1)!.own).toBeUndefined();
    expect(games.find((g) => g.day === "1972-07-11")!.own).toBe(2785);
    expect(games.filter((g) => g.mark === "e")).toHaveLength(1);
    expect(games[0]!.family).toBe("Sicilian Defense");
    const stats = statsOf(fischer.player, games);
    expect(stats.opponents[0]![0]).toBe("fide-600024");
    // The opponent of two games has no page: shown by name, not counted as someone.
    expect(stats.opponents).toHaveLength(1);
    expect(fischer.o.find((o) => o[1] === "Rare, Opponent")![0]).toBe("");
    expect(stats.peak).toEqual([2785, "1972-07-11"]);
  });

  test("a game's header leads to its pack, the pack has its moves", () => {
    const fischer = list("wd-Q41314")!;
    const gid = fischer.g[0]![0];
    const games = read<HistoryManifest>(`${root}/games.json`);
    expect(games.hashes).toHaveLength(LUMBRA_BLOCKS);
    const b = blockOf(gid, LUMBRA_BLOCKS);
    const header = read<HeaderBlock>(`${root}/h/${b}.${games.hashes[b]}.json`).g[gid]!;
    expect(header[1]).toBe("wd-Q41314");
    const round = read<RoundFile>(`${root}/r/${header[14]}.${header[15]}.json`);
    const g = round.g.find((x) => x[0] === gid)!;
    expect(g[4]).toMatch(/^e4 c5/);
    expect(g[5]).toBeNull();
  });

  test("moves packed a few hundred games to a file", () => {
    const packs = pack.objects.filter((o) => o.key.startsWith(`${root}/r/`));
    expect(packs.length).toBe(summary.packs);
    expect(summary.packs).toBeLessThanOrEqual(4); // 1957, 1972, and 2024 in one or two
    expect(read<HistoryManifest>(`${root}/players.json`).hashes).toHaveLength(LUMBRA_SHARDS);
  });

  test("a name alone has a page from twenty games, and is no one to search below a hundred", () => {
    expect(list("name-club-player-longname")?.g.length).toBe(PACK_GAMES + 5);
    expect(list("name-rare-opponent")).toBeUndefined();
    expect(search.find((r) => r.key === "name-club-player-longname")).toMatchObject({
      games: PACK_GAMES + 5,
    });
  });

  test("search: the broadcasts' rows with Lumbra's games added", () => {
    expect(search.find((r) => r.key === "wd-Q41314")!.games).toBe(23);
    expect(search.find((r) => r.key === "fide-1503014")!.games).toBe(801);
  });

  test("the upload begins with the world champions' files", () => {
    expect(order[0]).toMatch(new RegExp(`^${root}/r/`));
    const fischer = order.findIndex((k) => k.includes("/p/wd-Q41314."));
    const club = order.findIndex((k) => k.includes("/p/name-club"));
    expect(fischer).toBeGreaterThan(-1);
    expect(fischer).toBeLessThan(club);
  });
});
