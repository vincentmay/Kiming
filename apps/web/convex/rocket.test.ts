/// <reference types="vite/client" />
import type { Match, Tournament } from "@bearing/domain";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const NOW = Date.parse("2026-11-21T17:00:00Z");
const T0 = Date.parse("2026-11-21T15:00:00Z") / 1000;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** A store on real data, as the jobs need. */
async function live() {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: NOW, generation: 1, loading: false });
  });
  return t;
}

/** Run an action whose requests wait their turn, with the clock moved on for it. */
async function settle<T>(run: Promise<T>): Promise<T> {
  let done = false;
  void run.finally(() => (done = true)).catch(() => undefined);
  while (!done) await vi.advanceTimersByTimeAsync(1000);
  return run;
}

// ---- start.gg ----

const KC = { id: 501, name: "Karmine Corp" };
const R1 = { id: 502, name: "Rule One" };
const slot = (entrant: { id: number; name: string }, score: number) => ({
  entrant,
  standing: { stats: { score: { value: score } } },
});
const tournament = {
  id: 801,
  name: "RLCS 2027 - Open 1 - Europe",
  slug: "tournament/rlcs-2027-open-1-europe",
  startAt: T0,
  endAt: T0 + 2 * 86400,
  isOnline: true,
};
/** One finished best-of-five, as start.gg answers for an event's sets. */
const event = {
  id: 1201,
  name: "Open Qualifier",
  slug: "tournament/rlcs-2027-open-1-europe/event/open-qualifier",
  startAt: T0,
  state: "ACTIVE",
  numEntrants: 2,
  tournament,
  phases: [{ id: 10, name: "Main Bracket", phaseOrder: 1, bracketType: "SINGLE_ELIMINATION" }],
  sets: {
    pageInfo: { total: 1, totalPages: 1 },
    nodes: [
      {
        id: 9001,
        state: 3,
        round: 1,
        fullRoundText: "Final",
        startAt: T0,
        startedAt: T0 + 60,
        completedAt: T0 + 2400,
        winnerId: 501,
        totalGames: 5,
        phaseGroup: { id: 70, phase: { id: 10 } },
        slots: [slot(KC, 3), slot(R1, 1)],
        games: [
          { orderNum: 1, winnerId: 501, entrant1Score: 3, entrant2Score: 1 },
          { orderNum: 2, winnerId: 502, entrant1Score: 0, entrant2Score: 2 },
          { orderNum: 3, winnerId: 501, entrant1Score: 2, entrant2Score: 1 },
          { orderNum: 4, winnerId: 501, entrant1Score: 5, entrant2Score: 4 },
        ],
      },
    ],
  },
};

/** start.gg as the tests see it: one tournament with one event, and every request counted. */
function startgg() {
  const asked: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: { body: string }) => {
      const { query, variables } = JSON.parse(init.body) as {
        query: string;
        variables: { id?: number };
      };
      asked.push(query.includes("tournaments(") ? "tournaments" : `sets:${variables.id}`);
      if (query.includes("tournaments("))
        return Response.json({
          data: {
            tournaments: {
              pageInfo: { totalPages: 1 },
              nodes: [{ ...tournament, events: [{ ...event, numEntrants: 2 }] }],
            },
          },
        });
      return Response.json({ data: { event: variables.id === 1201 ? event : null } });
    }),
  );
  return asked;
}

const rl = (id: string, name: string, short: string) => ({
  kind: "team" as const,
  id,
  discipline: "rocket-league" as const,
  name,
  short,
  region: "",
});

/** PandaScore's copy of the same event, Rule One named first; the last game's goals known. */
const theirs: Match = {
  id: "ps-match-77",
  tournamentId: "ps-serie-9",
  stageId: "ps-stage-1",
  roundId: "ps-stage-1-r1",
  scheduledAt: "2026-11-21T15:00:00Z",
  bestOf: 5,
  status: "finished",
  sides: [{ competitorId: "ps-team-r1" }, { competitorId: "ps-team-kc" }],
  games: [
    { label: "Game 1", status: "finished", winner: 1 },
    { label: "Game 2", status: "finished", winner: 0 },
    { label: "Game 3", status: "finished", winner: 1 },
    { label: "Game 4", status: "finished", winner: 1, scores: [3, 4] },
  ],
};
const pandaEvent: Tournament = {
  id: "ps-serie-9",
  discipline: "rocket-league",
  name: "RLCS Open 1 Europe 2027",
  short: "RLCS",
  tier: "B",
  organizer: "",
  location: null,
  start: "2026-11-21",
  end: "2026-11-22",
  participantIds: ["ps-team-r1", "ps-team-kc"],
  stages: [
    {
      id: "ps-stage-1",
      name: "Playoffs",
      format: "single-elim",
      start: "2026-11-21",
      end: "2026-11-22",
      explainer: "",
      rounds: [{ id: "ps-stage-1-r1", name: "Final", short: "F", matchIds: ["ps-match-77"] }],
    },
  ],
  provenance: { source: "PandaScore", checkedAt: "2026-11-21T12:00:00Z" },
};

async function withPanda() {
  const t = await live();
  await t.mutation(internal.ingest.put, {
    tournament: pandaEvent,
    competitors: [rl("ps-team-r1", "Rule One", "R1"), rl("ps-team-kc", "Karmine Corp", "KC")],
    matches: [theirs],
  });
  return t;
}

const matchOf = (t: Awaited<ReturnType<typeof live>>, key: string) =>
  t.run(async (ctx) => {
    const row = await ctx.db
      .query("matches")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first();
    return row?.doc;
  });

describe("start.gg", () => {
  test("nothing is asked without a token", async () => {
    const asked = startgg();
    const t = await live();
    await t.action(internal.startgg.daily, {});
    expect(asked).toEqual([]);
  });

  test("an event Kiming has gets the goals of its games, and is not made a second time", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.stubEnv("STARTGG_TOKEN", "test");
    startgg();
    const t = await withPanda();
    await settle(t.action(internal.startgg.daily, {}));
    const doc = (await matchOf(t, "ps-match-77"))!;
    expect(doc.games.map((g) => g.scores)).toEqual([
      [1, 3],
      [2, 0],
      [1, 2],
      [3, 4],
    ]);
    expect(doc.also).toEqual(["start.gg"]);
    expect(await matchOf(t, "sgg-set-9001")).toBeFalsy();
    const [watch] = await t.query(internal.startgg.state, {});
    expect(watch).toMatchObject({ id: 1201, mode: "fill", keys: ["ps-serie-9"] });
  });

  test("the same goals a second time are not handed over again", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.stubEnv("STARTGG_TOKEN", "test");
    const asked = startgg();
    const t = await withPanda();
    await settle(t.action(internal.startgg.daily, {}));
    // Something else changes the match; were the goals handed over again, they would be back.
    await t.run(async (ctx) => {
      const row = await ctx.db
        .query("matches")
        .withIndex("by_key", (q) => q.eq("key", "ps-match-77"))
        .first();
      const games = row!.doc.games.map((g, i) => (i ? g : { ...g, scores: undefined }));
      await ctx.db.patch("matches", row!._id, { doc: { ...row!.doc, games } });
    });
    asked.length = 0;
    vi.setSystemTime(NOW + 60 * 60_000);
    await settle(t.action(internal.startgg.daily, {}));
    expect(asked).toContain("sets:1201");
    expect((await matchOf(t, "ps-match-77"))!.games[0]!.scores).toBeUndefined();
  });

  test("an event only start.gg has is made from it, and not written again unchanged", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.stubEnv("STARTGG_TOKEN", "test");
    startgg();
    const t = await live();
    await settle(t.action(internal.startgg.daily, {}));
    const made = (await matchOf(t, "sgg-set-9001"))!;
    expect(made.sides.map((s) => s.competitorId)).toEqual([
      "sgg-team-karminecorp",
      "sgg-team-ruleone",
    ]);
    expect(made.games.map((g) => g.scores)).toEqual([
      [3, 1],
      [0, 2],
      [2, 1],
      [5, 4],
    ]);
    const event = () =>
      t.run(async (ctx) =>
        ctx.db
          .query("tournaments")
          .withIndex("by_key", (q) => q.eq("key", "sgg-event-1201"))
          .first(),
      );
    const first = await event();
    expect(first?.doc.provenance.source).toBe("start.gg");
    expect(first?.minor).toBeUndefined();
    // A mark only this test leaves on the match: a match handed over again would lose it.
    await t.run(async (ctx) => {
      const row = await ctx.db
        .query("matches")
        .withIndex("by_key", (q) => q.eq("key", "sgg-set-9001"))
        .first();
      await ctx.db.patch("matches", row!._id, {
        doc: { ...row!.doc, stream: { label: "Twitch", url: "https://twitch.tv/x" } },
      });
    });
    vi.setSystemTime(NOW + 60 * 60_000);
    await settle(t.action(internal.startgg.daily, {}));
    expect((await matchOf(t, "sgg-set-9001"))!.stream?.label).toBe("Twitch");
    // Its checking time alone is no reason to write the event.
    expect((await event())!.doc.provenance.checkedAt).toBe(first!.doc.provenance.checkedAt);
  });

  test("the goals mutation writes a match once, and nothing when it is already so", async () => {
    const t = await withPanda();
    const fills = [{ key: "ps-match-77", games: [{ index: 0, winner: 1, scores: [1, 3] }] }];
    const digest = { key: "sgg:1201:fill", hash: "a" };
    expect(await t.mutation(internal.startgg.scores, { fills, digest })).toBe(1);
    expect(await t.mutation(internal.startgg.scores, { fills, digest })).toBe(0);
    // A game Kiming has won by the other side is left alone.
    const wrong = [{ key: "ps-match-77", games: [{ index: 1, winner: 1, scores: [1, 3] }] }];
    expect(await t.mutation(internal.startgg.scores, { fills: wrong, digest })).toBe(0);
  });
});

// ---- ballchasing.com ----

const player = (name: string, goals: number, score: number) => ({
  name,
  stats: {
    core: { goals, assists: 1, saves: 2, shots: 3, score },
    boost: { bpm: 400.4 },
    demo: { inflicted: 1, taken: 0 },
  },
});

/** ballchasing as the tests see it: one series' group, two replays, and every request counted. */
function ballchasing() {
  const asked: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const { pathname, searchParams } = new URL(url);
      asked.push(pathname);
      if (pathname === "/api/groups")
        return Response.json({ list: [{ id: "g-1", name: "R1 vs KC" }] });
      if (pathname === "/api/replays" && searchParams.get("group") === "g-1")
        return Response.json({
          list: [
            {
              id: "r-1",
              date: "2026-11-21T15:02:00Z",
              blue: { name: "RULE ONE", goals: 1 },
              orange: { name: "KARMINE CORP", goals: 3 },
            },
            {
              id: "r-2",
              date: "2026-11-21T15:12:00Z",
              blue: { name: "RULE ONE", goals: 2 },
              orange: { name: "KARMINE CORP" },
            },
          ],
        });
      const id = pathname.split("/").at(-1);
      const kc = { name: "KARMINE CORP", players: [player("Vatira", id === "r-1" ? 3 : 0, 500)] };
      const r1 = { name: "RULE ONE", players: [player("Rw9", id === "r-1" ? 1 : 2, 400)] };
      return Response.json({
        id,
        status: "ok",
        blue: { ...r1, stats: { core: { goals: id === "r-1" ? 1 : 2 } } },
        orange: { ...kc, stats: { core: { goals: id === "r-1" ? 3 : 0 } } },
      });
    }),
  );
  return asked;
}

/** A finished best-of-three of PandaScore's, of an event of tier B, without lines. */
async function withSeries() {
  const t = await live();
  const series: Match = {
    ...theirs,
    bestOf: 3,
    games: [
      { label: "Game 1", status: "finished", winner: 1 },
      { label: "Game 2", status: "finished", winner: 0 },
    ],
  };
  await t.mutation(internal.ingest.put, {
    tournament: pandaEvent,
    competitors: [
      rl("ps-team-r1", "Rule One", "R1"),
      rl("ps-team-kc", "Karmine Corp", "KC"),
      {
        kind: "player",
        id: "ps-player-1",
        discipline: "rocket-league",
        handle: "Vatira",
        country: "FR",
      },
    ],
    stints: [{ id: "s-1", playerId: "ps-player-1", teamId: "ps-team-kc", role: "" }],
    matches: [series],
  });
  return t;
}

describe("ballchasing.com", () => {
  test("nothing is asked without a key", async () => {
    const asked = ballchasing();
    const t = await withSeries();
    await t.action(internal.ballchasing.enrich, {});
    expect(asked).toEqual([]);
  });

  test("a series gets every player's line, and is not looked for again", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.stubEnv("BALLCHASING_KEY", "test");
    const asked = ballchasing();
    const t = await withSeries();
    await settle(t.action(internal.ballchasing.enrich, {}));
    const doc = (await matchOf(t, "ps-match-77"))!;
    expect(doc.also).toEqual(["ballchasing.com"]);
    expect(doc.games.map((g) => g.scores)).toEqual([
      [1, 3],
      [2, 0],
    ]);
    expect(doc.games[0]!.lines).toEqual([
      {
        playerId: "",
        handle: "Rw9",
        side: 0,
        kills: 1,
        deaths: 0,
        assists: 1,
        goals: 1,
        saves: 2,
        shots: 3,
        score: 400,
        boost: 400,
      },
      {
        playerId: "ps-player-1",
        handle: "Vatira",
        side: 1,
        kills: 1,
        deaths: 0,
        assists: 1,
        goals: 3,
        saves: 2,
        shots: 3,
        score: 500,
        boost: 400,
      },
    ]);
    // One search, one list of replays, two replays.
    expect(asked).toEqual(["/api/groups", "/api/replays", "/api/replays/r-1", "/api/replays/r-2"]);
    asked.length = 0;
    vi.setSystemTime(NOW + 12 * 60 * 60_000);
    await settle(t.action(internal.ballchasing.enrich, {}));
    expect(asked).toEqual([]);
  });

  test("the lines are written once, and nothing when they are already there", async () => {
    const t = await withSeries();
    const games = [
      {
        index: 0,
        winner: 1,
        scores: [1, 3],
        clock: 300,
        lines: [
          { playerId: "", handle: "Rw9", side: 0, kills: 0, deaths: 0, assists: 0, goals: 1 },
        ],
      },
    ];
    expect(await t.mutation(internal.ballchasing.apply, { key: "ps-match-77", games })).toBe(true);
    expect(await t.mutation(internal.ballchasing.apply, { key: "ps-match-77", games })).toBe(false);
  });

  test("a series whose group is not found is looked for again later, a few times at most", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.stubEnv("BALLCHASING_KEY", "test");
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(new URL(url).pathname);
        return Response.json({ list: [] });
      }),
    );
    const t = await withSeries();
    await settle(t.action(internal.ballchasing.enrich, {}));
    // Each of the first three names searched for.
    expect(asked).toHaveLength(3);
    asked.length = 0;
    // Too soon: not asked again.
    vi.setSystemTime(NOW + 60 * 60_000);
    await settle(t.action(internal.ballchasing.enrich, {}));
    expect(asked).toEqual([]);
    for (let run = 1; run <= 5; run++) {
      vi.setSystemTime(NOW + run * 7 * 60 * 60_000);
      await settle(t.action(internal.ballchasing.enrich, {}));
    }
    // Four looks in all, then it is given up.
    expect(asked).toHaveLength(9);
  });
});

describe("a Rocket League match ending", () => {
  test("books each job once, however many matches end", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const t = await live();
    await t.mutation(internal.rocket.ended, {});
    await t.mutation(internal.rocket.ended, {});
    const booked = await t.run(async (ctx) =>
      ctx.db.system.query("_scheduled_functions").collect(),
    );
    expect(booked.map((f) => f.name).sort()).toEqual(["ballchasing:enrich", "startgg:fill"]);
  });
});
