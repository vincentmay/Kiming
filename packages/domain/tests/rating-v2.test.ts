import { describe, expect, test } from "vite-plus/test";
import {
  BLEND,
  PLAYER_ELO,
  PlayerElo,
  Strengths,
  blendOutcome,
  blendedRating,
  chanceOf,
  eloMap,
  DRIFT,
  forecastOf,
  playerEloOf,
  ratedOf,
  regionOf,
  seriesOutcome,
  strengthsOf,
  type SeriesPlayed,
} from "../src/predict/index.ts";
import type { Rated } from "../src/rating.ts";
import { DAY } from "../src/days.ts";

const NOW = Date.UTC(2026, 11, 1);

describe("region tags (RATINGS-V2.md §4.8)", () => {
  test("a regional league names its region; an international or a two-region name none", () => {
    expect(regionOf("LEC Summer 2024")).toBe("eu");
    expect(regionOf("LCK Spring 2025")).toBe("kr");
    expect(regionOf("LPL Split 2 2025")).toBe("cn");
    expect(regionOf("CBLOL 2024")).toBe("sa");
    expect(regionOf("EU LCS Spring 2018")).toBe("eu");
    expect(regionOf("IEM Katowice 2024")).toBeUndefined();
    expect(regionOf("Worlds 2025")).toBeUndefined();
    expect(regionOf("Europe/CIS Closed Qualifier")).toBeUndefined();
    expect(regionOf("Eastern Europe Closed Qualifier")).toBe("cis");
    expect(regionOf(undefined)).toBeUndefined();
  });
});

describe("region parts in the strengths (RATINGS-V2.md §4.8)", () => {
  /**
   * Two regions of four teams each, as strong as each other inside; the one series between
   * regions is always won by the first region's side, so the first region stands above.
   */
  function world(regionSd: number) {
    const s = new Strengths({ regionSd, playerSd: 0 });
    let at = NOW - 300 * DAY;
    for (let week = 0; week < 40; week++) {
      for (const [region, teams] of [
        ["eu", ["e1", "e2", "e3", "e4"]],
        ["na", ["n1", "n2", "n3", "n4"]],
      ] as const)
        for (let i = 0; i < teams.length; i++)
          for (let j = i + 1; j < teams.length; j++)
            s.add({
              at: (at += 3600_000),
              teams: [teams[i]!, teams[j]!],
              score: (i + j + week) % 2 ? [2, 1] : [1, 2],
              winner: (i + j + week) % 2 ? 0 : 1,
              tier: "a",
              region,
            });
      // The cross-region series, no region tag (an international).
      s.add({ at: (at += 3600_000), teams: ["e1", "n1"], score: [2, 0], winner: 0, tier: "a" });
    }
    s.fit(NOW);
    return s;
  }

  test("each team's home region is the one its tagged maps carry", () => {
    const s = world(0.5);
    expect(s.homeRegionOf("e3")).toBe("eu");
    expect(s.homeRegionOf("n4")).toBe("na");
    expect(world(0).homeRegionOf("e3")).toBeUndefined();
  });

  test("a region that wins between regions lifts all its teams, even those that never met the other", () => {
    const on = world(0.5);
    const off = world(0);
    const gap = (s: Strengths) => s.strength("e3")!.rating - s.strength("n3")!.rating;
    // Without region parts only e1's wins carry over to its regionmates, through the maps
    // they played e1; with them the whole region rises together.
    expect(gap(off)).toBeGreaterThan(0);
    expect(gap(on)).toBeGreaterThan(gap(off) + 10);
  });

  test("a two-sided fit reads results after its moment as well", () => {
    const s = new Strengths({ twoSided: true, playerSd: 0 });
    for (let k = 0; k < 20; k++)
      s.add({ at: NOW + k * DAY, teams: ["a", "b"], score: [2, 0], winner: 0, tier: "a" });
    s.fit(NOW - DAY);
    expect(s.strength("a")!.rating).toBeGreaterThan(s.strength("b")!.rating + 50);
    const one = new Strengths({ playerSd: 0 });
    for (let k = 0; k < 20; k++)
      one.add({ at: NOW + k * DAY, teams: ["a", "b"], score: [2, 0], winner: 0, tier: "a" });
    one.fit(NOW - DAY);
    expect(one.strength("a")).toBeDefined();
    expect(one.strength("a")!.rating).toBeCloseTo(one.strength("b")!.rating, 6);
  });
});

describe("the player Elo (RATINGS-V2.md §4.10.3)", () => {
  const lineups = [
    ["p1", "p2", "p3"],
    ["q1", "q2", "q3"],
  ] as const;

  test("a map moves each player by K times the surprise, and the two sides by the same", () => {
    const elo = new PlayerElo();
    elo.add({ at: NOW, teams: ["a", "b"], score: [1, 0], winner: 0, lineups });
    const move = PLAYER_ELO.k * (1 - eloMap(0));
    expect(elo.sideOf("a")).toBeCloseTo(1500 + move, 10);
    expect(elo.sideOf("b")).toBeCloseTo(1500 - move, 10);
    expect(elo.teamRating("a")).toBeCloseTo(1500 + move, 10);
    expect(elo.teamRating("c")).toBeUndefined();
  });

  test("a series counts map by map, the two sides' wins taken in turn", () => {
    const elo = new PlayerElo();
    elo.add({ at: NOW, teams: ["a", "b"], score: [2, 1], winner: 0, lineups });
    // Win, loss, win: up, down and up again from where each map left them.
    let r = 1500;
    for (const w of [1, 0, 1]) r += PLAYER_ELO.k * (w - eloMap(r - (3000 - r)));
    expect(elo.sideOf("a")).toBeCloseTo(r, 10);
  });

  test("players carry their rating to a new team; a team without a line-up has its own", () => {
    const elo = playerEloOf([
      { at: NOW, teams: ["a", "b"], score: [2, 0], winner: 0, lineups },
      { at: NOW + DAY, teams: ["c", "d"], score: [0, 2], winner: 1 },
    ]);
    // Team "x" with a's three players stands where they stand.
    expect(elo.sideOf("x", ["p1", "p2", "p3"])).toBeCloseTo(elo.sideOf("a"), 10);
    expect(elo.seriesSide("c")).toBeLessThan(1500);
    expect(elo.teamRating("d")).toBeGreaterThan(1500);
  });

  test("a series without its line-up counts for the team's last known one", () => {
    const won = Array.from({ length: 20 }, (_, i) => ({
      at: NOW + i * DAY,
      teams: ["a", "b"] as const,
      score: [2, 0],
      winner: 0,
      lineups,
    }));
    const elo = playerEloOf(won);
    const before = elo.teamRating("a")!;
    elo.add({ at: NOW + 30 * DAY, teams: ["a", "c"], score: [2, 0], winner: 0 });
    // The win moves the last line-up's players, and they stay the team's side: not the team
    // id's own Elo, which has seen only this one series.
    expect(elo.teamRating("a")).toBeGreaterThan(before);
    expect(elo.sideOf("a")).toBeCloseTo(elo.teamRating("a")!, 10);
    expect(elo.teamRating("a")).toBeCloseTo(elo.sideOf("a", lineups[0]), 10);
  });
});

describe("the blend (RATINGS-V2.md §4.10.4, §11.1)", () => {
  const logit = (p: number) => Math.log(p / (1 - p));

  test("a series that cannot be drawn: the weighted mean of the two chances' log-odds", () => {
    const a = seriesOutcome(0.62, 3);
    const b = seriesOutcome(0.45, 3);
    const o = blendOutcome(a, b);
    expect(o.draw).toBe(0);
    expect(logit(o.win)).toBeCloseTo(BLEND * logit(a.win) + (1 - BLEND) * logit(b.win), 10);
    expect(blendOutcome(a, b, 1).win).toBeCloseTo(a.win, 10);
  });

  test("a best of two keeps its draw, and the three add up to one", () => {
    const o = blendOutcome(seriesOutcome(0.7, 2), seriesOutcome(0.4, 2));
    expect(o.draw).toBeGreaterThan(0);
    expect(o.win + o.draw + o.loss).toBeCloseTo(1, 12);
    expect(o.win).toBeGreaterThan(o.loss);
  });

  test("the shown rating blends the points; without an Elo it is the strengths' own", () => {
    expect(blendedRating(1800, 1600)).toBeCloseTo(0.7 * 1800 + 0.3 * 1600, 10);
    expect(blendedRating(1800, undefined)).toBe(1800);
  });

  test("a match's chance blends the two models' chances, not the shown points", () => {
    const row = (team: string, smoother: number, elo: number): Rated => ({
      team,
      game: "cs2",
      name: team,
      rating: blendedRating(smoother, elo),
      deviation: 40,
      volatility: 0,
      series: 50,
      lastPlayed: NOW - DAY,
      smoother,
      elo,
    });
    const a = row("a", 1900, 1600);
    const b = row("b", 1700, 1650);
    const f = chanceOf(a, b, 3, NOW);
    const own = forecastOf(
      { rating: 1900, deviation: 40 },
      { rating: 1700, deviation: 40 },
      3,
      { spread: Math.hypot(40, 40, DRIFT * Math.SQRT2) },
      { a: DAY, b: DAY },
    );
    const elo = seriesOutcome(eloMap(1600 - 1650), 3);
    expect(f.win).toBeCloseTo(blendOutcome(own, elo).win, 12);
    expect(f.win).toBeLessThan(own.win);
    expect(f.win).toBeGreaterThan(elo.win);
    expect(f.firm).toBe(own.firm);
    // A row without the two parts (written before v2) gives the strengths' own chance.
    const { smoother: _s, elo: _e, ...old } = a;
    const { smoother: _t, elo: _f, ...oldB } = b;
    const plain = chanceOf({ ...old, rating: 1900 }, { ...oldB, rating: 1700 }, 3, NOW);
    expect(plain.win).toBeCloseTo(own.win, 12);
  });

  test("a table places teams by the blended rating and keeps both parts", () => {
    const results: SeriesPlayed[] = [];
    for (let k = 0; k < 60; k++)
      results.push({
        at: NOW - (k + 1) * DAY,
        teams: k % 2 ? ["a", "b"] : ["b", "c"],
        score: [2, 1],
        winner: 0,
        tier: "a",
      });
    const model = strengthsOf(results, NOW);
    const elo = playerEloOf(results);
    const rows = ratedOf("cs2", model, new Map(), NOW, { elo });
    const a = rows.find((r) => r.team === "a")!;
    expect(a.smoother).toBe(Math.round(model.strength("a")!.rating));
    expect(a.elo).toBe(Math.round(elo.teamRating("a")!));
    expect(a.rating).toBe(
      Math.round(blendedRating(model.strength("a")!.rating, elo.teamRating("a"))),
    );
    const placed = rows.filter((r) => r.rank).sort((x, y) => x.rank! - y.rank!);
    for (let i = 1; i < placed.length; i++)
      expect(placed[i - 1]!.rating).toBeGreaterThanOrEqual(placed[i]!.rating);
  });
});
