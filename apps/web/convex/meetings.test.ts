/// <reference types="vite/client" />
import type { Competitor, Match } from "@bearing/domain";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import { meetingsOfPage } from "./lib/pandascore/meetings";
import { WANTS_A_DAY } from "./meetings";
import { mergeMeetings } from "./lib/store/meetings";
import schema from "./schema";

/**
 * Head to head for any two sides a screen asks about, not only those meeting this week: from
 * the store first, then one request for two teams, within a budget a day.
 */

const modules = import.meta.glob("./**/*.ts");
const NOW = Date.parse("2026-11-30T12:00:00Z");

async function live() {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: NOW, generation: 1, loading: false });
  });
  return t;
}

const team = (id: string): Competitor => ({
  kind: "team",
  id,
  discipline: "cs2",
  name: id,
  short: id,
  region: "EU",
  colors: { primary: "#000000", secondary: "#ffffff" },
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("what the store holds on two sides", () => {
  test("series of two years, either way round, and a team's own latest", async () => {
    const t = await live();
    await t.run(async (ctx) => {
      await ctx.db.insert("results", {
        key: "ps-match-1",
        game: "cs2",
        at: Date.parse("2025-03-01T18:00:00Z"),
        teams: ["ps-team-1", "ps-team-2"],
        names: ["One", "Two"],
        winner: 0,
        score: [2, 1],
      });
      await ctx.db.insert("results", {
        key: "ps-match-2",
        game: "cs2",
        at: Date.parse("2026-05-01T18:00:00Z"),
        teams: ["ps-team-2", "ps-team-1"],
        names: ["Two", "One"],
        winner: 0,
        score: [2, 0],
      });
      // Someone else's.
      await ctx.db.insert("results", {
        key: "ps-match-3",
        game: "cs2",
        at: Date.parse("2026-05-02T18:00:00Z"),
        teams: ["ps-team-1", "ps-team-9"],
        names: ["One", "Nine"],
        winner: 0,
        score: [2, 0],
      });
      await ctx.db.insert("histories", {
        key: "ps-team-1",
        checkedAt: NOW,
        games: [
          {
            id: "ps-match-2",
            at: "2026-05-01T17:00:00Z",
            event: "IEM Dallas 2026",
            opponentId: "ps-team-2",
            opponent: "Two",
            score: [0, 2],
            won: false,
          },
        ],
      });
    });
    const met = await t.query(api.meetings.between, { a: "ps-team-1", b: "ps-team-2" });
    expect(met).toEqual([
      // The team's own history names the event; its time is when the series began.
      {
        id: "ps-match-2",
        at: "2026-05-01T17:00:00Z",
        event: "IEM Dallas 2026",
        score: [0, 2],
        winner: 1,
      },
      { id: "ps-match-1", at: "2025-03-01T18:00:00.000Z", event: "", score: [2, 1], winner: 0 },
    ]);
    // Asked the other way round, told from the other side.
    const turned = await t.query(api.meetings.between, { a: "ps-team-2", b: "ps-team-1" });
    expect(turned?.map((m) => [m.id, m.score, m.winner])).toEqual([
      ["ps-match-2", [2, 0], 0],
      ["ps-match-1", [1, 2], 1],
    ]);
    expect(await t.query(api.meetings.between, { a: "ps-team-1", b: "ps-team-5" })).toBeNull();
  });

  test("two chess players: every game of theirs the store has, whoever had White", async () => {
    const t = await live();
    const chess = (id: string, white: string, black: string, winner: 0 | 1 | "draw"): Match => ({
      id,
      tournamentId: "lichess-t",
      stageId: "rounds",
      roundId: "lichess-r",
      scheduledAt: `2026-0${id.slice(-1)}-01T10:00:00Z`,
      bestOf: 1,
      status: "finished",
      sides: [{ competitorId: white }, { competitorId: black }],
      games: [{ label: "Board 1", status: "finished", winner, firstSide: 0 }],
    });
    await t.run(async (ctx) => {
      for (const m of [
        chess("lichess-g1", "fide-1", "fide-2", 0),
        chess("lichess-g2", "fide-2", "fide-1", 0),
        chess("lichess-g3", "fide-1", "fide-2", "draw"),
        chess("lichess-g4", "fide-1", "fide-3", 0),
      ])
        await ctx.db.insert("matches", {
          key: m.id,
          live: false,
          at: Date.parse(m.scheduledAt),
          doc: m,
        });
    });
    const met = await t.query(api.meetings.between, { a: "fide-1", b: "fide-2" });
    expect(met?.map((m) => [m.id, m.winner, m.eventId])).toEqual([
      ["lichess-g3", undefined, "lichess-t"],
      ["lichess-g2", 1, "lichess-t"],
      ["lichess-g1", 0, "lichess-t"],
    ]);
  });

  test("a layer before another wins; a name from a later one fills a gap", () => {
    const m = (id: string, event: string, at = "2026-01-01") => ({ id, at, event, score: [1, 0] });
    expect(mergeMeetings([m("x", "")], [m("x", "Major"), m("y", "Cup", "2026-02-01")])).toEqual([
      m("y", "Cup", "2026-02-01"),
      m("x", "Major"),
    ]);
  });
});

describe("looking up two teams a screen asks about", () => {
  async function withTeams() {
    const t = await live();
    await t.run(async (ctx) => {
      for (const id of ["ps-team-1", "ps-team-2", "ps-team-3"])
        await ctx.db.insert("competitors", { key: id, doc: team(id) });
    });
    return t;
  }

  test("asked once, waits once, and only for two teams the store has", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const t = await withTeams();
    expect(await t.mutation(api.meetings.want, { a: "ps-team-1", b: "ps-team-2" })).toBe(true);
    // The same pair the other way round: already waiting.
    expect(await t.mutation(api.meetings.want, { a: "ps-team-2", b: "ps-team-1" })).toBe(false);
    expect(await t.mutation(api.meetings.want, { a: "ps-team-1", b: "ps-team-404" })).toBe(false);
    expect(await t.mutation(api.meetings.want, { a: "fide-1", b: "fide-2" })).toBe(false);
    expect(await t.query(internal.meetings.waiting, {})).toEqual(["ps-team-1|ps-team-2"]);
    // One run booked to work through what waits, however many ask.
    expect(await t.mutation(api.meetings.want, { a: "ps-team-1", b: "ps-team-3" })).toBe(true);
    const runs = await t.run(async (ctx) =>
      (await ctx.db.system.query("_scheduled_functions").collect()).filter((f) =>
        f.name.includes("drain"),
      ),
    );
    expect(runs).toHaveLength(1);
  });

  test("no more than the day's budget", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const t = await withTeams();
    await t.run(async (ctx) => {
      await ctx.db.insert("digests", { key: "h2h-day:2026-11-30", hash: String(WANTS_A_DAY) });
    });
    expect(await t.mutation(api.meetings.want, { a: "ps-team-1", b: "ps-team-2" })).toBe(false);
    // The next day, again.
    vi.setSystemTime(NOW + 24 * 60 * 60_000);
    expect(await t.mutation(api.meetings.want, { a: "ps-team-1", b: "ps-team-2" })).toBe(true);
  });

  test("one request a pair; only what is between the two is kept", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.stubEnv("PANDASCORE_TOKEN", "test-token");
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(url);
        // As if the filter had been left out: one series against someone else comes too.
        return Response.json([
          {
            id: 11,
            begin_at: "2019-06-01T12:00:00Z",
            league: { name: "ESL" },
            serie: { full_name: "Pro League Season 9" },
            opponents: [{ opponent: { id: 1 } }, { opponent: { id: 2 } }],
            results: [
              { team_id: 1, score: 1 },
              { team_id: 2, score: 2 },
            ],
            winner_id: 2,
          },
          {
            id: 12,
            begin_at: "2019-05-01T12:00:00Z",
            opponents: [{ opponent: { id: 1 } }, { opponent: { id: 7 } }],
            results: [],
            winner_id: 1,
          },
        ]);
      }),
    );
    const t = await withTeams();
    await t.mutation(api.meetings.want, { a: "ps-team-2", b: "ps-team-1" });
    // The run the ask booked.
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("/teams/1/matches?");
    expect(asked[0]).toContain("filter[opponent_id]=2");
    expect(await t.query(internal.meetings.waiting, {})).toEqual([]);
    const met = await t.query(api.meetings.between, { a: "ps-team-1", b: "ps-team-2" });
    expect(met).toEqual([
      {
        id: "ps-match-11",
        at: "2019-06-01T12:00:00Z",
        event: "ESL Pro League Season 9",
        score: [1, 2],
        winner: 1,
      },
    ]);
    // Looked up: not asked for again within the week.
    expect(await t.mutation(api.meetings.want, { a: "ps-team-1", b: "ps-team-2" })).toBe(false);
  });

  test("a page's series against others are never taken for meetings", () => {
    const page = [{ id: 5, begin_at: "2020-01-01", opponents: [{ opponent: { id: 1 } }] }];
    expect(meetingsOfPage(page, 1, 2)).toEqual([]);
  });
});
