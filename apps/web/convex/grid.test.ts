/// <reference types="vite/client" />
import { CENTRAL, STATE } from "@bearing/domain/grid";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const NOW = Date.UTC(2026, 10, 28, 13, 10);
const HOUR = 60 * 60 * 1000;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** Run an action whose requests wait a breath apart, with the clock moved on for it. */
async function settle<T>(run: Promise<T>): Promise<T> {
  let done = false;
  void run.finally(() => (done = true)).catch(() => undefined);
  while (!done) await vi.advanceTimersByTimeAsync(1000);
  return run;
}

const team = (id: string, name: string, short: string) => ({
  kind: "team" as const,
  id,
  discipline: "lol" as const,
  name,
  short,
  region: "KR",
});

/** A finished Bo3 of the LCK, as the store has it from PandaScore: Gen.G beat Hanwha Life 2-0. */
const MATCH = {
  id: "ps-match-1",
  tournamentId: "ps-serie-9",
  stageId: "ps-stage-9",
  roundId: "",
  scheduledAt: new Date(NOW - 5 * HOUR).toISOString().replace(".000Z", "Z"),
  bestOf: 3,
  status: "finished" as const,
  sides: [{ competitorId: "ps-team-gen" }, { competitorId: "ps-team-hle" }],
  games: [
    { label: "Game 1", status: "finished" as const, winner: 0 },
    { label: "Game 2", status: "finished" as const, winner: 0 },
  ],
};

/** GRID's series: that match, named the other way round, and one the store does not have. */
function page(start = MATCH.scheduledAt) {
  const node = (id: string, at: string, teams: [string, string, string][]) => ({
    node: {
      id,
      startTimeScheduled: at,
      format: { name: "best-of-3", nameShortened: "Bo3" },
      tournament: { id: "828471", name: "LCK Cup 2027", nameShortened: "LCK Cup" },
      teams: teams.map(([tid, name, short]) => ({
        baseInfo: { id: tid, name, nameShortened: short, logoUrl: "" },
      })),
    },
  });
  return {
    data: {
      allSeries: {
        totalCount: 2,
        pageInfo: { hasNextPage: false, endCursor: "x" },
        edges: [
          node("100", start, [
            ["47557", "Hanwha Life Esports", "HLE"],
            ["47494", "Gen.G Esports", "GEN"],
          ]),
          node("101", new Date(NOW + 20 * HOUR).toISOString(), [
            ["47351", "T1", "T1"],
            ["47379", "Dplus KIA", "DK"],
          ]),
        ],
      },
    },
  };
}

const side = (id: string, colour: string, won: boolean, kills: number) => ({
  id,
  name: id,
  side: colour,
  won,
  kills,
  netWorth: 50000 + kills * 1000,
  objectives: [{ id: "destroyTower", type: "destroyTower", completionCount: won ? 9 : 2 }],
  players: [],
});

const STATE_ANSWER = {
  data: {
    seriesState: {
      id: "100",
      valid: true,
      started: true,
      finished: true,
      teams: [
        { id: "47557", won: false, score: 0 },
        { id: "47494", won: true, score: 2 },
      ],
      games: [1, 2].map((n) => ({
        sequenceNumber: n,
        started: true,
        finished: true,
        duration: "PT30M",
        teams: [side("47557", "blue", false, 6), side("47494", "red", true, 15)],
        draftActions: [],
      })),
    },
  },
};

/** GRID, Data Dragon, and a count of what each was asked. */
function sources(start?: string) {
  const asked = { central: 0, state: 0, other: 0 };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url === CENTRAL) {
      asked.central++;
      expect(new Headers(init?.headers).get("x-api-key")).toBe("test");
      return Response.json(page(start));
    }
    if (url === STATE) {
      asked.state++;
      return Response.json(STATE_ANSWER);
    }
    asked.other++;
    if (url.endsWith("versions.json")) return Response.json(["16.23.1"]);
    return Response.json({ data: {} });
  });
  return asked;
}

/** A store on real data with the match, its two teams, and its event. */
async function store() {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubEnv("GRID_API_KEY", "test");
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: NOW, generation: 1, loading: false });
  });
  await t.mutation(internal.ingest.put, {
    competitors: [
      team("ps-team-gen", "Gen.G", "GEN"),
      team("ps-team-hle", "Hanwha Life Esports", "HLE"),
      // Gen.G of another game, at the same time: not the one GRID means.
      { ...team("ps-team-gen-cs", "Gen.G", "GEN"), discipline: "cs2" as const },
    ],
    matches: [MATCH],
  });
  return t;
}

/** What every screen reads, and the edge snapshot is made from. */
const screens = (t: Awaited<ReturnType<typeof store>>) =>
  t.run(async (ctx) => ({
    matches: await ctx.db.query("matches").collect(),
    tournaments: await ctx.db.query("tournaments").collect(),
    competitors: await ctx.db.query("competitors").collect(),
  }));

const digest = (t: Awaited<ReturnType<typeof store>>, key: string) =>
  t.run(
    async (ctx) =>
      (
        await ctx.db
          .query("digests")
          .withIndex("by_key", (q) => q.eq("key", key))
          .first()
      )?.hash,
  );

describe("GRID's hourly sync", () => {
  test("matches a series to the store's match, reads it once it is over, and touches no screen", async () => {
    const t = await store();
    const asked = sources();
    const before = await screens(t);

    const first = await settle(t.action(internal.grid.sync, {}));
    expect(first).toEqual({ asked: 2, changed: 2, settled: 1 });
    expect(asked.central).toBe(1);
    expect(asked.state).toBe(1);

    const row = await t.run((ctx) => ctx.db.query("official").first());
    expect(row).toMatchObject({
      key: "ps-match-1",
      series: "100",
      event: "ps-serie-9",
      // Gen.G first, as the store has it, though GRID named Hanwha Life first.
      teams: ["47494", "47557"],
      status: "finished",
      score: [2, 0],
      done: true,
    });
    expect(row?.games?.map((g) => [g.winner, g.firstSide, g.scores])).toEqual([
      [0, 1, [15, 6]],
      [0, 1, [15, 6]],
    ]);
    expect(await digest(t, "grid-team:47494")).toBe("ps-team-gen");
    expect(await digest(t, "grid-event:828471")).toBe("ps-serie-9");
    // The series the store has no match for is marked to be tried again later.
    expect(await digest(t, "grid:101")).toMatch(/^miss:/);

    // Nothing the screens read was written: the edge snapshot is not woken.
    expect(await screens(t)).toEqual(before);

    // The page about the match is given GRID's record; the event's page, without the inside.
    const shown = await t.query(api.grid.match, { id: "ps-match-1" });
    expect(shown?.games).toHaveLength(2);
    const listed = await t.query(api.grid.event, { id: "ps-serie-9" });
    expect(listed.map((r) => r.key)).toEqual(["ps-match-1"]);
  });

  test("the next hour, nothing that has not changed is handed over or asked again", async () => {
    const t = await store();
    const asked = sources();
    await settle(t.action(internal.grid.sync, {}));
    const official = await t.run((ctx) => ctx.db.query("official").collect());
    const digests = await t.run((ctx) => ctx.db.query("digests").collect());

    vi.setSystemTime(NOW + HOUR);
    const again = await settle(t.action(internal.grid.sync, {}));
    expect(again).toEqual({ asked: 1, changed: 0, settled: 0 });
    expect(asked).toMatchObject({ central: 2, state: 1 });
    expect(await t.run((ctx) => ctx.db.query("official").collect())).toEqual(official);
    expect(await t.run((ctx) => ctx.db.query("digests").collect())).toEqual(digests);

    // Six hours on, the series without a match is looked for again; still none.
    vi.setSystemTime(NOW + 7 * HOUR);
    const later = await settle(t.action(internal.grid.sync, {}));
    expect(later.changed).toBe(1);
    expect(asked.state).toBe(1);
  });

  test("a series GRID moves has its time brought up to date, and the match is left alone", async () => {
    const t = await store();
    sources();
    await settle(t.action(internal.grid.sync, {}));
    const before = await screens(t);

    const moved = new Date(NOW - 4 * HOUR).toISOString().replace(".000Z", "Z");
    sources(moved);
    vi.setSystemTime(NOW + HOUR);
    const run = await settle(t.action(internal.grid.sync, {}));
    expect(run.changed).toBe(1);
    const row = await t.run((ctx) => ctx.db.query("official").first());
    expect(row?.scheduledAt).toBe(moved);
    expect(await screens(t)).toEqual(before);
  });

  test("without a key, nothing is asked", async () => {
    const t = await store();
    vi.stubEnv("GRID_API_KEY", "");
    const asked = sources();
    expect(await settle(t.action(internal.grid.sync, {}))).toEqual({
      asked: 0,
      changed: 0,
      settled: 0,
    });
    expect(asked).toEqual({ central: 0, state: 0, other: 0 });
  });
});
