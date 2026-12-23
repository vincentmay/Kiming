import { describe, expect, test } from "vite-plus/test";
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
