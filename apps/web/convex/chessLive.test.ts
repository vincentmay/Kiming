/// <reference types="vite/client" />
import type { Match, Player, Tournament } from "@bearing/domain";
import {
  CHESS_LIVE_MODEL,
  CHESS_LIVE_MODEL_NAME,
  LIVE,
  chessChance,
} from "@bearing/domain/predict";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { DAY } from "@bearing/domain/days";

/**
 * Kiming's live chess rating as the store keeps it (`chessLive.ts`): fed by the games a read of
 * rounds finds over, once each, never by an online event; the tables put together daily and moved
 * as games end; the chance of a game from the two live ratings.
 */

const modules = import.meta.glob("./**/*.ts");
const NOW = Date.UTC(2026, 11, 4, 18);
const E = (d: number) => 1 / (1 + 10 ** (-d / 400));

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

const event = (name = "Tata Steel Chess 2027 | Masters"): Tournament => ({
  id: "ev-chess",
  discipline: "chess",
  name,
  short: "Tata Steel",
  tier: "S",
  organizer: "",
  location: null,
  start: "2026-12-01",
  end: "2026-12-10",
  participantIds: [],
  stages: [],
  timeControl: { speed: "standard" },
  provenance: { source: "Lichess", checkedAt: "2026-12-04T12:00:00Z" },
});

const player = (id: string, value?: number): Player => ({
  kind: "player",
  id,
  discipline: "chess",
  handle: id,
  name: `Player ${id}`,
  country: "NO",
  ...(value && { rating: { system: "FIDE", value } }),
});

function board(
  id: string,
  sides: [string, string],
  status: Match["status"],
  winner?: 0 | 1 | "draw",
  at = NOW - 3 * 60 * 60 * 1000,
): Match {
  return {
    id,
    tournamentId: "ev-chess",
    stageId: "rounds",
    roundId: "lichess-r1",
    scheduledAt: new Date(at).toISOString(),
    bestOf: 1,
    status,
    sides: sides.map((competitorId) => ({ competitorId })),
    games: [{ label: "Board 1", status, firstSide: 0, ...(winner !== undefined && { winner }) }],
  };
}

const store = (t: T, matches: Match[], competitors: Player[], tournament = event()) =>
  t.mutation(internal.lichess.store, { tournament, competitors, matches });

const states = (t: T, players: string[]) => t.query(api.chessLive.of, { players });

describe("fed by the games over", () => {
  test("a game over moves both players once; read again it counts for nothing", async () => {
    const t = await live();
    const players = [player("fide-1", 2700), player("fide-2", 2500)];
    await store(t, [board("g1", ["fide-1", "fide-2"], "live")], players);
    expect(await states(t, ["fide-1", "fide-2"])).toEqual([]);
    await store(t, [board("g1", ["fide-1", "fide-2"], "finished", 1)], players);
    const k = LIVE.k * 0.5;
    const [a, b] = await states(t, ["fide-1", "fide-2"]);
    expect(a?.lists.standard?.base).toBe(2700);
    expect(a?.lists.standard?.delta).toBeCloseTo(-k * E(200), 10);
    // Both from 2400 on: K halved for both.
    expect(b?.lists.standard?.delta).toBeCloseTo(k * E(200), 10);
    expect(a?.lists.standard?.games).toBe(1);
    // The same game read over again.
    await store(
      t,
      [{ ...board("g1", ["fide-1", "fide-2"], "finished", 1), stream: { label: "x", url: "y" } }],
      players,
    );
    expect((await states(t, ["fide-1"]))[0]?.lists.standard?.games).toBe(1);
  });

  test("a game first read over counts; online events, names alone and old games do not", async () => {
    const t = await live();
    const players = [player("fide-1", 2700), player("fide-2", 2500), player("lichess-anon", 2400)];
    await store(t, [board("g1", ["fide-1", "fide-2"], "finished", "draw")], players);
    expect((await states(t, ["fide-1"]))[0]?.lists.standard?.games).toBe(1);
    await store(
      t,
      [board("g2", ["fide-1", "fide-2"], "finished", 0)],
      players,
      event("Titled Tuesday Blitz December 1"),
    );
    await store(t, [board("g3", ["fide-1", "lichess-anon"], "finished", 0)], players);
    await store(t, [board("g4", ["fide-1", "fide-2"], "finished", 0, NOW - 30 * DAY)], players);
    expect((await states(t, ["fide-1"]))[0]?.lists.standard?.games).toBe(1);
  });
});

describe("a match of many games", () => {
  test("gives each game as it ends, once, by the colours of that game", async () => {
    const t = await live();
    const players = [player("fide-1", 2700), player("fide-2", 2500)];
    const match = (winners: (0 | 1 | "draw")[]): Match => ({
      ...board("title", ["fide-1", "fide-2"], "live"),
      stageId: "matches",
      bestOf: 14,
      // It began longer ago than a game is counted; its games are of these days.
      scheduledAt: new Date(NOW - 20 * DAY).toISOString(),
      games: winners.map((winner, i) => ({
        label: `Game ${i + 1}`,
        status: "finished",
        firstSide: i % 2,
        winner,
        ref: `r${i + 1}/g${i + 1}`,
        startedAt: new Date(NOW - (5 - i) * DAY).toISOString(),
      })),
    });
    await store(t, [match([0])], players);
    await store(t, [match([0, 1])], players);
    await store(t, [match([0, 1, "draw"])], players);
    const [a] = await states(t, ["fide-1"]);
    expect(a?.lists.standard?.games).toBe(3);
    const k = LIVE.k * 0.5;
    // Won, lost and drawn against somebody 200 below: 1½ of 3, less than was expected. The
    // ratings move between the games, so the sum is near this, not on it.
    expect(a?.lists.standard?.delta).toBeCloseTo(k * (1.5 - 3 * E(200)), -1);
  });

  const players = [player("fide-1", 2700), player("fide-2", 2500)];
  /** Round after round of the same two, as one match. */
  const asMatch = (...labels: string[]): Match => ({
    ...board("lichess-title", ["fide-1", "fide-2"], "live"),
    stageId: "matches",
    bestOf: 4,
    games: labels.map((label, i) => ({
      label,
      status: "finished",
      firstSide: 0,
      winner: 0,
      ref: `r${i + 1}/g${i + 1}`,
      startedAt: new Date(NOW - (5 - i) * DAY).toISOString(),
    })),
  });
  const listed = (stage: string, rounds: Record<string, string[]>): Tournament => ({
    ...event(),
    stages: [
      {
        id: stage,
        name: "",
        format: "rounds",
        start: "2026-12-01",
        end: "2026-12-10",
        explainer: "",
        rounds: Object.entries(rounds).map(([id, matchIds]) => ({
          id,
          name: id,
          short: id,
          matchIds,
        })),
      },
    ],
  });
  const games = async (t: T) => (await states(t, ["fide-1"]))[0]?.lists;

  test("its tie-breaks move neither the rating of their speed nor the event's", async () => {
    const t = await live();
    await store(t, [asMatch("Game 1", "Tiebreak 1", "Playoff 2", "Armageddon")], players);
    const lists = await games(t);
    expect(lists?.standard?.games).toBe(1);
    expect(lists?.rapid).toBeUndefined();
    expect(lists?.blitz).toBeUndefined();
  });

  test("a game counts once when its event turns from boards into matches, or back", async () => {
    const t = await live();
    const boards = ["g1", "g2"].map((id) =>
      board(`lichess-${id}`, ["fide-1", "fide-2"], "finished", 0),
    );
    const alone = listed("rounds", { r1: ["lichess-g1"], r2: ["lichess-g2"] });
    const whole = listed("matches", { r1: ["lichess-title"] });
    await store(t, boards, players, alone);
    expect((await games(t))?.standard?.games).toBe(2);
    // The first look after the turn reads one round, a later one the round before it as well.
    await store(t, [asMatch("Game 1")], players, whole);
    await store(t, [asMatch("Game 1", "Game 2", "Game 3")], players, whole);
    expect((await games(t))?.standard?.games).toBe(3);
    await store(t, [...boards, board("lichess-g3", ["fide-1", "fide-2"], "finished", 0)], players, {
      ...alone,
    });
    expect((await games(t))?.standard?.games).toBe(3);
  });

  test("counts where the players were not handed over, being the same as before", async () => {
    const t = await live();
    await store(t, [{ ...asMatch(), games: [] }], players);
    await t.mutation(internal.lichess.store, {
      tournament: event(),
      competitors: [],
      ratings: players.map((p) => ({ id: p.id, value: p.rating!.value })),
      matches: [asMatch("Game 1")],
    });
    expect((await games(t))?.standard?.games).toBe(1);
  });
});

describe("the chance of a game", () => {
  test("from the two live ratings, under the live model's name", async () => {
    const t = await live();
    const players = [player("fide-1", 2700), player("fide-2", 2500)];
    await store(t, [board("g1", ["fide-1", "fide-2"], "finished", 1)], players);
    await store(t, [board("g2", ["fide-2", "fide-1"], "live")], players);
    const [row] = await t.run((ctx) =>
      ctx.db
        .query("forecasts")
        .withIndex("by_key", (q) => q.eq("key", "g2"))
        .collect(),
    );
    const [a, b] = await states(t, ["fide-2", "fide-1"]);
    const la = 2500 + a!.lists.standard!.delta;
    const lb = 2700 + b!.lists.standard!.delta;
    const c = chessChance(la, lb, "standard", 0, CHESS_LIVE_MODEL);
    expect(row).toMatchObject({
      model: CHESS_LIVE_MODEL_NAME,
      inputs: [{ rating: la }, { rating: lb }],
    });
    expect(row?.win).toBeCloseTo(c.win, 12);
  });
});

describe("the tables", () => {
  test("put together daily from FIDE's lists and the games; moved as games end", async () => {
    const t = await live();
    await t.run(async (ctx) => {
      await ctx.db.insert("fide", {
        kind: "top",
        day: "2026-12-03",
        asked: 3,
        players: [{ id: "fide-9", name: "Listed Only", country: "US" }],
        standard: [{ id: "fide-9", rank: 1, rating: 2790 }],
        rapid: [],
        blitz: [{ id: "fide-9", rank: 1, rating: 2850 }],
      });
      // Idle in classical for over a year: off the classical table, still rated.
      await ctx.db.insert("chessLive", {
        player: "fide-5",
        lists: { standard: { base: 2800, delta: 0, games: 9, last: NOW - 400 * DAY } },
        standard: 2800,
        at: NOW - 400 * DAY,
      });
    });
    await store(
      t,
      [board("g1", ["fide-1", "fide-2"], "finished", 0)],
      [player("fide-1", 2700), player("fide-2", 2500)],
    );
    await t.mutation(internal.chessLive.rebuild, {});
    const top = await t.query(api.chessLive.top, {});
    expect(top?.standard.map((p) => p.id)).toEqual(["fide-9", "fide-1", "fide-2"]);
    expect(top?.standard[0]).toMatchObject({ rank: 1, rating: 2790, fide: 2790, games: 0 });
    expect(top?.blitz.map((p) => p.id)).toEqual(["fide-9"]);
    // Each list by its own: blitz is FIDE's blitz rating, not mixed with classical.
    expect(top?.blitz[0]?.rating).toBe(2850);
    expect(top?.overall[0]).toMatchObject({
      id: "fide-9",
      rating: Math.round((2790 + 2850 / 4) / 1.25),
    });
    expect(top?.players.map((p) => p.id).sort()).toEqual(["fide-1", "fide-2", "fide-9"]);
    expect(top?.players.find((p) => p.id === "fide-1")?.name).toBe("Player fide-1");

    // A newcomer's win against the leader: in at once, without waiting for the day's job.
    await store(
      t,
      [board("g2", ["fide-3", "fide-9"], "finished", 0)],
      [player("fide-3", 2780), player("fide-9", 2790)],
    );
    const moved = await t.query(api.chessLive.top, {});
    expect(moved?.standard.map((p) => p.id)).toEqual(["fide-3", "fide-9", "fide-1", "fide-2"]);
    expect(moved?.players.some((p) => p.id === "fide-3")).toBe(true);
  });
});
