import { describe, expect, test } from "vite-plus/test";
import {
  BINS,
  CHESS_MODEL_NAME,
  FIDE_DRAW_RATE,
  addTo,
  chessChance,
  chessOutcome,
  coinChance,
  emptySums,
  fideChance,
  DRIFT,
  forecastOf,
  pointsOf,
  scoreOf,
  summarize,
  teamChance,
  teamModelOf,
  wilson,
} from "../src/predict/index.ts";
import type { Rated } from "../src/rating.ts";
import { DAY } from "../src/days.ts";

const NOW = Date.UTC(2026, 10, 30, 12);

function team(id: string, rating: number, deviation = 60): Rated {
  return {
    team: id,
    game: "cs2",
    name: id,
    rating,
    deviation,
    volatility: 0,
    series: 40,
    lastPlayed: NOW - DAY,
  };
}

describe("the chance a page shows", () => {
  test("of two rated teams is the one worked out from both strengths", () => {
    const a = team("a", 1600);
    const b = team("b", 1500);
    const c = teamChance(a, b, ["a", "b"], "cs2", undefined, 3, NOW)!;
    // Each side's drift since its maps is added to the two deviations (RATINGS-V2.md §4.12).
    const spread = Math.hypot(a.deviation, b.deviation, DRIFT * Math.SQRT2);
    expect(c.forecast).toEqual(forecastOf(a, b, 3, { spread }, { a: DAY, b: DAY }));
    expect(c.newcomer).toEqual([false, false]);
  });

  test("a team without a rating stands at its tier's middle, but only beside a rated one", () => {
    const a = team("a", 1600);
    const c = teamChance(a, undefined, ["a", "b"], "cs2", 1450, 3, NOW)!;
    expect(c.sides[1]).toMatchObject({ team: "b", rating: 1450, lastPlayed: NOW });
    expect(c.newcomer).toEqual([false, true]);
    // Nothing is said of two teams Kiming has never rated, nor without the tier's middle.
    expect(teamChance(undefined, undefined, ["a", "b"], "cs2", 1450, 3, NOW)).toBeUndefined();
    expect(teamChance(a, undefined, ["a", "b"], "cs2", undefined, 3, NOW)).toBeUndefined();
  });

  test("of chess is White's where White is known, and either way round where not", () => {
    const one = chessOutcome(2500, 2400, "rapid");
    const other = chessOutcome(2400, 2500, "rapid");
    expect(chessChance(2500, 2400, "rapid", 0)).toEqual({
      win: one.win,
      draw: one.draw,
      loss: one.loss,
    });
    expect(chessChance(2500, 2400, "rapid", 1)).toEqual({
      win: other.loss,
      draw: other.draw,
      loss: other.win,
    });
    const either = chessChance(2500, 2400, "rapid", undefined);
    expect(either.win).toBeCloseTo((one.win + other.loss) / 2, 12);
    expect(either.win + either.draw + either.loss).toBeCloseTo(1, 12);
  });

  test("names its model with a fingerprint of the settings", () => {
    expect(teamModelOf(true)).toMatch(/^strengths-elo-[0-9a-z]+$/);
    expect(teamModelOf(true, { leagueSd: 1.5 })).not.toBe(teamModelOf(true));
    expect(teamModelOf(false)).toBe("glicko2-series");
    expect(CHESS_MODEL_NAME).toMatch(/^fide-davidson-[0-9a-z]+$/);
  });
});

describe("the baselines", () => {
  test("a coin per map gives an even series and, over two maps, a draw half the time", () => {
    expect(coinChance(3)).toEqual({ win: 0.5, draw: 0, loss: 0.5 });
    const two = coinChance(2);
    expect(two.draw).toBeCloseTo(0.5, 12);
    expect(two.win).toBeCloseTo(0.25, 12);
  });

  test("FIDE's table: the expected score, with one draw rate", () => {
    const even = fideChance(2400, 2400);
    expect(even.draw).toBeCloseTo(FIDE_DRAW_RATE, 12);
    expect(even.win).toBeCloseTo(even.loss, 12);
    const far = fideChance(2800, 1800);
    expect(far.win + far.draw / 2).toBeCloseTo(1 / (1 + 10 ** -2.5), 12);
    expect(far.loss).toBeGreaterThanOrEqual(0);
  });
});

describe("scoring one chance", () => {
  test("a series: log-loss and Brier of the winner's chance, the favourite's hit", () => {
    const c = { win: 0.7, draw: 0, loss: 0.3 };
    const won = scoreOf(c, "win", "series")!;
    expect(won.logLoss).toBeCloseTo(-Math.log(0.7), 12);
    expect(won.brier).toBeCloseTo(0.09, 12);
    expect(won.hit).toBe(1);
    const lost = scoreOf(c, "loss", "series")!;
    expect(lost.logLoss).toBeCloseTo(-Math.log(0.3), 12);
    expect(lost.brier).toBeCloseTo(0.49, 12);
    expect(lost.hit).toBe(0);
    // A coin scores what the study says a coin scores.
    const coin = scoreOf({ win: 0.5, draw: 0, loss: 0.5 }, "loss", "series")!;
    expect(coin).toEqual({ logLoss: Math.log(2), brier: 0.25, hit: 0.5 });
  });

  test("a drawn series is not scored; a decided one of two maps is read among decided ends", () => {
    const c = { win: 0.3, draw: 0.5, loss: 0.2 };
    expect(scoreOf(c, "draw", "series")).toBeUndefined();
    expect(pointsOf(c, "draw", "series")).toEqual([]);
    expect(scoreOf(c, "win", "series")!.logLoss).toBeCloseTo(-Math.log(0.6), 12);
  });

  test("chess: three ends, Brier summed over them, the likeliest end's hit", () => {
    const c = { win: 0.5, draw: 0.3, loss: 0.2 };
    const drawn = scoreOf(c, "draw", "game")!;
    expect(drawn.logLoss).toBeCloseTo(-Math.log(0.3), 12);
    expect(drawn.brier).toBeCloseTo(0.25 + 0.49 + 0.04, 12);
    expect(drawn.hit).toBe(0);
    expect(scoreOf(c, "win", "game")!.hit).toBe(1);
    // A third each: the uniform chance of the study's table.
    const third = { win: 1 / 3, draw: 1 / 3, loss: 1 / 3 };
    const u = scoreOf(third, "loss", "game")!;
    expect(u.brier).toBeCloseTo(2 / 3, 12);
    expect(u.logLoss).toBeCloseTo(Math.log(3), 12);
    expect(u.hit).toBeCloseTo(1 / 3, 12);
  });

  test("a certainty that was wrong is very bad, but not infinitely", () => {
    const s = scoreOf({ win: 1, draw: 0, loss: 0 }, "loss", "game")!;
    expect(Number.isFinite(s.logLoss)).toBe(true);
    expect(s.logLoss).toBeGreaterThan(10);
  });

  test("calibration: a series adds its favourite, chess all three ends", () => {
    expect(pointsOf({ win: 0.3, draw: 0, loss: 0.7 }, "win", "series")).toEqual([
      { said: 0.7, seen: 0 },
    ]);
    expect(pointsOf({ win: 0.5, draw: 0.3, loss: 0.2 }, "loss", "game")).toEqual([
      { said: 0.5, seen: 0 },
      { said: 0.3, seen: 0 },
      { said: 0.2, seen: 1 },
    ]);
  });
});

describe("the sums and the scorecard", () => {
  /** Settle chances of 70% for the first side, `won` of `n` won, kept in the week of `week`. */
  function settled(n: number, won: number, keptAt: number) {
    let s = emptySums();
    for (let i = 0; i < n; i++) {
      const end = i < won ? "win" : "loss";
      const c = { win: 0.7, draw: 0, loss: 0.3 };
      s = addTo(s, {
        model: scoreOf(c, end, "series"),
        base: scoreOf(coinChance(3), end, "series"),
        points: pointsOf(c, end, "series"),
        keptAt,
      });
    }
    return s;
  }

  test("the means are the means of the chances added, against the coin", () => {
    const s = summarize([settled(100, 70, NOW)]);
    expect(s.n).toBe(100);
    expect(s.accuracy.mean).toBeCloseTo(0.7, 12);
    expect(s.logLoss.mean).toBeCloseTo(-(0.7 * Math.log(0.7) + 0.3 * Math.log(0.3)), 12);
    expect(s.brier.mean).toBeCloseTo(0.7 * 0.09 + 0.3 * 0.49, 12);
    expect(s.base.logLoss).toBeCloseTo(Math.log(2), 12);
    expect(s.base.brier).toBeCloseTo(0.25, 12);
    expect(s.base.accuracy).toBeCloseTo(0.5, 12);
    expect(s.gainLogLoss.mean).toBeCloseTo(Math.log(2) - s.logLoss.mean, 12);
    expect(s.since).toBe(NOW);
    // All of them in the 70–80% bin, which saw 70%.
    expect(s.bins).toHaveLength(BINS);
    expect(s.bins[7]!.n).toBe(100);
    expect(s.bins[7]!.said).toBeCloseTo(0.7, 12);
    expect(s.bins[7]!.seen).toBeCloseTo(0.7, 12);
    expect(s.bins[7]!.low).toBeLessThan(0.7);
    expect(s.bins[7]!.high).toBeGreaterThan(0.7);
  });

  test("the interval of the share is the binomial one when matches are independent", () => {
    const s = summarize([settled(400, 280, NOW)]);
    expect(s.accuracy.half).toBeCloseTo(1.96 * Math.sqrt((0.7 * 0.3) / 399), 3);
  });

  test("weeks that disagree widen the interval beyond the independent one", () => {
    // Two weeks, one all won and one all lost: as one block each, far less sure than 200 tosses.
    const weeks = [settled(100, 100, NOW), settled(100, 0, NOW + 7 * DAY)];
    const s = summarize(weeks);
    expect(s.accuracy.mean).toBeCloseTo(0.5, 12);
    const independent = 1.96 * Math.sqrt(0.25 / 199);
    expect(s.accuracy.half).toBeGreaterThan(independent * 5);
    expect(s.weeks).toBe(2);
  });

  test("a drawn series is counted apart and moves no figure", () => {
    const s = addTo(settled(10, 7, NOW), {
      model: undefined,
      base: undefined,
      points: [],
      keptAt: NOW - DAY,
    });
    expect(s.n).toBe(10);
    expect(s.unscored).toBe(1);
    expect(s.first).toBe(NOW - DAY);
  });

  test("nothing settled: zeros, never NaN", () => {
    const s = summarize([]);
    expect(s.n).toBe(0);
    expect(s.since).toBe(0);
    expect(Object.values(s.logLoss).every(Number.isFinite)).toBe(true);
    expect(s.bins.every((b) => Number.isFinite(b.said) && Number.isFinite(b.low))).toBe(true);
  });

  test("Wilson's interval stays within 0 and 1 and is not empty at the edges", () => {
    const all = wilson(20, 20);
    expect(all.high).toBe(1);
    expect(all.low).toBeLessThan(1);
    expect(all.low).toBeGreaterThan(0.8);
    const none = wilson(0, 20);
    expect(none.low).toBe(0);
    expect(none.high).toBeGreaterThan(0.1);
  });
});
