import { describe, expect, test } from "vite-plus/test";
import { RECENT, confident } from "../src/rating.ts";
import { sampleRatings } from "../src/sample/ratings.ts";

describe("the sample's ratings", () => {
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
});

test("a rating counts while it is sure enough and the team has not stopped playing", () => {
  const now = Date.UTC(2026, 0, 1);
  expect(confident({ deviation: 109, lastPlayed: now - RECENT }, now)).toBe(true);
  expect(confident({ deviation: 110, lastPlayed: now }, now)).toBe(false);
  expect(confident({ deviation: 60, lastPlayed: now - RECENT - 1 }, now)).toBe(false);
});
