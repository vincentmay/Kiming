/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import {
  type Cursor,
  cursorOf,
  nextCursor,
  nextGame,
  pagesLeft,
  yearRange,
} from "./lib/pandascore/backfill";
import schema from "./schema";

/** Phase 1 of HISTORY-PLAN.md: every finished series, the newest year first, resumable. */

const modules = import.meta.glob("./**/*.ts");
const NOW = Date.UTC(2026, 11, 1, 0, 35);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("the cursor", () => {
  test("a full page goes on; a short one, or the year's count reached, goes a year back", () => {
    const c: Cursor = { year: 2019, page: 1 };
    expect(nextCursor(c, 100, 250)).toMatchObject({ year: 2019, page: 2, total: 250 });
    expect(nextCursor({ year: 2019, page: 3, total: 250 }, 50, 250)).toMatchObject({
      year: 2018,
      page: 1,
      first: 2019,
      empty: 0,
    });
    // A count that is a whole number of pages needs no empty page to end the year.
    expect(nextCursor({ year: 2019, page: 2, total: 200 }, 100, 200).year).toBe(2018);
  });

  test("two empty years in a row end the game; the oldest year with series is kept", () => {
    const one = nextCursor({ year: 2015, page: 1, first: 2016 }, 0, 0);
    expect(one).toMatchObject({ year: 2014, empty: 1, first: 2016 });
    expect(one.done).toBeUndefined();
    expect(nextCursor(one, 0, 0)).toMatchObject({ done: true, first: 2016 });
  });

  test("the games go a year at a time together, the one furthest behind in time last", () => {
    const at = new Map<string, Cursor>([
      ["cs2", { year: 2018, page: 4 }],
      ["lol", { year: 2019, page: 1 }],
      ["rocket-league", { year: 2019, page: 1, done: true }],
    ]);
    expect(nextGame(at)).toBe("lol");
    expect(nextGame(new Map([["cs2", { year: 2018, page: 1, done: true }]]))).toBeUndefined();
    expect(cursorOf(undefined, 2026)).toEqual({ year: 2026, page: 1 });
  });

  test("pages left, by the census", () => {
    const years = { "2019": 250, "2018": 99, "2020": 1000 };
    expect(pagesLeft({ year: 2019, page: 2 }, years)).toBe(2 + 1);
    expect(pagesLeft({ year: 2019, page: 1, done: true }, years)).toBe(0);
  });

  test("a year as PandaScore's range filter takes it", () => {
    expect(yearRange(2019)).toBe("range[begin_at]=2019-01-01T00:00:00Z,2019-12-31T23:59:59Z");
  });
});

/** A finished match as `/matches/past` lists it. */
function past(id: number, at: string, a: number, b: number) {
  return {
    id,
    status: "finished",
    begin_at: at,
    end_at: at,
    winner_id: a,
    opponents: [
      { type: "Team", opponent: { id: a, name: `Team ${a}` } },
      { type: "Team", opponent: { id: b, name: `Team ${b}` } },
    ],
    results: [
      { team_id: a, score: 2 },
      { team_id: b, score: 0 },
    ],
    tournament: { tier: "b" },
    league: { id: 5, name: "League" },
    serie: { full_name: "Spring 2019" },
  };
}

/** Run an action whose requests wait a breath apart, with the clock moved on for it. */
async function settle<T>(run: Promise<T>): Promise<T> {
  let done = false;
  void run.finally(() => (done = true)).catch(() => undefined);
  while (!done) await vi.advanceTimersByTimeAsync(1200);
  return run;
}

describe("a run", () => {
  test("reads the newest year first, page by page, writes once, and carries on where it stopped", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.stubEnv("PANDASCORE_TOKEN", "test");
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(url);
        const u = new URL(url);
        const year = u.searchParams.get("range[begin_at]")!.slice(0, 4);
        const game = u.pathname.split("/")[1];
        const headers = { "X-Total": "0", "X-Rate-Limit-Remaining": "900" };
        if (game !== "csgo" || year !== "2026") return Response.json([], { headers });
        return Response.json([past(1, "2026-03-01T10:00:00Z", 10, 11)], {
          headers: { ...headers, "X-Total": "1" },
        });
      }),
    );
    const t = convexTest(schema, modules);
    await t.run((ctx) =>
      ctx.db.insert("source", { kind: "live", loadedAt: NOW, generation: 1, loading: false }),
    );
    await settle(t.action(internal.backfill.run, { budget: 7 }));
    // CS2 2026 first, then the others' 2026, then CS2 2025: the newest year of every game first.
    expect(asked[0]).toContain("/csgo/matches/past");
    expect(asked[0]).toContain("2026-01-01");
    expect(asked[6]).toContain("/csgo/");
    expect(asked[6]).toContain("2025-01-01");
    const state = await t.query(internal.backfill.state, {});
    expect(state.games.find((g) => g.game === "cs2")).toMatchObject({
      year: 2024,
      written: 1,
      done: false,
    });
    expect(await t.query(api.backfill.coverage, { game: "cs2" })).toEqual({
      from: 2025,
      done: false,
    });
    const record = await t.query(api.results.record, { team: "ps-team-10" });
    expect(record.years).toEqual([{ year: 2026, played: 1, won: 1, lost: 0, drawn: 0 }]);
    // The next hour goes on with the other games' 2025, and never asks CS2's 2026 again.
    asked.length = 0;
    await settle(t.action(internal.backfill.run, { budget: 3 }));
    expect(asked.every((u) => !u.includes("2026-01-01"))).toBe(true);
    expect(asked[0]).toContain("/lol/");
  });

  test("stops at a refusal, and when PandaScore says too few are left for the live jobs", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.stubEnv("PANDASCORE_TOKEN", "test");
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls++;
        return Response.json([], { headers: { "X-Total": "0", "X-Rate-Limit-Remaining": "250" } });
      }),
    );
    const t = convexTest(schema, modules);
    await t.run((ctx) =>
      ctx.db.insert("source", { kind: "live", loadedAt: NOW, generation: 1, loading: false }),
    );
    await settle(t.action(internal.backfill.run, { budget: 50 }));
    expect(calls).toBe(1);
  });

  test("switched off, or on sample data, it reads nothing", async () => {
    vi.stubEnv("PANDASCORE_TOKEN", "test");
    vi.stubEnv("KIMING_BACKFILL", "off");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const t = convexTest(schema, modules);
    await t.action(internal.backfill.run, { budget: 5 });
    await t.run((ctx) =>
      ctx.db.insert("source", { kind: "live", loadedAt: NOW, generation: 1, loading: false }),
    );
    await t.action(internal.backfill.run, { budget: 5 });
    expect(fetch).not.toHaveBeenCalled();
  });
});
