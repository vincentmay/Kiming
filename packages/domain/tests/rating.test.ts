import { WEEK } from "../src/days.ts";
import { describe, expect, test } from "vite-plus/test";
import {
  GLICKO_START,
  Ladder,
  RECENT,
  type SeriesResult,
  confident,
  idle,
  periodOf,
  rate,
  ranks,
  update,
  winChance,
} from "../src/rating.ts";
import { rng } from "../src/sample/kit.ts";
import { sampleRatings } from "../src/sample/ratings.ts";

describe("Glicko-2", () => {
  test("Glickman's worked example: a 1500 player against 1400, 1550 and 1700", () => {
    // From section 3 of "Example of the Glicko-2 system" (Glickman, 2022): the player wins the
    // first game and loses the other two.
    const after = update({ rating: 1500, deviation: 200, volatility: 0.06 }, [
      { opponent: { rating: 1400, deviation: 30, volatility: 0.06 }, score: 1 },
      { opponent: { rating: 1550, deviation: 100, volatility: 0.06 }, score: 0 },
      { opponent: { rating: 1700, deviation: 300, volatility: 0.06 }, score: 0 },
    ]);
    // The paper rounds every step on the way and gets 1464.06; worked out exactly it is 1464.05.
    expect(after.rating).toBeCloseTo(1464.06, 1);
    expect(after.rating).toBeCloseTo(1464.0507, 4);
    expect(after.deviation).toBeCloseTo(151.52, 2);
    // The paper cuts it off at 0.05999; it is 0.059996.
    expect(after.volatility).toBeCloseTo(0.05999, 4);
    expect(after.volatility).toBeCloseTo(0.059996, 6);
  });

  test("a period without games only widens the deviation, and never past a newcomer's", () => {
    const team = { rating: 1700, deviation: 60, volatility: 0.06 };
    expect(update(team, [])).toEqual(idle(team, 1));
    const year = idle(team, 52);
    expect(year.rating).toBe(1700);
    expect(year.volatility).toBe(0.06);
    expect(year.deviation).toBeGreaterThan(idle(team, 10).deviation);
    expect(idle(team, 10).deviation).toBeGreaterThan(60);
    expect(idle(team, 100_000).deviation).toBe(350);
    expect(idle(team, 0)).toBe(team);
  });
});

describe("chance to win", () => {
  const a = { rating: 1800, deviation: 60, volatility: 0.06 };
  const b = { rating: 1650, deviation: 80, volatility: 0.06 };

  test("the two sides' chances add up to one", () => {
    expect(winChance(a, b) + winChance(b, a)).toBeCloseTo(1, 12);
    expect(winChance(a, b)).toBeGreaterThan(0.5);
    expect(winChance(a, a)).toBeCloseTo(0.5, 12);
  });

  test("the less is known of the sides, the nearer the chance is to even", () => {
    const unsure = winChance({ ...a, deviation: 300 }, { ...b, deviation: 300 });
    expect(unsure).toBeGreaterThan(0.5);
    expect(unsure).toBeLessThan(winChance(a, b));
  });

  test("two hundred points apart is about three in four, as with Elo", () => {
    const sure = { deviation: 0, volatility: 0.06 };
    expect(winChance({ rating: 1700, ...sure }, { rating: 1500, ...sure })).toBeCloseTo(0.76, 2);
  });
});

/** A small league: teams of known strength play each other every week for two years. */
function league(weeks: number, strengths: number[], seed = 7) {
  const r = rng(seed);
  const start = Date.UTC(2024, 0, 1);
  const results: SeriesResult[] = [];
  for (let w = 0; w < weeks; w++) {
    for (let k = 0; k < strengths.length; k++) {
      const i = Math.floor(r() * strengths.length);
      let j = Math.floor(r() * (strengths.length - 1));
      if (j >= i) j++;
      // The true chance, on the Elo scale the ratings use.
      const p = 1 / (1 + 10 ** ((strengths[j]! - strengths[i]!) / 400));
      results.push({
        at: start + w * WEEK + k * 3_600_000,
        teams: [`t${i}`, `t${j}`],
        winner: r() < p ? 0 : 1,
      });
    }
  }
  return { results, end: start + weeks * WEEK };
}

describe("a small league", () => {
  const strengths = [1900, 1800, 1700, 1600, 1500, 1400, 1300, 1200];
  const { results, end } = league(104, strengths);
  const rated = rate(results, end);
  const by = new Map(rated.map((t) => [t.team, t]));

  test("the ratings come out in the order of the teams' true strength", () => {
    const order = [...rated].sort((x, y) => y.rating - x.rating).map((t) => t.team);
    expect(order).toEqual(strengths.map((_, i) => `t${i}`));
    // And spread about as far apart as they truly are.
    expect(by.get("t0")!.rating - by.get("t7")!.rating).toBeGreaterThan(450);
    expect(by.get("t0")!.rating - by.get("t7")!.rating).toBeLessThan(1000);
  });

  test("teams that play every week become sure enough to be ranked", () => {
    for (const t of rated) {
      expect(t.deviation).toBeLessThan(110);
      expect(t.series).toBeGreaterThan(150);
      expect(confident(t, end)).toBe(true);
    }
    expect([...ranks(rated, end).entries()].slice(0, 3)).toEqual([
      ["t0", 1],
      ["t1", 2],
      ["t2", 3],
    ]);
  });

  test("the order of the series within a week makes no difference", () => {
    const shuffled = [...results];
    // Turn each week's series around; the weeks stay in order.
    const weeks = new Map<number, SeriesResult[]>();
    for (const result of shuffled) {
      const week = periodOf(result.at);
      weeks.set(week, [...(weeks.get(week) ?? []), result]);
    }
    const turned = [...weeks.values()].flatMap((list) => list.reverse());
    const again = new Map(rate(turned, end).map((t) => [t.team, t]));
    for (const t of rated) {
      const other = again.get(t.team)!;
      expect(other.series).toBe(t.series);
      expect(other.rating).toBeCloseTo(t.rating, 6);
      expect(other.deviation).toBeCloseTo(t.deviation, 6);
    }
  });

  test("a team that stops playing grows less sure and drops out of the ranking", () => {
    const later = end + RECENT + WEEK;
    const ladder = new Ladder();
    for (const result of results) ladder.add(result);
    // Everyone but t0 plays on.
    const more = league(30, strengths.slice(1), 9).results.map((x) => ({
      ...x,
      at: x.at - Date.UTC(2024, 0, 1) + end,
      teams: x.teams.map((t) => `t${Number(t.slice(1)) + 1}`) as [string, string],
    }));
    for (const result of more) ladder.add(result);
    const now = ladder.ratings(later);
    const gone = now.find((t) => t.team === "t0")!;
    expect(gone.rating).toBe(by.get("t0")!.rating);
    expect(gone.deviation).toBeGreaterThan(by.get("t0")!.deviation);
    expect(ranks(now, later).has("t0")).toBe(false);
    expect(ranks(now, later).get("t1")).toBe(1);
  });

  test("results out of order are refused", () => {
    const ladder = new Ladder();
    ladder.add({ at: end, teams: ["a", "b"], winner: 0 });
    expect(() => ladder.add({ at: end - 2 * WEEK, teams: ["a", "b"], winner: 0 })).toThrow();
  });

  test("the sample's teams are rated and placed, so the screens have something to show", () => {
    const sample = sampleRatings();
    for (const game of ["cs2", "lol", "rocket-league"]) {
      const placed = sample
        .filter((r) => r.game === game && r.rank)
        .sort((x, y) => x.rank! - y.rank!);
      expect(placed.length).toBeGreaterThanOrEqual(8);
      expect(placed[0]!.rating).toBeGreaterThan(placed.at(-1)!.rating);
      expect(placed.every((r) => r.name && Number.isInteger(r.rating))).toBe(true);
    }
    expect(sample.find((r) => r.team === "lol-geng")?.rank).toBeLessThanOrEqual(3);
  });

  test("a newcomer starts where Glicko-2 starts", () => {
    const ladder = new Ladder();
    const [one] = ladder.ratings(end);
    expect(one).toBeUndefined();
    ladder.add({ at: end, teams: ["a", "b"] });
    const [a, b] = ladder.ratings(end);
    // A draw between two newcomers leaves both at 1500, a little surer.
    expect(a!.rating).toBeCloseTo(GLICKO_START.rating, 6);
    expect(b!.rating).toBeCloseTo(GLICKO_START.rating, 6);
    expect(a!.deviation).toBeLessThan(350);
    expect(a!.series).toBe(1);
  });
});
