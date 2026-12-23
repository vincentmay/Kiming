import { describe, expect, test } from "vite-plus/test";
import {
  CHESS_LIVE_MODEL,
  LIVE,
  LiveBook,
  type LiveState,
  afterGame,
  isActive,
  isFideId,
  isOnlineEvent,
  listedIn,
  liveRating,
  overallRating,
  ownLive,
} from "../src/predict/chess-live.ts";
import { CHESS_LIVE_MODEL_NAME, CHESS_MODEL_NAME, chessChance } from "../src/predict/shown.ts";
import { sampleChessLive } from "../src/sample/chess-live.ts";
import { DAY } from "../src/days.ts";

test("the sample: every player in the classical, rapid and overall tables, an idle one out of blitz", () => {
  const { rows, top } = sampleChessLive();
  expect(rows).toHaveLength(8);
  expect(top.standard).toHaveLength(8);
  expect(top.rapid).toHaveLength(8);
  expect(top.overall).toHaveLength(8);
  expect(top.blitz.map((p) => p.id)).not.toContain("chess-caruana");
  expect(top.standard.some((p) => p.rating !== p.fide)).toBe(true);
});

/** Kiming's live chess rating (RATINGS-V2.md §8.2–8.3, §8.6–8.7). */

const NOW = Date.UTC(2026, 11, 4);
const E = (d: number) => 1 / (1 + 10 ** (-d / 400));

describe("one game", () => {
  test("an Elo update of both players' own lists, K 45, halved from 2400", () => {
    const [w, b] = afterGame(
      {},
      {},
      {
        white: "fide-1",
        black: "fide-2",
        whiteRating: 2300,
        blackRating: 2500,
        speed: "standard",
        score: 1,
        at: NOW,
      },
    );
    const e = E(-200);
    expect(w.standard).toEqual({ base: 2300, delta: 45 * (1 - e), games: 1, last: NOW });
    expect(b.standard?.delta).toBeCloseTo(-22.5 * (1 - e), 10);
    expect(liveRating(w, "standard")).toBeCloseTo(2300 + 45 * (1 - e), 10);
  });

  test("a new list starts Kiming's change afresh; the same list carries it", () => {
    const start: LiveState = { standard: { base: 2600, delta: 12, games: 3, last: NOW - DAY } };
    expect(ownLive(start, "standard", 2600)).toBe(2612);
    // The game at hand gives another rating: a new list, nothing of the old change.
    expect(ownLive(start, "standard", 2610)).toBe(2610);
    const [w] = afterGame(
      start,
      {},
      {
        white: "a",
        black: "b",
        whiteRating: 2610,
        speed: "standard",
        score: 0.5,
        at: NOW,
      },
    );
    // Against an unrated opponent: the list is taken in, nothing is counted.
    expect(w.standard).toEqual({ base: 2610, delta: 0, games: 0, last: NOW });
  });

  test("a game older than the last one counted, under a list since replaced, changes nothing", () => {
    const now: LiveState = { standard: { base: 2610, delta: 4, games: 1, last: NOW } };
    const game = {
      white: "a",
      black: "b",
      whiteRating: 2600,
      blackRating: 2500,
      speed: "standard" as const,
      score: 1,
      at: NOW - 20 * DAY,
    };
    const [w, b] = afterGame(now, {}, game);
    expect(w).toBe(now);
    expect(b).toEqual({});
  });
});

describe("the rating per time control", () => {
  const state: LiveState = {
    standard: { base: 2800, delta: 6, games: 2 },
    rapid: { base: 2700, delta: -10, games: 4 },
  };

  test("rapid and blitz: half their own list, half the classical one, plus their own change", () => {
    expect(liveRating(state, "standard")).toBe(2806);
    expect(liveRating(state, "rapid")).toBe(LIVE.own * 2700 + (1 - LIVE.own) * 2800 - 10);
    // No blitz list: the classical one, live.
    expect(liveRating(state, "blitz")).toBe(2806);
    // No classical list: the own one alone.
    expect(liveRating({ blitz: { base: 2500, delta: 3, games: 1 } }, "blitz")).toBe(2503);
    expect(liveRating({}, "standard")).toBeUndefined();
    // A rating the game gives: the classical list still mixed in, the old change dropped.
    expect(liveRating(state, "rapid", 2720)).toBe(2760);
  });

  test("online events and players known by name alone are told apart", () => {
    expect(isOnlineEvent("Titled Tuesday Blitz December 2")).toBe(true);
    expect(isOnlineEvent("Champions Chess Tour 2026 | Online Qualifier")).toBe(true);
    expect(isOnlineEvent("Chess.com Rapid Championship")).toBe(true);
    expect(isOnlineEvent("Tata Steel Chess 2027 | Masters")).toBe(false);
    expect(isFideId("fide-1503014")).toBe(true);
    expect(isFideId("lichess-magnus-carlsen")).toBe(false);
    expect(isFideId(undefined)).toBe(false);
  });
});

describe("active lists and the overall view", () => {
  test("active: a game in the control within a year, or on FIDE's current top list", () => {
    expect(isActive({ base: 1, delta: 0, games: 0, last: NOW - 364 * DAY }, NOW)).toBe(true);
    expect(isActive({ base: 1, delta: 0, games: 0, last: NOW - 366 * DAY }, NOW)).toBe(false);
    expect(isActive({ base: 1, delta: 0, games: 0, listed: NOW - 30 * DAY }, NOW)).toBe(true);
    expect(isActive({ base: 1, delta: 0, games: 0, listed: NOW - 60 * DAY }, NOW)).toBe(false);
    expect(isActive(undefined, NOW)).toBe(false);
  });

  test("classical 4/7, rapid 2/7, blitz 1/7, of the active lists alone", () => {
    const all: LiveState = {
      standard: { base: 2800, delta: 0, games: 0, last: NOW },
      rapid: { base: 2730, delta: 0, games: 0, last: NOW },
      blitz: { base: 2870, delta: 0, games: 0, last: NOW },
    };
    expect(overallRating(all, NOW)).toBeCloseTo((4 * 2800 + 2 * 2730 + 2870) / 7, 10);
    // Classical idle for over a year: rapid and blitz alone, 2 : 1.
    const idle = { ...all, standard: { ...all.standard!, last: NOW - 400 * DAY } };
    expect(overallRating(idle, NOW)).toBeCloseTo((2 * 2730 + 2870) / 3, 10);
    expect(overallRating({}, NOW)).toBeUndefined();
  });

  test("FIDE's top list starts a control Kiming has no list in, and never overrides one", () => {
    const seeded = listedIn({}, "rapid", 2750, NOW);
    expect(seeded.rapid).toEqual({ base: 2750, delta: 0, games: 0, listed: NOW });
    const own: LiveState = { rapid: { base: 2740, delta: 9, games: 2, last: NOW - DAY } };
    expect(listedIn(own, "rapid", 2750, NOW).rapid).toEqual({ ...own.rapid, listed: NOW });
  });
});

describe("a walk", () => {
  test("rounds counted in order move the winner up and the loser down", () => {
    const book = new LiveBook();
    for (let r = 0; r < 5; r++)
      book.add({
        white: "fide-1",
        black: "fide-2",
        whiteRating: 2700,
        blackRating: 2700,
        speed: "blitz",
        score: 1,
        at: NOW + r * DAY,
      });
    expect(book.rating("fide-1", "blitz")!).toBeGreaterThan(2700);
    expect(book.rating("fide-2", "blitz")!).toBeLessThan(2700);
    expect(book.rating("fide-1", "blitz")! + book.rating("fide-2", "blitz")!).toBeCloseTo(5400, 8);
    expect(book.of("fide-1").blitz?.games).toBe(5);
  });

  test("the live chance uses its own model and says so", () => {
    const live = chessChance(2800, 2700, "blitz", 0, CHESS_LIVE_MODEL);
    const fide = chessChance(2800, 2700, "blitz", 0);
    expect(live.win + live.draw + live.loss).toBeCloseTo(1, 12);
    expect(live.draw).toBeLessThan(fide.draw);
    expect(CHESS_LIVE_MODEL_NAME).toMatch(/^kiming-live-davidson-/);
    expect(CHESS_LIVE_MODEL_NAME).not.toBe(CHESS_MODEL_NAME);
  });
});
