/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import { breadthPicks } from "./lib/chess/picks";
import { Allowance } from "./lib/pandascore/requests";
import { lowTurn } from "./lib/pandascore/editions";
import { nextUp, yearOf } from "./lib/pandascore/years";
import schema from "./schema";
import { DAY } from "@bearing/domain/days";

const modules = import.meta.glob("./**/*.ts");
const NOW = Date.UTC(2026, 10, 28, 12);

/** A store on real data, as the jobs that read the sources need. */
async function live() {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: NOW, generation: 1, loading: false });
  });
  return t;
}

/** Run an action whose requests wait a breath apart, with the clock moved on for it. */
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

const serie = (id: number, ...tiers: string[]) => ({
  id,
  tournaments: tiers.map((tier) => ({ tier, has_bracket: false })),
});

describe("the order of the history", () => {
  test("a year's editions are read the top tier first, and their cost is known", () => {
    const year = yearOf([serie(1, "c"), serie(2, "d", "s"), serie(3, "a"), serie(4)], NOW);
    expect(year.items).toEqual([
      [2, 0, 4],
      [3, 1, 3],
      [1, 3, 3],
      [4, 4, 2],
    ]);
  });

  test("every game's editions of one year together, the top tier first; followed ones wait", () => {
    const years = new Map([
      ["csgo:2026", yearOf([serie(1, "c"), serie(2, "s")], NOW)],
      ["lol:2026", yearOf([serie(3, "a"), serie(4, "b")], NOW)],
      ["lol:2025", yearOf([serie(5, "s")], NOW)],
    ]);
    expect(nextUp(years, new Set(), 2026).map((x) => x.id)).toEqual([2, 3, 4, 1]);
    expect(nextUp(years, new Set([3]), 2026).map((x) => x.id)).toEqual([2, 4, 1]);
    expect(nextUp(years, new Set(), 2025).map((x) => x.id)).toEqual([5]);
  });

  test("tiers C and D are read in turn: each edition once in six hours, four at most", () => {
    const ids = [6, 7, 12, 13, 18, 24, 30, 36];
    expect(lowTurn(ids, 0)).toEqual([6, 12, 18, 24]);
    expect(lowTurn(ids, 1)).toEqual([7, 13]);
    expect(lowTurn(ids, 5)).toEqual([]);
  });
});

describe("the allowance", () => {
  test("it counts every request and lets none past its limit", async () => {
    const allowance = new Allowance(2);
    await allowance.take();
    await allowance.take();
    expect(allowance.spent).toBe(2);
    await expect(allowance.take()).rejects.toThrow(/spent/);
  });

  test("it stops when PandaScore says the hour is nearly used up", async () => {
    const allowance = new Allowance(100, 0, 250);
    await allowance.take();
    allowance.remaining = 250;
    await expect(allowance.take()).rejects.toThrow(/spent/);
  });
});

/** PandaScore as the history sees it: a few editions in 2026 and 2025, nothing before. */
function pandascore(asked: string[], refuse?: number) {
  const listed: Record<string, ReturnType<typeof serie>[]> = {
    "csgo:2026": [serie(1, "c"), serie(2, "s"), serie(3, "a")],
    "lol:2026": [serie(4, "b")],
    "csgo:2025": [serie(5, "s")],
  };
  return vi.fn(async (url: string) => {
    asked.push(url);
    const path = new URL(url).pathname;
    const year = new URL(url).searchParams.get("filter[year]");
    const game = path.split("/")[1];
    if (path.endsWith("/series/past")) return Response.json(listed[`${game}:${year}`] ?? []);
    const id = Number(path.split("/")[2]);
    if (id === refuse) return new Response("", { status: 429 });
    if (path.endsWith("/tournaments"))
      return Response.json([
        {
          id: 100 + id,
          name: "Main",
          tier: "s",
          begin_at: "2026-03-01T10:00:00Z",
          end_at: "2026-03-05T10:00:00Z",
          has_bracket: false,
          league: { id: 1, name: `League ${id}` },
          serie: { id, full_name: "2026", begin_at: "2026-03-01T10:00:00Z" },
        },
      ]);
    if (path.endsWith("/rosters")) return Response.json({ rosters: [] });
    return Response.json([]);
  });
}

/** The editions read, in order, from what was asked. */
const read = (asked: string[]) =>
  asked.flatMap((url) => {
    const m = /\/series\/(\d+)\/tournaments/.exec(url);
    return m ? [Number(m[1])] : [];
  });

describe("the history", () => {
  test("this year first, the top tier first, every game together; then the year before", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.stubEnv("PANDASCORE_TOKEN", "test");
    const asked: string[] = [];
    vi.stubGlobal("fetch", pandascore(asked));
    const t = await live();
    await settle(t.action(internal.pandascore.history, {}));
    expect(read(asked)).toEqual([2, 3, 4, 1, 5]);
    const events = await t.run((ctx) => ctx.db.query("tournaments").collect());
    expect(events.map((e) => e.key).sort()).toEqual(
      [1, 2, 3, 4, 5].map((id) => `ps-serie-${id}`).sort(),
    );
    // Nothing is listed for 2024: the history reaches no further back, and asks no more.
    expect(asked.some((url) => url.includes("filter[year]=2023"))).toBe(false);
  });

  test("an edition read once is never read again, and one the sync follows waits", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.stubEnv("PANDASCORE_TOKEN", "test");
    const asked: string[] = [];
    vi.stubGlobal("fetch", pandascore(asked));
    const t = await live();
    await t.mutation(internal.ingest.put, { digest: { key: "history:3", hash: "read" } });
    await t.mutation(internal.ingest.put, { digest: { key: "followed:lol", hash: "4" } });
    await settle(t.action(internal.pandascore.history, {}));
    expect(read(asked)).toEqual([2, 1, 5]);
    asked.length = 0;
    await settle(t.action(internal.pandascore.history, {}));
    expect(read(asked)).toEqual([]);
    // A day on, this year's list is made afresh; what was read stays read.
    vi.setSystemTime(NOW + 2 * DAY);
    await settle(t.action(internal.pandascore.history, {}));
    expect(read(asked)).toEqual([]);
    expect(asked.some((url) => url.includes("filter[year]=2026"))).toBe(true);
  });

  test("a run spends no more than it is given, and stops at a refusal", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.stubEnv("PANDASCORE_TOKEN", "test");
    const asked: string[] = [];
    vi.stubGlobal("fetch", pandascore(asked));
    const t = await live();
    // Six lists (two games' 2026, and the empty ones of the other four), then room for one
    // edition.
    await settle(t.action(internal.pandascore.history, { budget: 11 }));
    expect(asked.length).toBeLessThanOrEqual(11);
    expect(read(asked)).toEqual([2]);

    const refused: string[] = [];
    vi.stubGlobal("fetch", pandascore(refused, 3));
    await settle(t.action(internal.pandascore.history, {}));
    expect(read(refused)).toEqual([3]);
    const state = await t.query(internal.pandascore.historyState, {});
    expect(JSON.parse(state.years["csgo:2026"]!).items.map((x: number[]) => x[0])).toEqual([3, 1]);
  });
});

const tournament = (id: string, end: string, tier: "S" | "C", participantIds: string[]) => ({
  id,
  discipline: "cs2" as const,
  name: `Event ${id}`,
  short: id,
  tier,
  organizer: "",
  location: null,
  start: end,
  end,
  participantIds,
  stages: [
    {
      id: `${id}-s`,
      name: "Main",
      format: "rounds" as const,
      start: end,
      end,
      explainer: "",
      rounds: [],
    },
  ],
  provenance: { source: "test", checkedAt: "2026-11-28T00:00:00Z" },
});

const team = (id: string, name: string) => ({
  kind: "team" as const,
  id,
  discipline: "cs2" as const,
  name,
  short: name.slice(0, 3).toUpperCase(),
  region: "",
});

const player = (id: string) => ({
  kind: "player" as const,
  id,
  discipline: "cs2" as const,
  handle: id,
  country: "",
});

/** A store with a recent event, one of tier C, and one long over, each with its own team. */
async function windowed() {
  const t = await live();
  await t.mutation(internal.ingest.put, {
    tournament: tournament("now", "2026-11-20", "S", ["a"]),
  });
  await t.mutation(internal.ingest.put, {
    tournament: tournament("low", "2026-11-21", "C", ["c"]),
  });
  await t.mutation(internal.ingest.put, {
    tournament: tournament("old", "2019-05-01", "S", ["b"]),
  });
  await t.mutation(internal.ingest.put, {
    competitors: [
      team("a", "Alpha"),
      team("b", "Old Guard Esports"),
      team("c", "Charlie"),
      player("p0"),
      player("p1"),
      player("p2"),
    ],
    stints: [
      { id: "a-p1", playerId: "p1", teamId: "a", role: "" },
      { id: "a-p0", playerId: "p0", teamId: "a", role: "", to: "2025-01-01" },
      { id: "b-p2", playerId: "p2", teamId: "b", role: "", to: "2019-05-01" },
    ],
  });
  return t;
}

describe("what every screen reads at once", () => {
  test("only the top tiers' recent events, their teams and those teams' players now", async () => {
    const t = await windowed();
    const frame = await t.query(api.world.frame, { since: "2026-10-01" });
    expect(frame.tournaments.map((x) => x.id)).toEqual(["now"]);
    expect(frame.competitors.map((c) => c.id).sort()).toEqual(["a", "p1"]);
    expect(frame.stints.map((s) => s.id)).toEqual(["a-p1"]);
  });

  test("a team long gone is read by its page, with its stints and players", async () => {
    const t = await windowed();
    const old = await t.query(api.world.archive, { tournaments: ["old"], competitors: ["b"] });
    expect(old.tournaments.map((x) => x.id)).toEqual(["old"]);
    expect(old.competitors.map((c) => c.id).sort()).toEqual(["b"]);
    expect(old.stints?.map((s) => s.id)).toEqual(["b-p2"]);
    // And a player's page reads their teams.
    const p2 = await t.query(api.world.archive, { tournaments: [], competitors: ["p2"] });
    expect(p2.stints?.map((s) => s.id)).toEqual(["b-p2"]);
  });

  test("the matches of tier C are kept, and left out of the lists", async () => {
    const t = await windowed();
    const match = (id: string, tournamentId: string) => ({
      id,
      tournamentId,
      stageId: `${tournamentId}-s`,
      roundId: "",
      scheduledAt: "2026-11-20T12:00:00Z",
      bestOf: 1,
      status: "finished" as const,
      sides: [{ competitorId: "a" }, { competitorId: "c" }],
      games: [],
    });
    await t.mutation(internal.ingest.put, { matches: [match("m1", "now")] });
    await t.mutation(internal.ingest.put, { matches: [match("m2", "low")], minor: true });
    const settled = await t.query(api.world.settled, { since: Date.UTC(2026, 9, 1) });
    expect(settled.map((m) => m.id)).toEqual(["m1"]);
    expect((await t.query(api.world.detail, { ids: ["m2"] })).map((m) => m.id)).toEqual(["m2"]);
  });

  test("search finds a team and an event no screen has", async () => {
    const t = await windowed();
    const found = await t.query(api.world.search, { text: "old guard" });
    expect(found.competitors.map((c) => c.id)).toEqual(["b"]);
    const events = await t.query(api.world.search, { text: "event old" });
    expect(events.tournaments.map((x) => x.id)).toContain("old");
  });
});

describe("the breadth of chess", () => {
  const tour = (id: string, tier?: number, dates = [NOW - 3 * DAY, NOW - DAY]) => ({
    tour: { id, name: id, url: "", tier, dates },
  });

  test("tier 3 and up, what is over first, none the hourly look follows", () => {
    const listing = {
      active: [tour("top", 5), tour("open", 3), tour("club")],
      past: {
        currentPageResults: [
          tour("done", 3),
          tour("known", 4),
          tour("engines", 3, [NOW - 900 * DAY, NOW]),
          tour("best", 4),
        ],
      },
    };
    const picks = breadthPicks(listing, { "tour:known": "whole" }, NOW);
    expect(picks).toEqual([
      { id: "best", over: true, lower: false },
      { id: "done", over: true, lower: true },
      { id: "open", over: false, lower: true },
    ]);
    // An event under way is read again only half a day later.
    const later = breadthPicks(listing, { "breadth:open": String(NOW - DAY / 4) }, NOW);
    expect(later.map((p) => p.id)).not.toContain("open");
  });
});
