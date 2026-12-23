/// <reference types="vite/client" />
import type { Match, Player, Tournament } from "@bearing/domain";
import {
  CHESS_LIVE_MODEL,
  CHESS_LIVE_MODEL_NAME,
  chessChance,
  coinChance,
  fideChance,
  DRIFT,
  forecastOf,
  teamChance,
} from "@bearing/domain/predict";
import type { Rated } from "@bearing/domain/rating";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import { endOf } from "./lib/ratings/forecasts";
import { mondayOf } from "./lib/ratings/walk";
import schema from "./schema";
import { DAY } from "@bearing/domain/days";

/**
 * The chances kept as matches begin and scored once they end (`forecasts.ts`): kept once and
 * never changed, kept only where the page showed one, settled once, and added up without
 * counting anything twice.
 */

const modules = import.meta.glob("./**/*.ts");
const NOW = Date.UTC(2026, 10, 30, 18);

afterEach(() => {
  vi.useRealTimers();
});

async function live() {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: NOW, generation: 1, loading: false });
  });
  return t;
}
type T = Awaited<ReturnType<typeof live>>;

const event = (discipline: Tournament["discipline"] = "cs2", tier: Tournament["tier"] = "A") =>
  ({
    id: `ev-${discipline}`,
    discipline,
    name: discipline === "chess" ? "Grand Prix Rapid" : "Cup",
    short: "Cup",
    tier,
    organizer: "",
    location: null,
    start: "2026-11-29",
    end: "2026-12-02",
    participantIds: [],
    stages: [],
    provenance: { source: "PandaScore", checkedAt: "2026-11-30T12:00:00Z" },
  }) satisfies Tournament;

/** A best of three of two teams, as PandaScore's mapping gives it. */
function series(
  status: Match["status"],
  won: (0 | 1)[] = [],
  { id = "ps-match-1", sides = ["ps-team-1", "ps-team-2"], bestOf = 3 } = {},
): Match {
  return {
    id,
    tournamentId: "ev-cs2",
    stageId: "s",
    roundId: "",
    scheduledAt: new Date(NOW).toISOString(),
    bestOf,
    status,
    sides: sides.map((competitorId) => ({ competitorId })),
    games: Array.from({ length: bestOf }, (_, i) =>
      i < won.length
        ? { label: `Map ${i + 1}`, status: "finished" as const, winner: won[i] }
        : {
            label: `Map ${i + 1}`,
            status:
              status === "live" && i === won.length ? ("live" as const) : ("scheduled" as const),
          },
    ),
  };
}

function rating(team: string, value: number, deviation = 60): Rated {
  return {
    team,
    game: "cs2",
    name: team,
    rating: value,
    deviation,
    volatility: 0,
    series: 50,
    lastPlayed: NOW - 2 * DAY,
  };
}

async function rate(t: T, ...rows: Rated[]) {
  await t.run(async (ctx) => {
    for (const r of rows) await ctx.db.insert("ratings", r);
  });
}

const kept = (t: T, key = "ps-match-1") =>
  t.run(async (ctx) =>
    ctx.db
      .query("forecasts")
      .withIndex("by_key", (q) => q.eq("key", key))
      .collect(),
  );

const weeks = (t: T) => t.run(async (ctx) => ctx.db.query("forecastWeeks").collect());

/** A finished series as PandaScore lists it for the results. */
function result(winner: number | undefined, teams = ["ps-team-1", "ps-team-2"]) {
  return {
    key: "ps-match-1",
    game: "cs2" as const,
    at: NOW + 2 * 60 * 60 * 1000,
    teams,
    names: teams,
    ...(winner !== undefined && { winner }),
    score: winner === undefined ? [1, 1] : winner === 0 ? [2, 1] : [1, 2],
  };
}

const putResult = (t: T, r: ReturnType<typeof result>) =>
  t.mutation(internal.ratings.putResults, {
    results: [r],
    digest: { key: "results:csgo", hash: String(Math.random()) },
  });

describe("keeping the chance as a match begins", () => {
  test("the chance the page showed is kept once, when the match turns live", async () => {
    const t = await live();
    await rate(t, rating("ps-team-1", 1620), rating("ps-team-2", 1500, 90));
    await t.mutation(internal.ingest.put, { tournament: event(), matches: [series("scheduled")] });
    expect(await kept(t)).toHaveLength(0);

    vi.setSystemTime(NOW + 60_000);
    await t.mutation(internal.ingest.refreshMatches, { matches: [series("live")] });
    const [row, ...more] = await kept(t);
    expect(more).toHaveLength(0);
    const shown = teamChance(
      rating("ps-team-1", 1620),
      rating("ps-team-2", 1500, 90),
      ["ps-team-1", "ps-team-2"],
      "cs2",
      undefined,
      3,
      NOW + 60_000,
    )!.forecast;
    expect(row).toMatchObject({
      game: "cs2",
      tier: "A",
      bestOf: 3,
      sides: ["ps-team-1", "ps-team-2"],
      win: shown.win,
      draw: shown.draw,
      loss: shown.loss,
      firm: shown.firm,
      keptAt: NOW + 60_000,
      inputs: [
        { rating: 1620, deviation: 60 },
        { rating: 1500, deviation: 90 },
      ],
      base: coinChance(3),
    });
    expect(row!.model).toMatch(/^strengths-/);
    expect(row!.end).toBeUndefined();
  });

  test("never changed after: not by the match going on, nor by new ratings", async () => {
    const t = await live();
    await rate(t, rating("ps-team-1", 1620), rating("ps-team-2", 1500));
    await t.mutation(internal.ingest.put, { tournament: event(), matches: [series("scheduled")] });
    await t.mutation(internal.ingest.put, { tournament: event(), matches: [series("live")] });
    const [before] = await kept(t);
    await t.run(async (ctx) => {
      for (const r of await ctx.db.query("ratings").collect())
        await ctx.db.patch("ratings", r._id, {
          rating: r.rating + (r.team === "ps-team-1" ? -300 : 300),
        });
    });
    // A map won, a turn back to "scheduled" and live again, as sources now and then do.
    await t.mutation(internal.ingest.put, { tournament: event(), matches: [series("live", [1])] });
    await t.mutation(internal.ingest.put, { tournament: event(), matches: [series("scheduled")] });
    await t.mutation(internal.ingest.put, { tournament: event(), matches: [series("live", [1])] });
    const after = await kept(t);
    expect(after).toHaveLength(1);
    expect(after[0]).toEqual(before);
  });

  test("a game whose chances passed their backtest keeps them (Valorant since Rating v2)", async () => {
    // Valorant's chances passed the gate with Kiming Rating v2 (`PREDICTED`, `gate-v2.ts`).
    const t = await live();
    await rate(
      t,
      { ...rating("ps-team-1", 1620), game: "valorant" },
      { ...rating("ps-team-2", 1500, 90), game: "valorant" },
    );
    const ev = { ...event("valorant"), id: "ev-cs2" };
    await t.mutation(internal.ingest.put, { tournament: ev, matches: [series("scheduled")] });
    await t.mutation(internal.ingest.refreshMatches, { matches: [series("live")] });
    expect(await kept(t)).toHaveLength(1);
  });

  test("nothing is kept where no chance was shown before the start", async () => {
    const t = await live();
    // First seen already under way: the page never showed a chance.
    await rate(t, rating("ps-team-1", 1620), rating("ps-team-2", 1500));
    await t.mutation(internal.ingest.put, { tournament: event(), matches: [series("live")] });
    expect(await kept(t)).toHaveLength(0);

    // Neither team rated: "too little known".
    const other = { id: "ps-match-2", sides: ["ps-team-8", "ps-team-9"] };
    await t.mutation(internal.ingest.put, {
      tournament: event(),
      matches: [series("scheduled", [], other)],
    });
    await t.mutation(internal.ingest.put, {
      tournament: event(),
      matches: [series("live", [], other)],
    });
    expect(await kept(t, "ps-match-2")).toHaveLength(0);

    // So unsure that the page says "too little known".
    const unsure = { id: "ps-match-3", sides: ["ps-team-5", "ps-team-6"] };
    await rate(t, rating("ps-team-5", 1600, 250), rating("ps-team-6", 1500, 250));
    await t.mutation(internal.ingest.put, {
      tournament: event(),
      matches: [series("scheduled", [], unsure)],
    });
    await t.mutation(internal.ingest.put, {
      tournament: event(),
      matches: [series("live", [], unsure)],
    });
    expect(await kept(t, "ps-match-3")).toHaveLength(0);

    // Trackmania is not rated.
    const cup = { ...series("scheduled", [], { id: "nadeo-1" }), tournamentId: "ev-trackmania" };
    await t.mutation(internal.ingest.put, { tournament: event("trackmania"), matches: [cup] });
    await t.mutation(internal.ingest.put, {
      tournament: event("trackmania"),
      matches: [{ ...cup, status: "live" }],
    });
    expect(await kept(t, "nadeo-1")).toHaveLength(0);
  });

  test("a team Kiming has not rated stands at its tier's middle, as on the page", async () => {
    const t = await live();
    await rate(t, rating("ps-team-1", 1620));
    await t.run(async (ctx) => {
      await ctx.db.insert("ratingGroups", {
        game: "cs2",
        key: "tier:a",
        kind: "tier",
        rating: 1480,
        deviation: 40,
        teams: 30,
        best: [],
      });
    });
    await t.mutation(internal.ingest.put, { tournament: event(), matches: [series("scheduled")] });
    await t.mutation(internal.ingest.put, { tournament: event(), matches: [series("live")] });
    const [row] = await kept(t);
    expect(row?.inputs[1]).toEqual({ rating: 1480, deviation: 174, newcomer: true });
    expect(row?.firm).toBe(false);
  });

  test("never once the result is among the ratings' results", async () => {
    const t = await live();
    await rate(t, rating("ps-team-1", 1620), rating("ps-team-2", 1500));
    await t.mutation(internal.ingest.put, { tournament: event(), matches: [series("scheduled")] });
    await putResult(t, result(0));
    await t.mutation(internal.ingest.put, { tournament: event(), matches: [series("live")] });
    expect(await kept(t)).toHaveLength(0);
  });
});

describe("settling", () => {
  async function begun() {
    const t = await live();
    await rate(t, rating("ps-team-1", 1620), rating("ps-team-2", 1500));
    await t.mutation(internal.ingest.put, { tournament: event(), matches: [series("scheduled")] });
    await t.mutation(internal.ingest.put, { tournament: event(), matches: [series("live")] });
    return t;
  }

  test("a series is scored when its result enters the results, and only once", async () => {
    const t = await begun();
    // Over on the match's row: PandaScore's series wait for the result the ratings read.
    await t.mutation(internal.ingest.put, {
      tournament: event(),
      matches: [series("finished", [0, 0])],
    });
    expect((await kept(t))[0]?.end).toBeUndefined();

    await putResult(t, result(0));
    const [row] = await kept(t);
    expect(row?.end).toBe("win");
    expect(row?.score?.logLoss).toBeCloseTo(-Math.log(row!.win), 12);
    expect(row?.baseScore).toEqual({ logLoss: Math.log(2), brier: 0.25, hit: 0.5 });
    const [week] = await weeks(t);
    expect(week).toMatchObject({ game: "cs2", week: mondayOf(NOW), n: 1, hits: 1, unscored: 0 });

    // Read again (the backfill's overlap), and even handed over as new: nothing counted twice.
    await putResult(t, result(0));
    await t.run(async (ctx) => {
      const { settleResult } = await import("./lib/ratings/forecasts");
      await settleResult(ctx, result(1));
    });
    const again = await weeks(t);
    expect(again).toHaveLength(1);
    expect(again[0]?.n).toBe(1);
    expect((await kept(t))[0]?.end).toBe("win");
  });

  test("a result naming the teams the other way round is read the right way round", async () => {
    const t = await begun();
    await putResult(t, result(0, ["ps-team-2", "ps-team-1"]));
    expect((await kept(t))[0]?.end).toBe("loss");
  });

  test("a drawn series is settled but not scored", async () => {
    const t = await begun();
    await putResult(t, result(undefined));
    const [row] = await kept(t);
    expect(row?.end).toBe("draw");
    expect(row?.score).toBeUndefined();
    expect((await weeks(t))[0]).toMatchObject({ n: 0, unscored: 1 });
  });

  test("the end of a series by its maps: a majority, or every map of an even length", () => {
    expect(endOf(series("finished", [0, 1, 0]))).toBe("win");
    expect(endOf(series("finished", [1, 1]))).toBe("loss");
    expect(endOf(series("finished", [0, 1]))).toBeUndefined();
    expect(endOf(series("live", [0, 0]))).toBeUndefined();
    expect(endOf(series("finished", [0, 1], { bestOf: 2 }))).toBe("draw");
    const forfeit = series("finished", [0, 0]);
    forfeit.games[0]!.detail = "Forfeit";
    expect(endOf(forfeit)).toBeUndefined();
  });
});

describe("chess", () => {
  const player = (id: string, value: number): Player => ({
    kind: "player",
    id,
    discipline: "chess",
    handle: id,
    country: "",
    rating: { system: "FIDE", value },
  });

  function board(status: Match["status"], winner?: 0 | 1 | "draw"): Match {
    return {
      id: "lichess-g1",
      tournamentId: "ev-chess",
      stageId: "rounds",
      roundId: "lichess-r1",
      scheduledAt: new Date(NOW).toISOString(),
      bestOf: 1,
      status,
      sides: [{ competitorId: "fide-1" }, { competitorId: "fide-2" }],
      games: [
        {
          label: "Board 1",
          status,
          firstSide: 0,
          ...(winner !== undefined && { winner }),
        },
      ],
    };
  }

  test("a game first seen being played is kept, and scored on all three ends", async () => {
    const t = await live();
    const players = [player("fide-1", 2650), player("fide-2", 2550)];
    await t.mutation(internal.lichess.store, {
      tournament: event("chess", "B"),
      competitors: players,
      matches: [board("live")],
    });
    const [row] = await kept(t, "lichess-g1");
    // No live rating yet: the FIDE ratings the event gives, through the live rating's model.
    const shown = chessChance(2650, 2550, "rapid", 0, CHESS_LIVE_MODEL);
    expect(row).toMatchObject({
      game: "chess",
      model: CHESS_LIVE_MODEL_NAME,
      win: shown.win,
      draw: shown.draw,
      loss: shown.loss,
      speed: "rapid",
      white: 0,
      inputs: [{ rating: 2650 }, { rating: 2550 }],
      base: fideChance(2650, 2550),
    });

    await t.mutation(internal.lichess.store, {
      tournament: event("chess", "B"),
      competitors: players,
      matches: [board("finished", "draw")],
    });
    const [done] = await kept(t, "lichess-g1");
    expect(done?.end).toBe("draw");
    expect(done?.score?.logLoss).toBeCloseTo(-Math.log(shown.draw), 12);
    expect((await weeks(t))[0]).toMatchObject({ game: "chess", n: 1 });

    // The same game read again over: still one.
    await t.mutation(internal.lichess.store, {
      tournament: event("chess", "B"),
      competitors: players,
      matches: [{ ...board("finished", "draw"), stream: { label: "Lichess", url: "x" } }],
    });
    expect((await weeks(t))[0]?.n).toBe(1);
  });

  test("a game first seen over, or a player without a FIDE rating, is not kept", async () => {
    const t = await live();
    await t.mutation(internal.lichess.store, {
      tournament: event("chess", "B"),
      competitors: [player("fide-1", 2650), player("fide-2", 2550)],
      matches: [board("finished", 0)],
    });
    expect(await kept(t, "lichess-g1")).toHaveLength(0);
    const unrated = { ...player("fide-3", 0), rating: undefined };
    await t.mutation(internal.lichess.store, {
      tournament: event("chess", "B"),
      competitors: [unrated, player("fide-2", 2550)],
      matches: [
        {
          ...board("live"),
          id: "lichess-g2",
          sides: [{ competitorId: "fide-3" }, { competitorId: "fide-2" }],
        },
      ],
    });
    expect(await kept(t, "lichess-g2")).toHaveLength(0);
  });
});

describe("the scorecard", () => {
  test("adds up each game's weeks, and says when the first chance was kept", async () => {
    const t = await live();
    const empty = await t.query(api.forecasts.scorecard, { topic: "teams" });
    expect(empty.since).toBe(0);
    expect(empty.all.n).toBe(0);

    await rate(t, rating("ps-team-1", 1620), rating("ps-team-2", 1500));
    await t.mutation(internal.ingest.put, { tournament: event(), matches: [series("scheduled")] });
    await t.mutation(internal.ingest.put, { tournament: event(), matches: [series("live")] });
    // Kept but not yet settled: recording has begun, nothing is scored.
    const open = await t.query(api.forecasts.scorecard, { topic: "teams" });
    expect(open.since).toBeGreaterThanOrEqual(NOW);
    expect(open.since).toBeLessThan(NOW + 1000);
    expect(open.all.n).toBe(0);

    await putResult(t, result(1));
    const card = await t.query(api.forecasts.scorecard, { topic: "teams" });
    expect(card.games.map((g) => g.game)).toEqual([
      "cs2",
      "lol",
      "rocket-league",
      "valorant",
      "dota2",
      "r6siege",
    ]);
    expect(card.games[0]?.summary.n).toBe(1);
    expect(card.all.n).toBe(1);
    expect(card.all.accuracy.mean).toBe(0);
    const one = rating("ps-team-1", 1620);
    const two = rating("ps-team-2", 1500);
    const f = forecastOf(
      one,
      two,
      3,
      { spread: Math.hypot(one.deviation, two.deviation, DRIFT * Math.SQRT2) },
      {
        a: 2 * DAY,
        b: 2 * DAY,
      },
    );
    expect(card.all.logLoss.mean).toBeCloseTo(-Math.log(f.loss), 12);
    const chess = await t.query(api.forecasts.scorecard, { topic: "chess" });
    expect(chess.all.n).toBe(0);
  });
});
