/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import { HISTORY_HOST } from "@bearing/domain/chess-history";
import {
  type LichessFidePlayer,
  TOP,
  activeIn,
  foundOf,
  playedOf,
  playersOf,
  rankOf,
} from "./lib/chess/fide";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const NOW = Date.UTC(2026, 11, 3, 6);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const lichess = (
  id: number,
  name: string,
  standard: number | undefined,
  more: Partial<LichessFidePlayer> = {},
): LichessFidePlayer => ({ id, name, title: "GM", standard, ...more });

describe("the places", () => {
  test("a player below the watch line in all three is not kept; a name is turned round", () => {
    expect(foundOf(lichess(1, "Somebody, Else", 2549, { rapid: 2500, blitz: 2540 }))).toBeNull();
    expect(foundOf(lichess(2, "No, Ratings", undefined))).toBeNull();
    // A blitz player whose classical rating is lower is kept by their blitz.
    expect(foundOf(lichess(3, "Online, Specialist", 2480, { blitz: 2700 }))?.blitz).toBe(2700);
    expect(
      foundOf(
        lichess(2016192, "Nakamura, Hikaru", 2792, {
          rapid: 2718,
          blitz: 2800,
          federation: "USA",
          photo: { small: "https://p/n" },
        }),
      ),
    ).toEqual({
      id: 2016192,
      name: "Hikaru Nakamura",
      title: "GM",
      country: "US",
      image: "https://p/n",
      standard: 2792,
      rapid: 2718,
      blitz: 2800,
    });
    expect(foundOf(lichess(4100018, "Kasparov, Garry", 2812, { inactive: true }))?.inactive).toBe(
      true,
    );
  });

  test("each list: active players at the line or above, strongest first, ties share a place", () => {
    const found = [
      { id: 1, name: "B", standard: 2700, blitz: 2600 },
      { id: 2, name: "A", standard: 2700 },
      { id: 3, name: "Old", standard: 2812, blitz: 2800, inactive: true },
      { id: 4, name: "Top", standard: 2830, blitz: 2500 },
      { id: 5, name: "Next", standard: 2650, blitz: 2750 },
    ];
    expect(rankOf(found, "standard").map((p) => [p.id, p.rank, p.rating])).toEqual([
      ["fide-4", 1, 2830],
      ["fide-2", 2, 2700],
      ["fide-1", 2, 2700],
      ["fide-5", 4, 2650],
    ]);
    // Top's blitz is below the line: not everyone that low is asked, so nobody that low is listed.
    expect(rankOf(found, "blitz").map((p) => [p.id, p.rank])).toEqual([
      ["fide-5", 1],
      ["fide-1", 2],
    ]);
    expect(rankOf(found, "rapid")).toEqual([]);
    const many = Array.from({ length: 130 }, (_, i) => ({
      id: i,
      name: `P${i}`,
      standard: 2800 - i,
    }));
    expect(rankOf(many, "standard")).toHaveLength(TOP);
    // The players of the lists, once each, and nobody who is on none.
    expect(
      playersOf(found, [rankOf(found, "standard"), rankOf(found, "blitz")]).map((p) => p.id),
    ).toEqual(["fide-1", "fide-2", "fide-4", "fide-5"]);
  });
});

/** The players Lichess knows in this test, by FIDE number. */
const KNOWN: Record<number, LichessFidePlayer> = {
  1503014: lichess(1503014, "Carlsen, Magnus", 2823, { rapid: 2801, blitz: 2860 }),
  2016192: lichess(2016192, "Nakamura, Hikaru", 2792, {
    rapid: 2718,
    blitz: 2800,
    photo: { small: "https://lichess/n" },
  }),
  14204118: lichess(14204118, "Abdusattorov, Nodirbek", 2751, { rapid: 2730, blitz: 2690 }),
  4100018: lichess(4100018, "Kasparov, Garry", 2812, { rapid: 2783, inactive: true }),
  12345678: lichess(12345678, "Rising, Star", 2560),
  7777777: lichess(7777777, "Specialist, Online", 2520, { blitz: 2702 }),
  5000001: lichess(5000001, "Club, Player", 2390),
};

/**
 * Kiming's record of games, a root's players by id with their games as [day, speed]: one
 * directory shard each, the few games inside it. A root left out is not up (404).
 */
type GameRecord = { [root: string]: { [pid: string]: [string, string][] } };

function recordAnswer(url: string, record: GameRecord): Response {
  const [, root, rest] = /^.*?\/(chess\/[^/]+\/v1)\/(.*)$/.exec(url) ?? [];
  const players = record[root!];
  if (!players) return new Response("Not found", { status: 404 });
  if (rest === "players.json") return Response.json({ to: "2026-11", hashes: ["h"] });
  return Response.json({
    players: Object.fromEntries(
      Object.entries(players).map(([pid, games]) => [
        pid,
        {
          n: games.length,
          name: pid,
          games: {
            g: games.map(([day, speed]) => ["g", day, 0, -1, "d", "", 0, 0, 0, 0, -1, speed]),
          },
        },
      ]),
    ),
  });
}

function stubLichess(asked: number[], record: GameRecord = {}) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.startsWith(HISTORY_HOST)) return recordAnswer(url, record);
      const id = Number(/\/api\/fide\/player\/(\d+)$/.exec(url)?.[1]);
      asked.push(id);
      const raw = KNOWN[id];
      if (raw) return Response.json(raw);
      // Many weaker players, to make the refresh take more than one turn.
      if (id >= 9_000_000) return Response.json(lichess(id, `Player, No ${id}`, 2400));
      return new Response("Not found", { status: 404 });
    }),
  );
}

const chessPlayer = (id: string, name: string, rating: number, image?: string) => ({
  kind: "player" as const,
  id,
  discipline: "chess" as const,
  handle: name.split(" ").at(-1)!,
  name,
  country: "",
  title: "GM",
  rating: { system: "FIDE", value: rating },
  ...(image && { image }),
});

async function world() {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: NOW, generation: 1, loading: false });
    // In the store from events: Carlsen with Kiming's own picture, an online specialist from a
    // blitz event, and a club player too weak to ask about.
    for (const doc of [
      chessPlayer("fide-1503014", "Magnus Carlsen", 2830, "https://commons/carlsen.jpg"),
      chessPlayer("fide-7777777", "Online Specialist", 2560),
      chessPlayer("fide-5000001", "Club Player", 2390),
    ])
      await ctx.db.insert("competitors", { key: doc.id, doc });
    // In the archive's search rows only: grandmasters (found by the first refresh), an
    // international master (not), and a person of note with a picture.
    await ctx.db.insert("finds", {
      key: "fide-14204118",
      terms: "abdusattorov nodirbek",
      chess: { name: "Nodirbek Abdusattorov", handle: "Abdusattorov", title: "GM", games: 400 },
      person: { q: "Q1", aka: [], fame: 20, image: "https://commons/abdu.jpg" },
    });
    await ctx.db.insert("finds", {
      key: "fide-777",
      terms: "master inter",
      chess: { name: "Inter Master", handle: "Master", title: "IM", games: 40 },
    });
    await ctx.db.insert("finds", {
      key: "fide-2016192",
      terms: "nakamura hikaru",
      chess: { name: "Hikaru Nakamura", handle: "Nakamura", title: "GM", games: 300 },
    });
    await ctx.db.insert("finds", {
      key: "fide-4100018",
      terms: "kasparov garry",
      chess: { name: "Garry Kasparov", handle: "Kasparov", title: "GM", games: 12 },
    });
  });
  return t;
}

type T = Awaited<ReturnType<typeof world>>;

/** Run what is scheduled, with the clock moved on for each request's breath, until all is done. */
async function drain(t: T) {
  for (let i = 0; i < 5000; i++) {
    await vi.advanceTimersByTimeAsync(1100);
    const pending = await t.run(async (ctx) =>
      (await ctx.db.system.query("_scheduled_functions").take(1000)).filter(
        (f) => f.state.kind === "pending" || f.state.kind === "inProgress",
      ),
    );
    if (!pending.length) return;
  }
  throw new Error("The refresh did not end.");
}

const ids = (places: { id: string }[] | undefined) => places?.map((p) => p.id);

describe("a refresh", () => {
  test("the first finds the archive's grandmasters; the next asks only who is worth it", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const asked: number[] = [];
    stubLichess(asked);
    const t = await world();
    expect(await t.query(api.fide.top, {})).toBeNull();

    const extra = Array.from({ length: 50 }, (_, i) => 9_000_000 + i);
    await t.action(internal.fide.refresh, { also: extra });
    await drain(t);
    // The store's strong players, the grandmasters of the archive, and the ones added by hand;
    // not the club player nor the international master.
    expect(new Set(asked)).toEqual(
      new Set([1503014, 7777777, 14204118, 2016192, 4100018, ...extra]),
    );
    expect(asked).toHaveLength(55);

    const top = await t.query(api.fide.top, {});
    expect(top?.day).toBe("2026-12-03");
    // Kasparov is inactive; Nakamura is there although he plays in no event Kiming has; the
    // specialist only in blitz.
    expect(top?.standard).toEqual([
      { id: "fide-1503014", rank: 1, rating: 2823 },
      { id: "fide-2016192", rank: 2, rating: 2792 },
      { id: "fide-14204118", rank: 3, rating: 2751 },
    ]);
    expect(ids(top?.rapid)).toEqual(["fide-1503014", "fide-14204118", "fide-2016192"]);
    expect(top?.blitz.map((p) => [p.id, p.rank, p.rating])).toEqual([
      ["fide-1503014", 1, 2860],
      ["fide-2016192", 2, 2800],
      ["fide-7777777", 3, 2702],
      ["fide-14204118", 4, 2690],
    ]);
    const players = new Map(top?.players.map((p) => [p.id, p]));
    expect(players.size).toBe(4);
    // Kiming's own picture first, then Lichess's, then the person's from Commons.
    expect(players.get("fide-1503014")?.image).toBe("https://commons/carlsen.jpg");
    expect(players.get("fide-2016192")).toEqual({
      id: "fide-2016192",
      name: "Hikaru Nakamura",
      title: "GM",
      image: "https://lichess/n",
    });
    expect(players.get("fide-14204118")?.image).toBe("https://commons/abdu.jpg");
    expect(players.get("fide-7777777")?.image).toBeUndefined();

    const rows = await t.run(async (ctx) => ctx.db.query("fide").take(10));
    expect(rows.map((r) => r.kind).sort()).toEqual(["top", "watch"]);
    const watch = rows.find((r) => r.kind === "watch");
    expect(watch?.kind === "watch" && watch.players.map((p) => p.id).sort((a, b) => a - b)).toEqual(
      [1503014, 14204118, 2016192, 4100018, 7777777].sort((a, b) => a - b),
    );

    // A month later: last month's strong players, the best first, and the store's, among them
    // a newcomer. The archive is not read through again.
    asked.length = 0;
    await t.run(async (ctx) => {
      const doc = chessPlayer("fide-12345678", "Star Rising", 2600);
      await ctx.db.insert("competitors", { key: doc.id, doc });
    });
    await t.action(internal.fide.refresh, {});
    await drain(t);
    expect(asked.slice(0, 3)).toEqual([1503014, 4100018, 2016192]);
    expect(new Set(asked)).toEqual(
      new Set([1503014, 4100018, 2016192, 14204118, 7777777, 12345678]),
    );
    expect(ids((await t.query(api.fide.top, {}))?.standard)).toEqual([
      "fide-1503014",
      "fide-2016192",
      "fide-14204118",
      "fide-12345678",
    ]);
  });

  test("one at a time, nothing on sample data, and a thin list does not replace a full one", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const asked: number[] = [];
    stubLichess(asked);
    const t = await world();
    const full = Array.from({ length: 60 }, (_, i) => ({
      id: `fide-${i + 1}`,
      rank: i + 1,
      rating: 2800 - i,
    }));
    const players = full.map((p, i) => ({ id: p.id, name: `P${i}` }));
    await t.run(async (ctx) => {
      await ctx.db.insert("fide", {
        kind: "top",
        day: "2026-11-03",
        asked: 500,
        players,
        standard: full,
        rapid: full,
        blitz: full,
      });
      await ctx.db.insert("fide", { kind: "watch", players: [{ id: 2016192, rating: 2790 }] });
      await ctx.db.insert("fide", {
        kind: "run",
        started: NOW - 60_000,
        queue: [2016192],
        found: [],
        asked: 0,
      });
    });
    // A refresh is under way: none other begins.
    await t.action(internal.fide.refresh, {});
    expect(asked).toEqual([]);
    const runs = await t.run(async (ctx) => ctx.db.system.query("_scheduled_functions").take(10));
    expect(runs).toHaveLength(0);

    // That one finishes with a single player: the full lists stay.
    const turn = t.action(internal.fide.ask, {});
    await drain(t);
    await turn;
    expect(asked).toEqual([2016192]);
    expect((await t.query(api.fide.top, {}))?.day).toBe("2026-11-03");

    // On sample data the monthly run does nothing.
    await t.run(async (ctx) => {
      const source = await ctx.db.query("source").first();
      await ctx.db.patch("source", source!._id, { kind: "sample" });
    });
    await t.action(internal.fide.refresh, {});
    expect(asked).toEqual([2016192]);
  });
});

describe("active in a time control (RATINGS-V2.md §8.7)", () => {
  const found = { id: 2016192, name: "Hikaru Nakamura", standard: 2792, rapid: 2718, blitz: 2800 };
  const broadcasts = { to: "2026-11", hashes: ["h"] } as never;

  test("a year back from the end of the record's last month, the day itself included", () => {
    const played = { through: "2026-11", standard: "2025-12-01", rapid: "2025-11-30" };
    expect(activeIn({ played }, "standard", NOW)).toBe(true);
    expect(activeIn({ played }, "rapid", NOW)).toBe(false);
    expect(activeIn({ played }, "blitz", NOW)).toBe(false);
    // A record not read: as before, active.
    expect(activeIn({}, "blitz", NOW)).toBe(true);
  });

  test("each list leaves out who has not played in it; the rating is kept for the others", () => {
    const played = {
      through: "2026-11",
      standard: "2025-03-21",
      rapid: "2026-10-27",
      blitz: "2026-08-15",
    };
    const list = [
      { ...found, played },
      { id: 1, name: "Other", standard: 2700, rapid: 2600, blitz: 2600 },
    ];
    expect(rankOf(list, "standard", NOW).map((p) => p.id)).toEqual(["fide-1"]);
    expect(rankOf(list, "rapid", NOW).map((p) => [p.id, p.rating])).toEqual([
      ["fide-2016192", 2718],
      ["fide-1", 2600],
    ]);
  });

  test("the record: broadcasts first, the older games only where they leave a gap", async () => {
    const asked: number[] = [];
    stubLichess(asked, {
      "chess/lichess-broadcast/v1": {
        "fide-2016192": [
          ["2026-10-27", "r"],
          ["2026-08-15", "b"],
          ["2025-03-21", "s"],
          ["2026-11-02", ""],
        ],
      },
      "chess/lumbra/v1": {
        "fide-2016192": [
          ["2026-04", "s"],
          ["2026", "s"],
        ],
      },
    });
    const lumbra = { to: "2026-11", hashes: ["h"] } as never;
    expect(await playedOf(found, [broadcasts, lumbra], NOW)).toEqual({
      through: "2026-11",
      standard: "2026-04-01",
      rapid: "2026-10-27",
      blitz: "2026-08-15",
    });
    // Nobody on record: no game in any list.
    expect(await playedOf({ ...found, id: 1 }, [broadcasts, lumbra], NOW)).toEqual({
      through: "2026-11",
    });
    // No record to read: nothing said.
    expect(await playedOf(found, [undefined, lumbra], NOW)).toBeUndefined();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 500 })),
    );
    expect(await playedOf(found, [broadcasts, lumbra], NOW)).toBeUndefined();
  });

  test("a refresh puts the record's word on each list", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const asked: number[] = [];
    stubLichess(asked, {
      "chess/lichess-broadcast/v1": {
        "fide-1503014": [
          ["2026-09-12", "r"],
          ["2026-08-15", "b"],
          ["2026-05-24", "s"],
        ],
        "fide-2016192": [
          ["2026-10-27", "r"],
          ["2026-08-15", "b"],
          ["2025-03-21", "s"],
        ],
        "fide-14204118": [
          ["2026-10-01", "s"],
          ["2026-10-02", "r"],
          ["2026-10-03", "b"],
        ],
      },
    });
    const t = await world();
    await t.action(internal.fide.refresh, {});
    await drain(t);
    const top = await t.query(api.fide.top, {});
    // Nakamura without a classical game in the year; the online specialist with no game on record.
    expect(ids(top?.standard)).toEqual(["fide-1503014", "fide-14204118"]);
    expect(ids(top?.rapid)).toEqual(["fide-1503014", "fide-14204118", "fide-2016192"]);
    expect(ids(top?.blitz)).toEqual(["fide-1503014", "fide-2016192", "fide-14204118"]);
    expect(asked.every((id) => Number.isFinite(id))).toBe(true);
  });
});

describe("the search engines' page", () => {
  test("chess's rankings are FIDE's three top lists, each player linked", async () => {
    const t = await world();
    await t.run(async (ctx) => {
      await ctx.db.insert("disciplines", {
        doc: {
          id: "chess",
          name: "Chess",
          short: "Chess",
          competitor: "player",
          unit: { one: "game", many: "games" },
          palette: { accent: "#e9e1cf", glow: "#c08a52", deep: "#16120d" },
        },
      });
      await ctx.db.insert("fide", {
        kind: "top",
        day: "2026-12-03",
        asked: 450,
        players: [
          { id: "fide-1503014", name: "Magnus Carlsen", title: "GM" },
          { id: "fide-2016192", name: "Hikaru Nakamura", title: "GM" },
        ],
        standard: [
          { id: "fide-1503014", rank: 1, rating: 2823 },
          { id: "fide-2016192", rank: 2, rating: 2792 },
        ],
        rapid: [{ id: "fide-1503014", rank: 1, rating: 2801 }],
        blitz: [{ id: "fide-2016192", rank: 1, rating: 2880 }],
      });
    });
    const { found } = await t.query(internal.seo.page, {
      page: { kind: "ranking", id: "chess" },
      now: 0,
    });
    if (found?.state !== "ok") throw new Error(found?.state);
    expect(found.page.html).toContain("FIDE rating");
    expect(found.page.html).toContain("FIDE blitz rating");
    expect(found.page.html).toContain('href="/player/fide-2016192"');
  });
});
