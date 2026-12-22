import { describe, expect, test } from "vite-plus/test";
import {
  type HistoryGame,
  type PlayerList,
  blockOf,
  commonsPicture,
  dayPrecision,
  filterGames,
  fnv1a,
  gamesOf,
  historyKeys,
  historyRoot,
  lumbraGame,
  mergeGames,
  openingFamily,
  scoreOf,
  shardOf,
  shortPicture,
  sourceOfGame,
  statsOf,
} from "../src/chess-history.ts";

const list: Omit<PlayerList, "v" | "attribution"> = {
  player: { id: "fide-1", name: "Carlsen, Magnus", fide: 1 },
  o: [
    ["fide-2", "Caruana, Fabiano", "GM"],
    ["name-doe-john", "Doe, John", ""],
  ],
  e: ["Norway Chess 2025", "Titled Tuesday"],
  r: [
    ["r1", "1", "aaaaaaaaaaaa", 0],
    ["r2", "2", "bbbbbbbbbbbb", 1],
  ],
  op: ["Sicilian Defense: Najdorf Variation", "Ruy Lopez: Berlin Defense"],
  g: [
    ["g4", "2025-06-02", 1, 0, "d", "C67", 80, 0, 2840, 2800, 1, "s"],
    ["g3", "2025-06-01", 0, 0, "w", "B90", 60, 0, 2839, 2801, 0, "s"],
    ["g2", "2025-05-01", 0, 1, "l", "", 30, 1, 3358, 0, -1, "b"],
    ["g1", "2024-01-01", 1, -1, "w", "B90", 41, 1, 2830, 0, 0, "s"],
  ],
};

describe("a player's list", () => {
  const games = gamesOf(list);

  test("reads out of its arrays", () => {
    expect(games[0]).toEqual({
      id: "g4",
      day: "2025-06-02",
      year: 2025,
      colour: 1,
      opponent: { id: "fide-2", name: "Caruana, Fabiano", title: "GM" },
      result: "d",
      eco: "C67",
      opening: "Ruy Lopez: Berlin Defense",
      family: "Ruy Lopez",
      plies: 80,
      own: 2840,
      theirs: 2800,
      speed: "s",
      event: "Norway Chess 2025",
      round: { id: "r1", name: "1", hash: "aaaaaaaaaaaa" },
    });
    expect(games[3]!.opponent).toBeUndefined();
  });

  test("adds up: by year, colour, opening and opponent, most first", () => {
    const s = statsOf(list.player, games);
    expect(s.all).toEqual([4, 2, 1, 1]);
    expect(s.years).toEqual([
      [2025, 3, 1, 1, 1],
      [2024, 1, 1, 0, 0],
    ]);
    expect(s.colours).toEqual([
      [2, 1, 0, 1],
      [2, 1, 1, 0],
    ]);
    expect(s.openings[0]).toEqual(["Sicilian Defense", 2, 2, 0, 0]);
    expect(s.opponents[0]).toEqual(["fide-2", "Caruana, Fabiano", 2, 1, 1, 0]);
    expect([s.first, s.last]).toEqual(["2024-01-01", "2025-06-02"]);
  });

  test("the peak is classical and written twice: no online rating, no slip", () => {
    expect(statsOf(list.player, games).peak).toBeUndefined();
    const twice = gamesOf({
      ...list,
      g: [...list.g, ["g0", "2023-01-01", 0, 0, "w", "", 9, 0, 2839, 0, -1, "s"]],
    });
    expect(statsOf(list.player, twice).peak).toEqual([2839, "2023-01-01"]);
  });

  test("filters narrow, each part on its own", () => {
    expect(filterGames(games, { year: 2025, colour: 0 }).map((g) => g.id)).toEqual(["g3", "g2"]);
    expect(filterGames(games, { family: "Sicilian Defense" }).map((g) => g.id)).toEqual([
      "g3",
      "g1",
    ]);
    expect(filterGames(games, { opponent: "fide-2", result: "d" }).map((g) => g.id)).toEqual([
      "g4",
    ]);
    expect(filterGames(games, {})).toHaveLength(4);
  });
});

describe("two records of one game", () => {
  const game = (id: string, day: string, over: Partial<HistoryGame> = {}): HistoryGame => ({
    id,
    day,
    year: Number(day.slice(0, 4)),
    colour: 0,
    opponent: { id: "14204118", name: "Tabatabaei" },
    result: "w",
    eco: "C50",
    opening: "Italian Game",
    family: "Italian Game",
    plies: 81,
    speed: "s",
    event: "Prague Masters",
    round: { id: "", name: "3", hash: "" },
    ...over,
  });

  test("are one game, though the record dates it by its event", () => {
    const merged = mergeGames([game("kBKy62a9", "2026-02-28")], [game("L1", "2026-02-25")]);
    expect(merged.map((g) => g.id)).toEqual(["kBKy62a9"]);
    expect(merged[0]!.copies).toEqual(["L1"]);
  });

  test("are two where the length, the colour or the time says so", () => {
    const shown = [game("kBKy62a9", "2026-02-28")];
    const record = [
      game("longer", "2026-02-28", { plies: 90 }),
      game("black", "2026-02-28", { colour: 1 }),
      game("before", "2025-06-01"),
    ];
    expect(mergeGames(shown, record)).toHaveLength(4);
  });
});

describe("games that do not count", () => {
  const marked = gamesOf({
    ...list,
    o: [["fide-2", "Caruana, Fabiano", "GM", "a/ab/C.jpg/250px-C.jpg"]],
    g: [
      ["m1", "2025-06-03", 0, 0, "u", "B45", 16, 0, 2840, 2800, 0, "", "s"],
      ["m2", "2025-06-04", 1, 0, "w", "B45", 60, 0, 2840, 2800, 0, "s", "e"],
      ["m3", "2025-06-05", 0, 0, "w", "B45", 60, 0, 2850, 2800, 0, "s"],
      ["m4", "2025-06-06", 0, 0, "d", "B45", 60, 0, 2850, 2800, 0, "s"],
    ],
  });

  test("a mark and an opponent's picture are read out of the arrays", () => {
    expect(marked[0]!.mark).toBe("s");
    expect(marked[1]!.mark).toBe("e");
    expect(marked[2]!.mark).toBeUndefined();
    expect(marked[0]!.opponent?.picture).toBe("a/ab/C.jpg/250px-C.jpg");
  });

  test("exhibitions and set positions are left out of every count but their own", () => {
    const s = statsOf(list.player, marked);
    expect(s.all).toEqual([2, 1, 1, 0]);
    expect(s.marked).toBe(2);
    expect(s.peak).toEqual([2850, "2025-06-05"]);
    expect(s.opponents[0]).toEqual(["fide-2", "Caruana, Fabiano", 2, 1, 1, 0]);
    // The days on record are every game's.
    expect([s.first, s.last]).toEqual(["2025-06-03", "2025-06-06"]);
    expect(statsOf(list.player, gamesOf(list)).marked).toBeUndefined();
  });

  test("pictures are kept without the part every Commons thumbnail shares", () => {
    const url = "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/C.jpg/250px-C.jpg";
    expect(shortPicture(url)).toBe("a/ab/C.jpg/250px-C.jpg");
    expect(commonsPicture(shortPicture(url))).toBe(url.replace("//upload.", "//thumb."));
    expect(commonsPicture("https://image.lichess.org/x")).toBe("https://image.lichess.org/x");
  });
});

describe("the layout", () => {
  test("hashes are the same everywhere: FNV-1a over UTF-8", () => {
    expect(fnv1a("")).toBe(0x811c9dc5);
    expect(fnv1a("a")).toBe(0xe40c292c);
    expect(fnv1a("fide-1503014")).toBe(fnv1a("fide-1503014"));
    expect(shardOf("fide-1503014", 2048)).toBe(fnv1a("fide-1503014") % 2048);
    expect(blockOf("gET308sb", 4096)).toBeLessThan(4096);
  });

  test("names", () => {
    const root = historyRoot("lichess-broadcast");
    expect(root).toBe("chess/lichess-broadcast/v1");
    expect(historyKeys.list(root, "fide-1", "abc")).toBe(
      "chess/lichess-broadcast/v1/p/fide-1.abc.json",
    );
    expect(historyKeys.players(root)).toBe("chess/lichess-broadcast/v1/players.json");
  });

  test("scores and openings", () => {
    expect(scoreOf([11, 4, 5, 2])).toBe("6½");
    expect(scoreOf([1, 0, 1, 0])).toBe("½");
    expect(scoreOf([2, 1, 0, 1])).toBe("1");
    expect(openingFamily("Sicilian Defense: Najdorf Variation")).toBe("Sicilian Defense");
  });
});

describe("the older games (Lumbra's Gigabase)", () => {
  const old: Omit<PlayerList, "v" | "attribution"> = {
    player: { id: "wd-Q41314", name: "Fischer, Bobby", qid: "Q41314" },
    o: [
      ["fide-600024", "Spassky, Boris", "GM"],
      ["", "Rare, Opponent", ""],
    ],
    e: ["Reykjavik"],
    r: [["1972-0", "6", "cccccccccccc", 0]],
    op: [],
    g: [
      ["L00000000001", "1972-07-23", 0, 0, "w", "D59", 81, 0, 2785, 2660, -1, "s"],
      ["L00000000002", "1957", 0, 1, "w", "B20", 40, 0, 0, 0, -1, "s"],
      ["L00000000003", "", 1, 1, "l", "C00", 40, 0, 0, 0, -1, "s"],
    ],
  };
  const games = gamesOf(old);

  test("ids say the source; days are as precise as the record", () => {
    expect(lumbraGame("L00000000001")).toBe(true);
    expect(lumbraGame("gET308sb")).toBe(false);
    expect(sourceOfGame("x0123456789a")).toBe("lichess-broadcast");
    expect(historyRoot("lumbra")).toBe("chess/lumbra/v1");
    expect(dayPrecision("1972-07-23")).toBe("day");
    expect(dayPrecision("1972-07")).toBe("month");
    expect(dayPrecision("1957")).toBe("year");
    expect(dayPrecision("")).toBe("none");
    expect(games[2]!.year).toBe(0);
  });

  test("an opponent without a page is shown, not counted; an undated game says nothing of when", () => {
    const s = statsOf(old.player, games);
    expect(s.all[0]).toBe(3);
    expect(s.opponents.map((o) => o[0])).toEqual(["fide-600024"]);
    expect(s.first).toBe("1957");
    expect(s.last).toBe("1972-07-23");
    expect(s.years.map((y) => y[0])).toEqual([1972, 1957, 0]);
  });

  test("a peak is dated by the year most of its games were played in", () => {
    const at = (day: string) => ({ ...games[0]!, day, year: Number(day.slice(0, 4)), own: 2780 });
    const s = statsOf(old.player, [
      at("1971-03-31"),
      at("1971-04-01"),
      ...["1989-05-01", "1989-06-01", "1989-07-01"].map(at),
    ]);
    expect(s.peak).toEqual([2780, "1989-05-01"]);
  });
});
