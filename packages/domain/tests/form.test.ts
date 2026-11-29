import { describe, expect, test } from "vite-plus/test";
import { HALF_LIFE, PRIOR, gameScore, playerForm } from "../src/form.ts";
import type { Match, PlayerLine } from "../src/model.ts";

const lol = (
  playerId: string,
  side: number,
  role: string,
  k: number,
  d: number,
  a: number,
  gold: number,
  cs: number,
  damage: number,
): PlayerLine => ({ playerId, side, role, kills: k, deaths: d, assists: a, gold, cs, damage });

describe("one game's score", () => {
  test("League: lane against lane; level is 1.00", () => {
    const mid = lol("faker", 0, "Mid", 3, 1, 5, 12000, 300, 20000);
    const theirMid = lol("chovy", 1, "Mid", 3, 1, 5, 12000, 300, 20000);
    const game = { lines: [mid, theirMid, lol("x", 1, "Top", 9, 0, 9, 20000, 400, 40000)] };
    expect(gameScore(game, mid, "lol")).toBe(1);
  });

  test("League: better on every measure is above 1, and never past 2", () => {
    const mid = lol("faker", 0, "Mid", 8, 1, 6, 15000, 350, 30000);
    const theirMid = lol("chovy", 1, "Mid", 1, 5, 2, 9000, 250, 12000);
    const score = gameScore({ lines: [mid, theirMid] }, mid, "lol")!;
    expect(score).toBeGreaterThan(1.3);
    expect(score).toBeLessThan(2);
    expect(gameScore({ lines: [mid, theirMid] }, theirMid, "lol")).toBeCloseTo(2 - score, 1);
  });

  test("Counter-Strike: the source's own rating, where the line has one", () => {
    const line: PlayerLine = {
      playerId: "a",
      side: 0,
      kills: 20,
      deaths: 10,
      assists: 3,
      rating: 1.27,
    };
    const other: PlayerLine = { playerId: "b", side: 1, kills: 10, deaths: 20, assists: 3 };
    expect(gameScore({ lines: [line, other] }, line, "cs2")).toBe(1.27);
    // Without one, against the average of the others on kills per death and damage.
    expect(gameScore({ lines: [line, other] }, other, "cs2")).toBeLessThan(1);
  });

  test("Rocket League: the game's own score against the others' average", () => {
    const a: PlayerLine = { playerId: "a", side: 0, kills: 0, deaths: 0, assists: 1, score: 600 };
    const b: PlayerLine = { playerId: "b", side: 1, kills: 0, deaths: 0, assists: 0, score: 200 };
    const c: PlayerLine = { playerId: "c", side: 1, kills: 0, deaths: 0, assists: 0, score: 400 };
    expect(gameScore({ lines: [a, b, c] }, a, "rocket-league")).toBe(1.33);
  });

  test("a game with no one to compare with, or of a game without lines, has no score", () => {
    const a: PlayerLine = { playerId: "a", side: 0, kills: 1, deaths: 1, assists: 1 };
    expect(gameScore({ lines: [a] }, a, "lol")).toBeUndefined();
    expect(gameScore({ lines: [a, { ...a, playerId: "b" }] }, a, "chess")).toBeUndefined();
  });
});

const series = (day: string, rating: number): Match => ({
  id: day,
  tournamentId: "ev",
  stageId: "s",
  roundId: "r",
  scheduledAt: `${day}T10:00:00Z`,
  bestOf: 1,
  status: "finished",
  sides: [{ competitorId: "t1" }, { competitorId: "t2" }],
  games: [
    {
      label: "Map 1",
      status: "finished",
      lines: [
        { playerId: "p", side: 0, kills: 0, deaths: 0, assists: 0, rating },
        { playerId: "q", side: 1, kills: 0, deaths: 0, assists: 0, rating: 1 },
      ],
    },
  ],
});

describe("a player's form", () => {
  test("few games are drawn towards 1.00", () => {
    const form = playerForm([series("2026-01-01", 1.6)], "p", "cs2")!;
    // (1.6 + 3 × 1.00) / (1 + 3)
    expect(form.rating).toBe(Math.round(((1.6 + PRIOR) / (1 + PRIOR)) * 100) / 100);
    expect(form).toMatchObject({ games: 1, sure: false, recent: [1.6], bySource: true });
  });

  test("the latest games weigh most", () => {
    const old = Array.from({ length: 20 }, (_, i) =>
      series(`2025-01-${String(i + 1).padStart(2, "0")}`, 0.6),
    );
    const fresh = Array.from({ length: 10 }, (_, i) =>
      series(`2026-01-${String(i + 1).padStart(2, "0")}`, 1.4),
    );
    const form = playerForm([...old, ...fresh], "p", "cs2")!;
    expect(form.sure).toBe(true);
    expect(form.games).toBe(30);
    // Ten fresh games at 1.4 against twenty older at 0.6: the fresh ten count for more.
    expect(form.rating).toBeGreaterThan(1);
    expect(form.recent).toHaveLength(10);
    expect(form.recent.every((x) => x === 1.4)).toBe(true);
    expect(HALF_LIFE).toBe(10);
  });

  test("a player with no lines has no form", () => {
    expect(playerForm([series("2026-01-01", 1.2)], "nobody", "cs2")).toBeUndefined();
  });
});
