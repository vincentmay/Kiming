/// <reference types="vite/client" />
import type { LichessRound } from "@bearing/domain/lichess";
import type { Match, Tournament } from "@bearing/domain";
import { convexTest } from "convex-test";
import { describe, expect, test } from "vite-plus/test";
import { internal } from "./_generated/api";
import { insertShown } from "./lib/store/changes";
import { droppedGames } from "./lib/chess/dropped";
import { minorNext, minorPicks, minorRounds } from "./lib/chess/picks";
import { nextChanged } from "./lib/chess/hand";
import schema from "./schema";

/**
 * Games an organiser set up anew under other names (1. Bundesliga Austria, 2026-11-29: 19
 * boards "live" for 33 hours under names Lichess no longer answered), and the lower tiers'
 * rounds while they are played.
 */

const modules = import.meta.glob("./**/*.ts");
const START = Date.parse("2026-11-29T09:00:00Z");

async function live() {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: START, generation: 1, loading: false });
  });
  return t;
}

function game(
  id: string,
  white: string,
  black: string,
  status: Match["status"],
  round = "r1",
): Match {
  return {
    id: `lichess-${id}`,
    tournamentId: "lichess-tour",
    stageId: "rounds",
    roundId: `lichess-${round}`,
    scheduledAt: "2026-11-29T09:00:00Z",
    bestOf: 1,
    status,
    sides: [{ competitorId: white }, { competitorId: black }],
    games: [
      {
        label: "Board 1",
        status,
        firstSide: 0,
        ...(status === "finished" && { winner: 0, scores: [1, 0] }),
      },
    ],
  };
}

function event(rounds: { id: string; ids: string[] }[]): Tournament {
  return {
    id: "lichess-tour",
    discipline: "chess",
    name: "1. Bundesliga",
    short: "1. Bundesliga",
    tier: "B",
    organizer: "",
    location: null,
    start: "2026-11-29",
    end: "2026-11-30",
    participantIds: [],
    stages: [
      {
        id: "rounds",
        name: "Rounds",
        format: "rounds",
        start: "2026-11-29",
        end: "2026-11-30",
        explainer: "",
        rounds: rounds.map((r, i) => ({
          id: `lichess-${r.id}`,
          name: `Round ${i + 1}`,
          short: `R${i + 1}`,
          matchIds: r.ids.map((id) => `lichess-${id}`),
        })),
      },
    ],
    provenance: { source: "Lichess broadcasts", checkedAt: "2026-11-29T09:00:00Z" },
  };
}

const row = (t: Awaited<ReturnType<typeof live>>, key: string) =>
  t.run(async (ctx) =>
    ctx.db
      .query("matches")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first(),
  );

describe("games an organiser set up anew", () => {
  test("a round read again without some games: replaced ones go, the rest are withdrawn", async () => {
    const t = await live();
    const first = [
      game("a1", "fide-1", "fide-2", "live"),
      game("a2", "fide-3", "fide-4", "live"),
      game("a3", "fide-5", "fide-6", "finished"),
    ];
    await t.mutation(internal.lichess.store, {
      tournament: event([{ id: "r1", ids: ["a1", "a2", "a3"] }]),
      competitors: [],
      matches: first,
    });
    // The organiser set the round up anew: the first board under a new name, the second gone,
    // the third (over) gone as well.
    await t.mutation(internal.lichess.store, {
      tournament: event([{ id: "r1", ids: ["b1"] }]),
      competitors: [],
      matches: [game("b1", "fide-1", "fide-2", "live")],
    });
    expect(await row(t, "lichess-a1")).toBeNull();
    expect((await row(t, "lichess-b1"))?.live).toBe(true);
    const gone = await row(t, "lichess-a2");
    expect(gone?.live).toBe(false);
    expect(gone?.doc).toMatchObject({ status: "scheduled", withdrawn: true });
    expect(gone?.doc.games[0]?.status).toBe("scheduled");
    // Played before it was taken out: left as it was.
    const played = await row(t, "lichess-a3");
    expect(played?.doc.status).toBe("finished");
    expect(played?.doc.withdrawn).toBeUndefined();
  });

  test("a round the event no longer has: its games are settled the same way", async () => {
    const t = await live();
    await t.mutation(internal.lichess.store, {
      tournament: event([{ id: "r1", ids: ["a1", "a2"] }]),
      competitors: [],
      matches: [game("a1", "fide-1", "fide-2", "live"), game("a2", "fide-3", "fide-4", "live")],
    });
    // A new round in its place, with the first pair (Black and White the other way round).
    await t.mutation(internal.lichess.store, {
      tournament: event([{ id: "r9", ids: ["c1"] }]),
      competitors: [],
      matches: [game("c1", "fide-2", "fide-1", "live", "r9")],
    });
    expect(await row(t, "lichess-a1")).toBeNull();
    expect((await row(t, "lichess-a2"))?.doc.withdrawn).toBe(true);
  });

  test("a round not read on this look keeps its games", async () => {
    const t = await live();
    await t.mutation(internal.lichess.store, {
      tournament: event([
        { id: "r1", ids: ["a1"] },
        { id: "r2", ids: ["a2"] },
      ]),
      competitors: [],
      matches: [
        game("a1", "fide-1", "fide-2", "live"),
        game("a2", "fide-3", "fide-4", "live", "r2"),
      ],
    });
    await t.mutation(internal.lichess.store, {
      tournament: event([
        { id: "r1", ids: [] },
        { id: "r2", ids: ["a2"] },
      ]),
      competitors: [],
      matches: [],
    });
    expect((await row(t, "lichess-a1"))?.live).toBe(true);
  });

  test("the hourly look settles games left over from before, with no request", async () => {
    const t = await live();
    await t.mutation(internal.lichess.store, {
      tournament: event([{ id: "r1", ids: ["b1", "b2"] }]),
      competitors: [],
      matches: [game("b1", "fide-1", "fide-2", "live"), game("b2", "fide-3", "fide-4", "live")],
    });
    // Left behind by an earlier version: under way, and in no round of the event.
    await t.run(async (ctx) => {
      for (const m of [
        game("a1", "fide-1", "fide-2", "live"),
        game("a2", "fide-7", "fide-8", "live"),
      ])
        await insertShown(ctx, "matches", { key: m.id, live: true, at: START, doc: m });
    });
    expect(await t.mutation(internal.lichess.orphans, {})).toBe(2);
    expect(await row(t, "lichess-a1")).toBeNull();
    expect((await row(t, "lichess-a2"))?.doc.withdrawn).toBe(true);
    expect((await row(t, "lichess-b1"))?.live).toBe(true);
    // Nothing more to do the next hour.
    expect(await t.mutation(internal.lichess.orphans, {})).toBe(0);
  });

  test("a game nobody saw end is asked about once more, and one its round no longer has is let go", async () => {
    const t = await live();
    const one = (label: string, status: "live" | "finished", ref: string) => ({
      label,
      status,
      firstSide: 0,
      ref,
    });
    const match = (id: string, games: ReturnType<typeof one>[]): Match => ({
      ...game(id, "fide-1", "fide-2", "live"),
      stageId: "matches",
      roundId: "lichess-tour-matches",
      games,
    });
    await t.run(async (ctx) => {
      for (const m of [
        match("m1", [one("Game 1", "finished", "r1/g1"), one("Game 2", "live", "r2/g2")]),
        match("m2", [one("Game 2", "live", "r2/x")]),
      ])
        await insertShown(ctx, "matches", { key: m.id, live: true, at: START, doc: m });
    });
    const now = START + 24 * 60 * 60_000;
    const refs = [
      { key: "lichess-m1", ref: "r2/g2" },
      { key: "lichess-m2", ref: "r2/x" },
    ];
    expect(await t.query(internal.lichess.left, { now })).toEqual([
      { tour: "tour", rounds: ["r2"], refs },
    ]);
    // While a round of the event is due, the minute's look has it.
    await t.run((ctx) => ctx.db.insert("looks", { key: "lichess-tour", from: now }));
    expect(await t.query(internal.lichess.left, { now })).toEqual([]);

    await t.mutation(internal.lichess.drop, { games: refs });
    expect((await row(t, "lichess-m1"))?.doc).toMatchObject({ status: "finished" });
    expect((await row(t, "lichess-m1"))?.doc.games).toHaveLength(1);
    expect((await row(t, "lichess-m2"))?.live).toBe(false);
    expect((await row(t, "lichess-m2"))?.doc.withdrawn).toBe(true);
  });

  test("an answer without any round drops nothing", () => {
    const before = event([{ id: "r1", ids: ["a1"] }]);
    const empty = { ...before, stages: [{ ...before.stages[0]!, rounds: [] }] };
    expect(droppedGames(before, empty, empty)).toEqual([]);
    expect(droppedGames(undefined, before, before)).toEqual([]);
  });
});

describe("the lower tiers while they are played", () => {
  const HOUR = 60 * 60_000;
  const round = (id: string, extra: Partial<LichessRound>): LichessRound => ({
    id,
    name: id,
    url: `https://lichess.org/broadcast/x/${id}/${id}`,
    ...extra,
  });

  test("only tier 3 under way is looked at here", () => {
    const tour = (id: string, tier: number) => ({
      tour: { id, name: id, slug: id, tier, dates: [START, START + 2 * 24 * HOUR] },
    });
    const listing = { active: [tour("top", 5), tour("open", 3), tour("club", 2)] };
    expect(minorPicks(listing as never)).toEqual(["open"]);
  });

  test("the pairings of a round begun, the results of one just over, never an old one", () => {
    const now = START + 5 * HOUR;
    const rounds = [
      round("r1", { startsAt: START - 24 * HOUR, finished: true, finishedAt: START - 20 * HOUR }),
      round("r2", { startsAt: START, finished: true, finishedAt: now - HOUR }),
      round("r3", { startsAt: now - 10 * 60_000, ongoing: true }),
      round("r4", { startsAt: now + 4 * HOUR }),
    ];
    expect(minorRounds(rounds, () => false, now).map((r) => r.id)).toEqual(["r2", "r3"]);
    // Taken down over before: not read again.
    expect(minorRounds(rounds, (id) => id === "r2", now).map((r) => r.id)).toEqual(["r3"]);
  });

  test("looked at again forty minutes on while a round is played, at the next round otherwise", () => {
    const now = START;
    expect(minorNext([round("r1", { startsAt: now - HOUR, ongoing: true })], now)).toBe(
      now + 40 * 60_000,
    );
    expect(
      minorNext(
        [
          round("r1", { startsAt: now - 5 * HOUR, finished: true }),
          round("r2", { startsAt: now + 3 * HOUR }),
        ],
        now,
      ),
    ).toBe(now + 3 * HOUR);
    expect(minorNext([round("r1", { finished: true })], now)).toBe(0);
  });

  test("their games under way are kept out of the half-minutely look", async () => {
    const t = await live();
    await t.run(async (ctx) => {
      const m = game("m1", "fide-1", "fide-2", "live");
      await insertShown(ctx, "matches", {
        key: m.id,
        live: true,
        at: START,
        minor: true,
        doc: { ...m, tournamentId: "lichess-open" },
      });
      // Someone is looking, so the minute's job does not rest.
      await ctx.db.insert("viewers", { at: Date.now() });
    });
    expect(await t.query(internal.lichess.liveTours, {})).toEqual([]);
    await t.mutation(internal.ingest.tick, {});
    const refreshes = await t.run(async (ctx) =>
      (await ctx.db.system.query("_scheduled_functions").collect()).filter((f) =>
        f.name.includes("lichess"),
      ),
    );
    expect(refreshes).toEqual([]);
  });
});

describe("the minute's look at chess", () => {
  /** What the minute's job books for the events it finds due. */
  const booked = async (t: Awaited<ReturnType<typeof live>>) => {
    await t.run((ctx) => ctx.db.insert("viewers", { at: Date.now() }));
    await t.mutation(internal.ingest.tick, {});
    return await t.run(async (ctx) =>
      (await ctx.db.system.query("_scheduled_functions").collect())
        .filter((f) => f.name.includes("lichess"))
        .map((f) => f.args[0] as { tours: unknown[] }),
    );
  };

  test("is told the events under way and due, when they were due and how they are played", async () => {
    const t = await live();
    const due = Date.now() - 60_000;
    await t.run(async (ctx) => {
      const m = game("g1", "fide-1", "fide-2", "live");
      await insertShown(ctx, "matches", { key: m.id, live: true, at: due, doc: m });
      await ctx.db.insert("digests", { key: "lichess-tour:play", hash: "matches" });
      await ctx.db.insert("looks", { key: "lichess-next", from: due });
      await ctx.db.insert("looks", { key: "lichess-later", from: Date.now() + 3_600_000 });
    });
    expect(await booked(t)).toEqual([
      {
        tours: [
          {
            tour: "tour",
            rounds: ["r1"],
            notes: [{ key: "lichess-tour:play", hash: "matches" }],
          },
          { tour: "next", rounds: [], from: due, notes: [] },
        ],
      },
    ]);
    expect(await t.query(internal.lichess.liveTours, {})).toEqual([
      { tour: "tour", rounds: ["r1"] },
      { tour: "next", rounds: [] },
    ]);
  });

  test("waits while another chess job has the turn", async () => {
    const t = await live();
    await t.run((ctx) => ctx.db.insert("looks", { key: "lichess-next", from: Date.now() }));
    expect(await t.mutation(internal.lichess.begin, { span: 60_000 })).toBe(true);
    expect(await booked(t)).toEqual([]);
  });
});

describe("the note of when an event is next due", () => {
  const now = Date.parse("2026-12-08T18:00:00Z");

  test("is not written again while a round is being played", () => {
    // The look a minute ago said "now"; this one says "now" again, a minute later.
    expect(nextChanged(now - 60_000, now, now)).toBe(false);
  });

  test("is written when the event becomes due, moves to a later round, or is over", () => {
    expect(nextChanged(undefined, now, now)).toBe(true);
    expect(nextChanged(now + 3_600_000, now, now)).toBe(true);
    expect(nextChanged(now - 60_000, now + 3_600_000, now)).toBe(true);
    expect(nextChanged(now - 60_000, 0, now)).toBe(true);
  });

  test("is left as it is when nothing changed", () => {
    expect(nextChanged(now + 3_600_000, now + 3_600_000, now)).toBe(false);
    expect(nextChanged(undefined, 0, now)).toBe(false);
  });
});
