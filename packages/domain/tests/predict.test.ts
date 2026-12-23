import { describe, expect, test } from "vite-plus/test";
import {
  CHESS_MODEL,
  RECENT,
  SETTLED,
  Strengths,
  bestOfScore,
  chessOutcome,
  forecastOf,
  historyOf,
  overStrength,
  placesOf,
  groupOf,
  rateByStrength,
  ratedOf,
  seasonOf,
  seriesChance,
  seriesOutcome,
  speedOf,
  strengthsOf,
  type SeriesPlayed,
} from "../src/predict/index.ts";
import { rng } from "../src/sample/kit.ts";
import { DAY } from "../src/days.ts";

describe("from a map to a series (RATINGS.md §4.2)", () => {
  test("a best of three and a best of five, by hand", () => {
    // Best of three: p² + 2p²q. Best of five: p³(1 + 3q + 6q²).
    expect(seriesChance(0.6, 3)).toBeCloseTo(0.36 + 2 * 0.36 * 0.4, 12);
    expect(seriesChance(0.6, 5)).toBeCloseTo(0.216 * (1 + 1.2 + 6 * 0.16), 12);
    expect(seriesChance(0.6, 1)).toBeCloseTo(0.6, 12);
  });

  test("longer series favour the stronger side, and the two sides add up to one", () => {
    for (const p of [0.1, 0.35, 0.5, 0.62, 0.9]) {
      for (const n of [1, 3, 5, 7]) {
        const o = seriesOutcome(p, n);
        expect(o.win + o.draw + o.loss).toBeCloseTo(1, 12);
        expect(o.draw).toBe(0);
        expect(seriesChance(1 - p, n)).toBeCloseTo(o.loss, 12);
      }
      if (p > 0.5) expect(seriesChance(p, 5)).toBeGreaterThan(seriesChance(p, 3));
    }
  });

  test("a best of two can be drawn", () => {
    const o = seriesOutcome(0.7, 2);
    expect(o.win).toBeCloseTo(0.49, 12);
    expect(o.draw).toBeCloseTo(0.42, 12);
    expect(o.loss).toBeCloseTo(0.09, 12);
  });

  test("the length of a series from its score", () => {
    expect(bestOfScore([2, 1])).toBe(3);
    expect(bestOfScore([0, 2])).toBe(3);
    expect(bestOfScore([1, 0])).toBe(1);
    expect(bestOfScore([3, 4])).toBe(7);
    expect(bestOfScore([1, 1])).toBe(2);
  });
});

describe("a chance from two strengths (§4.2, §5)", () => {
  test("with nothing unsure it is the logistic curve", () => {
    const a = { rating: 1600, deviation: 0 };
    const b = { rating: 1500, deviation: 0 };
    expect(overStrength(a, b, (p) => p)).toBeCloseTo(1 / (1 + Math.exp(-100 / 173.7178)), 6);
  });

  test("the less is known, the nearer to even", () => {
    const b = { rating: 1500, deviation: 50 };
    const sure = forecastOf({ rating: 1700, deviation: 50 }, b, 3);
    const unsure = forecastOf({ rating: 1700, deviation: 300 }, b, 3);
    expect(sure.win).toBeGreaterThan(unsure.win);
    expect(unsure.win).toBeGreaterThan(0.5);
    expect(sure.firm).toBe(true);
    expect(unsure.firm).toBe(false);
  });

  test("the two sides' chances mirror each other", () => {
    const a = { rating: 1720, deviation: 80 };
    const b = { rating: 1610, deviation: 120 };
    for (const n of [1, 2, 3, 5]) {
      const ab = forecastOf(a, b, n);
      const ba = forecastOf(b, a, n);
      expect(ab.win).toBeCloseTo(ba.loss, 9);
      expect(ab.draw).toBeCloseTo(ba.draw, 9);
    }
  });

  test("a side long away makes the chance rough", () => {
    const a = { rating: 1700, deviation: 50 };
    const b = { rating: 1500, deviation: 50 };
    expect(forecastOf(a, b, 3, {}, { a: 10 * DAY, b: 10 * DAY }).firm).toBe(true);
    expect(forecastOf(a, b, 3, {}, { a: RECENT + DAY, b: 0 }).firm).toBe(false);
  });
});

/** A made-up game: teams of known strength, playing best of threes week after week. */
function league(seed: number, teams = 16, weeks = 40) {
  const random = rng(seed);
  const truth = Array.from({ length: teams }, (_, i) => ({
    id: `t${i}`,
    theta: (i - teams / 2) / 4,
  }));
  const results: SeriesPlayed[] = [];
  const start = Date.UTC(2025, 0, 6);
  for (let w = 0; w < weeks; w++)
    for (let k = 0; k < teams; k++) {
      const a = truth[Math.floor(random() * teams)]!;
      const b = truth[Math.floor(random() * teams)]!;
      if (a === b) continue;
      const p = 1 / (1 + Math.exp(-(a.theta - b.theta)));
      let wa = 0;
      let wb = 0;
      while (wa < 2 && wb < 2) {
        if (random() < p) wa++;
        else wb++;
      }
      results.push({
        at: start + w * 7 * DAY + k * 3600_000,
        teams: [a.id, b.id],
        score: [wa, wb],
        winner: wa > wb ? 0 : 1,
        tier: "a",
      });
    }
  return { truth, results, end: start + weeks * 7 * DAY };
}

describe("strengths (§4.5)", () => {
  test("recover the order of made-up teams from their results", () => {
    const { truth, results, end } = league(3);
    const s = strengthsOf(results, end, { playerSd: 0 });
    const fitted = truth.map((t) => s.strength(t.id)!.rating);
    // Every team is placed above every team that is at least three steps (0.75) weaker.
    for (let i = 0; i < truth.length; i++)
      for (let j = i + 3; j < truth.length; j++) expect(fitted[j]!).toBeGreaterThan(fitted[i]!);
  });

  test("a team that keeps its players is as sure with their parts as without (RATINGS-V2.md §4.12)", () => {
    // The same maps inform the team's part and its players': they count once for the side.
    const { results, end } = league(9);
    const lineup = (team: string) => [1, 2, 3, 4, 5].map((i) => `${team}-p${i}`);
    const withPlayers = results.map((r) => ({
      ...r,
      lineups: [lineup(r.teams[0]), lineup(r.teams[1])] as const,
    }));
    const on = strengthsOf(withPlayers, end);
    const off = strengthsOf(results, end, { playerSd: 0 });
    for (const x of off.strengths()) {
      const ratio = on.strength(x.team)!.deviation / x.deviation;
      expect(ratio).toBeGreaterThan(0.9);
      expect(ratio).toBeLessThan(1.1);
    }
  });

  test("results after the moment fitted for are not used", () => {
    const { results, end } = league(5);
    const half = results[Math.floor(results.length / 2)]!.at;
    const early = strengthsOf(results, half, { playerSd: 0 }).strengths();
    const only = strengthsOf(
      results.filter((r) => r.at < half),
      half,
      { playerSd: 0 },
    ).strengths();
    for (const x of only) {
      const y = early.find((e) => e.team === x.team)!;
      expect(y.rating).toBeCloseTo(x.rating, 3);
    }
    expect(end).toBeGreaterThan(half);
  });

  test("refitting from the last fit lands where a fresh fit does", () => {
    const { results, end } = league(7);
    const warm = new Strengths({ playerSd: 0, tolerance: 1e-7 });
    for (const r of results) warm.add(r);
    warm.fit(end - 30 * DAY);
    warm.fit(end);
    const cold = strengthsOf(results, end, { playerSd: 0, tolerance: 1e-7 });
    for (const x of cold.strengths())
      expect(warm.strength(x.team)!.rating).toBeCloseTo(x.rating, 2);
  });

  test("a newcomer starts where the teams of its tier stand", () => {
    const strong = league(11).results.map((r) => ({ ...r, tier: "a" }));
    const weak = league(12).results.map((r) => ({
      ...r,
      tier: "d",
      teams: [`w${r.teams[0]}`, `w${r.teams[1]}`] as const,
    }));
    // The two pools meet now and then; the strong pool wins those meetings.
    const bridges: SeriesPlayed[] = Array.from({ length: 40 }, (_, i) => ({
      at: Date.UTC(2025, 3, 1) + i * DAY,
      teams: [`t${i % 16}`, `wt${(i * 7) % 16}`] as const,
      score: [2, 0],
      winner: 0,
      tier: "b",
    }));
    const end = Date.UTC(2025, 11, 1);
    const s = strengthsOf([...strong, ...weak, ...bridges], end, { playerSd: 0 });
    const newA = s.forecast("new", "t8", { bestOf: 1, now: end, tier: "a" });
    const newD = s.forecast("new", "t8", { bestOf: 1, now: end, tier: "d" });
    expect(newA.win).toBeGreaterThan(newD.win);
    expect(newA.firm).toBe(false);
    // The middles the store keeps per game: the stronger pool's tier stands higher, and each
    // team is tagged with the group it is measured against.
    const middles = s.middles();
    expect(middles.a.rating).toBeGreaterThan(middles.d.rating);
    expect(middles.a.deviation).toBeGreaterThan(0);
    expect(groupOf(s.homeTier("t3"))).toBe("tier:a");
    expect(groupOf(s.homeTier("wt3"))).toBe("tier:d");
    const rows = ratedOf("cs2", s, new Map(), end);
    expect(rows.find((r) => r.team === "t3")?.league).toBe("tier:a");
  });

  test("a line-up carries its players' strength to a team new to Kiming", () => {
    // Teams of five play many series; then the strongest five turn up as a new team. With
    // players, the new team starts above a new team of unknown players. Players who never
    // changed teams carry only their share of the strength (RATINGS.md §4.7): the split between
    // team and players is then the priors' (2 against 1), not the data's.
    const strong = ["p1", "p2", "p3", "p4", "p5"];
    const weak = ["q1", "q2", "q3", "q4", "q5"];
    const others = ["r1", "r2", "r3", "r4", "r5"];
    const random = rng(2);
    const results: SeriesPlayed[] = [];
    const start = Date.UTC(2025, 0, 6);
    for (let i = 0; i < 120; i++) {
      const vsWeak = i % 2 === 0;
      const p = vsWeak ? 0.85 : 0.6;
      const win = random() < p;
      results.push({
        at: start + i * DAY,
        teams: ["old", vsWeak ? "weak" : "other"],
        score: win ? [2, 0] : [0, 2],
        winner: win ? 0 : 1,
        lineups: [strong, vsWeak ? weak : others],
      });
      const otherWin = random() < 0.75;
      results.push({
        at: start + i * DAY + 3600_000,
        teams: ["other", "weak"],
        score: otherWin ? [2, 1] : [1, 2],
        winner: otherWin ? 0 : 1,
        lineups: [others, weak],
      });
    }
    const now = start + 121 * DAY;
    const s = strengthsOf(results, now, { playerSd: 1 });
    const renamed = s.forecast("new-org", "weak", {
      bestOf: 3,
      now,
      lineups: [strong, weak],
    });
    const unknown = s.forecast("new-org", "weak", {
      bestOf: 3,
      now,
      lineups: [["x1", "x2", "x3", "x4", "x5"], weak],
    });
    expect(renamed.win).toBeGreaterThan(0.55);
    expect(renamed.win).toBeGreaterThan(unknown.win + 0.03);
    expect(s.playerStrengths().find((p) => p.player === "p1")!.rating).toBeGreaterThan(
      s.playerStrengths().find((p) => p.player === "q1")!.rating,
    );
  });

  test("the table holds only settled, recent teams", () => {
    const now = Date.UTC(2026, 0, 1);
    const places = placesOf(
      [
        { team: "a", rating: 1900, deviation: SETTLED + 5, weight: 3, series: 4, lastPlayed: now },
        { team: "b", rating: 1800, deviation: 40, weight: 90, series: 120, lastPlayed: now },
        {
          team: "c",
          rating: 1850,
          deviation: 45,
          weight: 80,
          series: 90,
          lastPlayed: now - 400 * DAY,
        },
        { team: "d", rating: 1700, deviation: 50, weight: 60, series: 70, lastPlayed: now },
      ],
      now,
    );
    expect([...places]).toEqual([
      ["b", 1],
      ["d", 2],
    ]);
  });

  test("a history's points are as they were known then", () => {
    const { results, end } = league(9, 8, 20);
    const from = results[0]!.at + 28 * DAY;
    const { teams } = historyOf(results, { from, to: end, every: 14 * DAY }, { playerSd: 0 });
    const t0 = teams.get("t0")!;
    expect(t0.length).toBeGreaterThan(3);
    expect(t0.every((p, i) => i === 0 || p.at > t0[i - 1]!.at)).toBe(true);
    // The first point equals a fit made at that moment from what was known then.
    const then = strengthsOf(
      results.filter((r) => r.at < from),
      from,
      { playerSd: 0 },
    ).strength("t0")!;
    expect(t0[0]!.rating).toBeCloseTo(then.rating, 1);
  });

  test("rows in the store's shape, with places only for the settled", () => {
    const { results, end } = league(4);
    const rows = rateByStrength(
      "cs2",
      results.map((r) => ({ ...r, names: [`Team ${r.teams[0]}`, `Team ${r.teams[1]}`] })),
      end,
      { playerSd: 0 },
    );
    expect(rows).toHaveLength(16);
    const first = rows.find((r) => r.rank === 1)!;
    expect(first.name).toBe(`Team ${first.team}`);
    expect(first.volatility).toBe(0);
    expect(Number.isInteger(first.rating)).toBe(true);
    expect(rows.filter((r) => r.rank).every((r) => r.deviation < SETTLED)).toBe(true);
  });
});

/**
 * A made-up world of two leagues (§11.5): eight teams each, the first league a whole logit
 * stronger, playing best of threes inside their league week after week, meeting only at a few
 * cross matches, and once a year at an international of tier S that every team attends.
 */
function twoLeagues(seed: number) {
  const random = rng(seed);
  const teams = [
    ...Array.from({ length: 8 }, (_, i) => ({
      id: `a${i}`,
      league: "ps-league-1",
      theta: 0.5 + (i - 4) / 8,
    })),
    ...Array.from({ length: 8 }, (_, i) => ({
      id: `b${i}`,
      league: "ps-league-2",
      theta: -0.5 + (i - 4) / 8,
    })),
  ];
  const start = Date.UTC(2025, 0, 6);
  const results: SeriesPlayed[] = [];
  const play = (
    a: (typeof teams)[0],
    b: (typeof teams)[0],
    at: number,
    league: string,
    tier: string,
  ) => {
    const p = 1 / (1 + Math.exp(-(a.theta - b.theta)));
    let wa = 0;
    let wb = 0;
    while (wa < 2 && wb < 2) {
      if (random() < p) wa++;
      else wb++;
    }
    results.push({
      at,
      teams: [a.id, b.id],
      score: [wa, wb],
      winner: wa > wb ? 0 : 1,
      tier,
      league,
    });
  };
  for (let w = 0; w < 40; w++)
    for (const pool of [teams.slice(0, 8), teams.slice(8)])
      for (let k = 0; k < 6; k++) {
        const a = pool[Math.floor(random() * 8)]!;
        const b = pool[Math.floor(random() * 8)]!;
        if (a !== b) play(a, b, start + w * 7 * DAY + k * 3600_000, a.league, "c");
      }
  // A few cross matches, in a small cup of its own (open: under a third of its teams' maps).
  for (let k = 0; k < 12; k++)
    play(
      teams[k % 8]!,
      teams[8 + ((k * 3) % 8)]!,
      start + (5 + 3 * k) * 7 * DAY,
      "ps-league-9",
      "b",
    );
  // An international: every team, round robin, in one week.
  for (let i = 0; i < 16; i++)
    for (let j = i + 1; j < 16; j++)
      play(teams[i]!, teams[j]!, start + 30 * 7 * DAY + i * 3600_000, "ps-league-7", "s");
  return { teams, results, end: start + 40 * 7 * DAY };
}

describe("league middles (§11.5–§11.7)", () => {
  test("with no league on any result, the fit is today's exactly", () => {
    const { results, end } = league(21);
    const shipped = strengthsOf(results, end).strengths();
    expect(strengthsOf(results, end, { leagueSd: 1.5 }).strengths()).toEqual(shipped);
    // And with leagues on the results but the option off, they are not looked at.
    const labelled = results.map((r, i) => ({ ...r, league: `ps-league-${i % 3}` }));
    expect(strengthsOf(labelled, end).strengths()).toEqual(shipped);
  });

  test("the league middles recover the gap between two leagues that rarely meet", () => {
    const { results, end } = twoLeagues(4);
    const s = strengthsOf(results, end, { leagueSd: 1.5, playerSd: 0 });
    const rows = s.leagues();
    const one = rows.find((l) => l.league === "ps-league-1")!;
    const two = rows.find((l) => l.league === "ps-league-2")!;
    // The true gap is a logit, 174 points; the priors pull it in a little.
    expect(one.rating - two.rating).toBeGreaterThan(90);
    expect(one.rating - two.rating).toBeLessThan(260);
    expect(one.teams).toBe(8);
    expect(one.deviation).toBeGreaterThan(0);
    expect(s.leagueGap("ps-league-1", "ps-league-2")).toBeGreaterThan(0);
    // A team of the strong league stands above a team of the weak one it was as strong as
    // inside its own league.
    expect(s.strength("a4")!.rating).toBeGreaterThan(s.strength("b4")!.rating);
  });

  test("an international or an open cup is never a team's usual league", () => {
    const { teams, results, end } = twoLeagues(5);
    const s = strengthsOf(results, end, { leagueSd: 1.5, playerSd: 0 });
    for (const t of teams) expect(s.homeLeagueOf(t.id)).toBe(t.league);
    const rows = s.leagues();
    expect(rows.find((l) => l.league === "ps-league-7")).toMatchObject({
      open: true,
      teams: 0,
      tier: "s",
    });
    expect(rows.find((l) => l.league === "ps-league-9")).toMatchObject({ open: true, teams: 0 });
    expect(rows.find((l) => l.league === "ps-league-7")!.deviation).toBeNaN();
    // Teams are tagged with their league in the store's rows.
    expect(ratedOf("lol", s, new Map(), end).find((r) => r.team === "a1")?.league).toBe(
      "ps-league-1",
    );
  });
});

describe("chess (§8)", () => {
  test("the three ends add up, and White has the edge between equals", () => {
    const o = chessOutcome(2500, 2500);
    expect(o.win + o.draw + o.loss).toBeCloseTo(1, 12);
    expect(o.win).toBeGreaterThan(o.loss);
    expect(o.score).toBeGreaterThan(0.5);
    expect(o.score).toBeLessThan(0.56);
  });

  test("stronger players draw more, faster games less", () => {
    expect(chessOutcome(2700, 2700).draw).toBeGreaterThan(chessOutcome(1900, 1900).draw);
    expect(chessOutcome(2600, 2600, "blitz").draw).toBeLessThan(chessOutcome(2600, 2600).draw);
    expect(chessOutcome(2600, 2600, "rapid").draw).toBeLessThan(chessOutcome(2600, 2600).draw);
  });

  test("a bigger gap, a likelier win", () => {
    expect(chessOutcome(2700, 2400).win).toBeGreaterThan(chessOutcome(2600, 2400).win);
    expect(chessOutcome(2700, 2400).score).toBeGreaterThan(0.75);
    expect(CHESS_MODEL.scale).toBeGreaterThan(0);
  });

  test("speed from an event's name", () => {
    expect(speedOf("Hainan Danzhou GM Tournament 2026: Blitz")).toBe("blitz");
    expect(speedOf("WR Women's Chess Tour 2026 - Grand Final: Rapid")).toBe("rapid");
    expect(speedOf("London Chess Classic 2026: Masters")).toBe("standard");
    expect(speedOf("Anything", "rapid")).toBe("rapid");
  });
});

describe("a season against expectation (§9)", () => {
  test("wins, expected wins, schedule and peak", () => {
    const s = seasonOf(
      [
        { at: 1, won: true, chance: 0.5, opponent: 1600 },
        { at: 2, won: true, chance: 0.4, opponent: 1700 },
        { at: 3, won: false, chance: 0.7, opponent: 1500 },
        { at: 4, chance: 0.5, opponent: 1600 },
      ],
      [
        { at: 0, rating: 1650, deviation: 60 },
        { at: 5, rating: 1720, deviation: 55 },
        { at: 9, rating: 1690, deviation: 50 },
      ],
    );
    expect(s.played).toBe(4);
    expect(s.won).toBe(2.5);
    expect(s.expected).toBeCloseTo(2.1, 12);
    expect(s.surplus).toBeCloseTo(0.4, 12);
    expect(s.noise).toBeCloseTo(Math.sqrt(0.25 + 0.24 + 0.21 + 0.25), 12);
    expect(s.notable).toBe(false);
    expect(s.schedule).toBe(1600);
    expect(s.peak?.rating).toBe(1720);
    expect(s.start?.rating).toBe(1650);
    expect(s.end?.rating).toBe(1690);
  });
});
