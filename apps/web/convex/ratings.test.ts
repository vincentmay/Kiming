/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import { nextProgress, progressOf } from "./ratings";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 10, 28, 12);

/** A store on real data, as the jobs that read PandaScore need. */
async function live() {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: NOW, generation: 1, loading: false });
  });
  return t;
}

/** A finished match as PandaScore lists it, `days` before now. */
function past(id: number, days: number, a: number, b: number, won: number, extra = {}) {
  const end = new Date(NOW - days * DAY).toISOString();
  return {
    id,
    status: "finished",
    forfeit: false,
    draw: false,
    begin_at: end,
    end_at: end,
    winner_id: won,
    opponents: [
      { type: "Team", opponent: { id: a, name: `Team ${a}` } },
      { type: "Team", opponent: { id: b, name: `Team ${b}` } },
    ],
    results: [
      { team_id: a, score: won === a ? 2 : 1 },
      { team_id: b, score: won === b ? 2 : 1 },
    ],
    tournament: { tier: "c" },
    ...extra,
  };
}

/** Run an action whose requests wait a second apart, with the clock moved on for it. */
async function settle<T>(run: Promise<T>): Promise<T> {
  let done = false;
  void run.finally(() => (done = true)).catch(() => undefined);
  while (!done) await vi.advanceTimersByTimeAsync(1000);
  return run;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("where the reading of results stands", () => {
  test("a first pass reads back two years, then each pass stops where the last one began", () => {
    const start = progressOf(undefined, NOW);
    expect(start).toEqual({ page: 1, mark: NOW - 730 * DAY, top: 0 });
    const full = Array.from({ length: 100 }, (_, i) => NOW - i * 60_000);
    const one = nextProgress(start, full);
    expect(one.over).toBe(false);
    expect(one.progress).toEqual({ page: 2, mark: start.mark, top: NOW });
    // A short page is the last there is.
    const two = nextProgress(one.progress, [NOW - 800 * DAY]);
    expect(two.over).toBe(true);
    expect(two.progress).toEqual({ page: 1, mark: NOW - DAY, top: 0 });
  });

  test("a page that reaches past the mark ends the pass, and so does a refused one", () => {
    const at = { page: 4, mark: NOW - 10 * DAY, top: NOW };
    const crossing = Array.from({ length: 100 }, (_, i) => NOW - i * DAY);
    expect(nextProgress(at, crossing)).toEqual({
      over: true,
      progress: { page: 1, mark: NOW - DAY, top: 0 },
    });
    expect(nextProgress(at, null).over).toBe(true);
  });

  test("what is kept is read back, and never reaches further than two years", () => {
    const kept = JSON.stringify({ page: 7, mark: 0, top: 5 });
    expect(progressOf(kept, NOW)).toEqual({ page: 7, mark: NOW - 730 * DAY, top: 5 });
    expect(progressOf("not ours", NOW).page).toBe(1);
  });
});

describe("the backfill", () => {
  test("pages of results are written once each, forfeits and odd matches left out", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.stubEnv("PANDASCORE_TOKEN", "test");
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(url);
        const page = Number(new URL(url).searchParams.get("page"));
        if (!url.includes("/csgo/") || page > 1) return Response.json([]);
        return Response.json([
          past(1, 1, 10, 11, 10),
          past(2, 2, 11, 12, 12),
          past(3, 3, 10, 12, 10, { forfeit: true }),
          past(4, 4, 10, 13, 10, { opponents: [{ type: "Team", opponent: { id: 10 } }] }),
          past(5, 900, 10, 11, 11),
        ]);
      }),
    );
    const t = await live();
    await settle(t.action(internal.ratings.backfill, {}));
    const rows = await t.run((ctx) => ctx.db.query("results").collect());
    // The match from two and a half years ago is out of reach.
    expect(rows.map((r) => r.key).sort()).toEqual(["ps-match-1", "ps-match-2"]);
    expect(rows.find((r) => r.key === "ps-match-2")).toMatchObject({
      game: "cs2",
      teams: ["ps-team-11", "ps-team-12"],
      names: ["Team 11", "Team 12"],
      winner: 1,
      score: [1, 2],
      tier: "c",
    });
    // One short page per game ends its first pass; the next pass begins where it did.
    expect(asked).toHaveLength(3);
    expect(asked[0]).toContain(
      "/csgo/matches/past?filter[status]=finished&sort=-begin_at&per_page=100&page=1",
    );
    const digests = await t.query(internal.ingest.digests, { scope: "results" });
    expect(JSON.parse(digests["results:csgo"]!)).toEqual({ page: 1, mark: NOW - 2 * DAY, top: 0 });

    // A second run reads the same page again and writes nothing new.
    await settle(t.action(internal.ratings.backfill, {}));
    const again = await t.run((ctx) => ctx.db.query("results").collect());
    expect(again.map((r) => [r._id, r._creationTime])).toEqual(
      rows.map((r) => [r._id, r._creationTime]),
    );
  });

  test("a run spends no more than its allowance, and stops at a refusal", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.stubEnv("PANDASCORE_TOKEN", "test");
    let calls = 0;
    // Full pages for ever: a game with more to read than one run can take.
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls++;
        const page = Number(new URL(url).searchParams.get("page"));
        return Response.json(
          Array.from({ length: 100 }, (_, i) =>
            past(page * 1000 + i, (page * 100 + i) / 1000, 1, 2, 1),
          ),
        );
      }),
    );
    const t = await live();
    await settle(t.action(internal.ratings.backfill, { budget: 9 }));
    expect(calls).toBe(9);
    const digests = await t.query(internal.ingest.digests, { scope: "results" });
    // Three pages each, and the fourth is where each game carries on.
    expect(JSON.parse(digests["results:lol"]!).page).toBe(4);

    calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls++;
        return new Response("", { status: 429 });
      }),
    );
    await settle(t.action(internal.ratings.backfill, {}));
    expect(calls).toBe(1);
    const after = await t.query(internal.ingest.digests, { scope: "results" });
    expect(after).toEqual(digests);
  });

  test("nothing is asked on sample data or without a token", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const t = convexTest(schema, modules);
    vi.stubEnv("PANDASCORE_TOKEN", "test");
    await t.action(internal.ratings.backfill, {});
    vi.stubEnv("PANDASCORE_TOKEN", "");
    const real = await live();
    await real.action(internal.ratings.backfill, {});
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("the ratings", () => {
  /** A season of results: team 1 beats everyone, team 2 everyone but team 1, and so on. */
  async function season() {
    const t = await live();
    await t.run(async (ctx) => {
      let id = 0;
      for (let week = 40; week > 0; week--)
        for (const [a, b] of [
          [1, 2],
          [1, 3],
          [2, 3],
          [3, 4],
          [1, 4],
          [2, 4],
        ] as const) {
          // The winner is listed second now and then, so that sides do not decide anything.
          const turn = (week + a) % 2 === 0;
          await ctx.db.insert("results", {
            key: `ps-match-${++id}`,
            game: "lol",
            at: NOW - week * 7 * DAY + id * 60_000,
            teams: turn ? [`ps-team-${b}`, `ps-team-${a}`] : [`ps-team-${a}`, `ps-team-${b}`],
            names: turn ? [`Team ${b}`, `Team ${a}`] : [`Team ${a}`, `Team ${b}`],
            winner: turn ? 1 : 0,
            score: turn ? [1, 2] : [2, 1],
          });
        }
      // A team long gone: rated, but not placed.
      await ctx.db.insert("results", {
        key: "ps-match-old",
        game: "lol",
        at: NOW - 400 * DAY,
        teams: ["ps-team-8", "ps-team-9"],
        names: ["Team 8", "Old name"],
        winner: 0,
        score: [2, 0],
      });
    });
    return t;
  }

  test("every team is rated from its results, and the sure and recent ones are placed", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const t = await season();
    await t.action(internal.ratings.recompute, {});
    const top = await t.query(api.ratings.top, { game: "lol" });
    expect(top.map((r) => [r.team, r.rank])).toEqual([
      ["ps-team-1", 1],
      ["ps-team-2", 2],
      ["ps-team-3", 3],
      ["ps-team-4", 4],
    ]);
    expect(top[0]).toMatchObject({ name: "Team 1", game: "lol", series: 120 });
    expect(top[0]!.rating).toBeGreaterThan(top[1]!.rating);
    expect(Number.isInteger(top[0]!.rating)).toBe(true);
    expect(top.every((r) => r.deviation < 110)).toBe(true);
    const named = await t.query(api.ratings.of, { ids: ["ps-team-9", "ps-team-4", "nobody"] });
    expect(named.map((r) => r.team)).toEqual(["ps-team-9", "ps-team-4"]);
    expect(named[0]).toMatchObject({ name: "Old name", series: 1 });
    expect(named[0]!.rank).toBeUndefined();
    expect(await t.query(api.ratings.top, { game: "cs2" })).toEqual([]);
  });

  test("a day on which nothing changed writes nothing", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const t = await season();
    await t.action(internal.ratings.recompute, {});
    const before = await t.run((ctx) => ctx.db.query("ratings").collect());
    // The same week: no new results, and no week has passed for anyone's deviation to grow.
    vi.setSystemTime(NOW + 60_000);
    await t.action(internal.ratings.recompute, {});
    const after = await t.run((ctx) => ctx.db.query("ratings").collect());
    expect(after).toEqual(before);
    // A team that does not play for half a year loses its place.
    vi.setSystemTime(NOW + 200 * DAY);
    await t.action(internal.ratings.recompute, {});
    expect(await t.query(api.ratings.top, { game: "lol" })).toEqual([]);
  });

  test("a page asks about at most sixty teams", async () => {
    const t = await season();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    await t.action(internal.ratings.recompute, {});
    const many = [...Array.from({ length: 60 }, (_, i) => `nobody-${i}`), "ps-team-1"];
    expect(await t.query(api.ratings.of, { ids: many })).toEqual([]);
  });
});
