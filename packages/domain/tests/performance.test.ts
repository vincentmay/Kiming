import { describe, expect, test } from "vite-plus/test";
import type { PlayerLine } from "../src/model.ts";
import {
  type DotaPerfInput,
  MIN_MAPS,
  type PerfLine,
  type PerfMap,
  SPREAD,
  aliasesOf,
  dotaPerfMap,
  dotaPositions,
  formatMeasure,
  levelOf,
  lolPerfKey,
  lolPerfMap,
  measuresOfMap,
  percentileOf,
  performanceOf,
  plainHandle,
  whoOf,
} from "../src/performance.ts";
import { buildSampleWorld } from "../src/sample/index.ts";
import { samplePerformance } from "../src/sample/performance.ts";
import { DAY } from "../src/days.ts";

const NOW = Date.UTC(2026, 11, 1);
const ROLES = ["Top", "Jungle", "Mid", "Bot", "Support"];

const lolLine = (side: number, role: number, extra: Partial<PlayerLine> = {}): PlayerLine => ({
  playerId: `p${side}${role}`,
  handle: `P${side}${role}`,
  side,
  kills: 2 + role,
  deaths: 2,
  assists: 4,
  role: ROLES[role],
  gold: 10_000 + role * 500,
  cs: 200 + role,
  damage: 15_000 + role * 1000,
  ...extra,
});
const lolLines = () => [0, 1].flatMap((side) => [0, 1, 2, 3, 4].map((r) => lolLine(side, r)));

describe("a League map from stored lines", () => {
  test("ten lines with roles, gold, minions and damage make a map", () => {
    const map = lolPerfMap({ at: NOW - DAY, level: 1, clock: 1800, lines: lolLines() })!;
    expect(map.game).toBe("lol");
    expect(map.minutes).toBe(30);
    expect(map.lines.map((l) => l.role)).toEqual([0, 1, 2, 3, 4, 0, 1, 2, 3, 4]);
    expect(map.key).toMatch(/^lol-[0-9a-f]{16}$/);
  });

  test("the key is the lines', whatever their order", () => {
    const a = lolPerfMap({ at: 0, level: 1, clock: 1800, lines: lolLines() })!;
    const b = lolPerfMap({ at: 5, level: 2, clock: 1800, lines: lolLines().reverse() })!;
    expect(a.key).toBe(b.key);
    // The store's match may list red first: the same map.
    const blueFirst = lolLines().map((l) => (l.side ? l : { ...l, kills: l.kills + 1 }));
    const redFirst = blueFirst.map((l) => ({ ...l, side: 1 - l.side }));
    expect(lolPerfMap({ at: 0, level: 1, clock: 1800, lines: redFirst })!.key).toBe(
      lolPerfMap({ at: 0, level: 1, clock: 1800, lines: blueFirst })!.key,
    );
    const other = lolLines();
    other[3] = { ...other[3]!, kills: 9 };
    expect(lolPerfMap({ at: 0, level: 1, clock: 1800, lines: other })!.key).not.toBe(a.key);
  });

  test("no map without damage, with a role twice, short, or with nine lines", () => {
    const noDamage = lolLines();
    noDamage[0] = { ...noDamage[0]!, damage: undefined };
    expect(lolPerfMap({ at: 0, level: 1, clock: 1800, lines: noDamage })).toBeUndefined();
    const twice = lolLines();
    twice[1] = { ...twice[1]!, role: "Top" };
    expect(lolPerfMap({ at: 0, level: 1, clock: 1800, lines: twice })).toBeUndefined();
    expect(lolPerfMap({ at: 0, level: 1, clock: 500, lines: lolLines() })).toBeUndefined();
    expect(
      lolPerfMap({ at: 0, level: 1, clock: 1800, lines: lolLines().slice(1) }),
    ).toBeUndefined();
  });

  test("a line no roster matched is its name", () => {
    expect(whoOf({ playerId: "", handle: "Bin (Chen Ze-Bin)" })).toBe("h:bin");
    expect(whoOf({ playerId: "lol-bin", handle: "Bin" })).toBe("lol-bin");
    expect(plainHandle("Ruler ")).toBe("ruler");
    expect(plainHandle("Café")).toBe("cafe");
  });
});

describe("Dota 2 positions and maps", () => {
  test("safe-lane farmer is 1, mid 2, off-lane farmer 3, supports 4 and 5 by farm", () => {
    const side = [
      { lane: 1, cs: 80 },
      { lane: 1, cs: 300 },
      { lane: 2, cs: 280 },
      { lane: 3, cs: 200 },
      { lane: 3, cs: 60 },
    ];
    expect(dotaPositions(side)).toEqual([3, 0, 1, 2, 4]);
  });

  const players = (lanes = [1, 2, 3, 1, 3]) =>
    [0, 1].flatMap((side) =>
      lanes.map((lane, i) => ({
        who: `d${side}${i}`,
        side: side as 0 | 1,
        lane,
        k: 3,
        d: 2,
        a: 5,
        gold: 20_000 - i * 3000,
        cs: 400 - i * 70,
        dmg: 20_000,
        g10: 4000 - i * 500,
        x10: 5000,
        lh10: i === 4 ? null : 60 - i * 10,
      })),
    );

  test("a parsed map: positions from lanes, minute 10 only where all three values are", () => {
    const map = dotaPerfMap({ matchId: 77, at: NOW, seconds: 2400, players: players() })!;
    expect(map.key).toBe("od-77");
    expect(map.level).toBe(1);
    expect(map.lines.slice(0, 5).map((l) => l.role)).toEqual([0, 1, 2, 3, 4]);
    expect(map.lines[0]!.g10).toBe(4000);
    expect(map.lines[4]!.g10).toBeUndefined();
  });

  test("no map where lanes are unknown, or a line lacks net worth", () => {
    expect(
      dotaPerfMap({
        matchId: 1,
        at: NOW,
        seconds: 2400,
        players: players([0, 0, 0, 1, 2]),
      }),
    ).toBeUndefined();
    const lacking: DotaPerfInput[] = players();
    lacking[2] = { ...lacking[2]!, gold: null };
    expect(dotaPerfMap({ matchId: 1, at: NOW, seconds: 2400, players: lacking })).toBeUndefined();
  });
});

describe("one map's measures", () => {
  test("shares of the team, deaths per 10 minutes, differences to the same role", () => {
    const map = lolPerfMap({ at: 0, level: 1, clock: 1200, lines: lolLines() })!;
    // The blue mid laner had more gold than the red one.
    map.lines[2] = { ...map.lines[2]!, gold: 12_000 };
    const [, , mid] = measuresOfMap(map);
    const teamKills = 2 + 3 + 4 + 5 + 6;
    expect(mid!.kp).toBeCloseTo((4 + 4) / teamKills);
    expect(mid!.deaths10).toBeCloseTo(1);
    expect(mid!.goldDiff).toBeCloseTo((12_000 - 11_000) / 20);
    expect(mid!.csDiff).toBe(0);
    expect(mid!.gold10Diff).toBeUndefined();
  });
});

/**
 * A season of a dozen League teams playing each other, each player's line moved by their own
 * `edge`, so that the order of the percentiles is known.
 */
function season(maps: number, at = (i: number) => NOW - (i + 1) * DAY): PerfMap[] {
  const out: PerfMap[] = [];
  const teams = 12;
  for (let i = 0; i < maps; i++) {
    const a = i % teams;
    const b = (a + 1 + (Math.floor(i / teams) % (teams - 1))) % teams;
    const lines: PerfLine[] = [a, b].flatMap((team, side) =>
      [0, 1, 2, 3, 4].map((role) => {
        const edge = team; // team 11's players stand highest
        return {
          who: `t${team}r${role}`,
          handle: `T${team}R${role}`,
          side: side as 0 | 1,
          role,
          k: 3,
          d: 3,
          a: 5,
          gold: 10_000 + edge * 200 + role,
          cs: 250 + edge,
          dmg: 15_000 + edge * 300,
        };
      }),
    );
    out.push({ key: `m${i}`, game: "lol", at: at(i), level: 1, minutes: 30, lines });
  }
  return out;
}

describe("a season's performance", () => {
  test("percentiles among the role, a band from the year-to-year spread", () => {
    const maps = season(12 * 40);
    const perf = new Map(performanceOf(maps, "lol", NOW).map((p) => [p.who, p]));
    const top = perf.get("t11r2")!;
    const low = perf.get("t0r2")!;
    expect(top.maps).toBeGreaterThanOrEqual(MIN_MAPS);
    expect(top.pool).toBe(12);
    const gold = (p: typeof top) => p.measures.find((m) => m.key === "goldDiff")!;
    expect(gold(top).pct).toBeGreaterThan(gold(low).pct);
    expect(gold(top).pct).toBe(96);
    expect(gold(top).high).toBe(99);
    expect(gold(top).low).toBe(96 - SPREAD.lol.goldDiff!);
    expect(top.from).toBe("2025-12-01");
    expect(top.to).toBe("2026-11-30");
  });

  test("under 30 maps: the count, no measures", () => {
    const perf = performanceOf(season(12 * 5), "lol", NOW);
    expect(perf.every((p) => p.measures.length === 0)).toBe(true);
    expect(perf.find((p) => p.who === "t0r0")!.maps).toBeGreaterThan(0);
  });

  test("maps older than 12 months, or of the other game, do not count", () => {
    const old = season(12 * 40, (i) => NOW - 400 * DAY - i * DAY);
    expect(performanceOf(old, "lol", NOW)).toEqual([]);
    expect(performanceOf(season(12 * 40), "dota2", NOW)).toEqual([]);
  });

  test("fewer than ten players with 30 maps in a role: nobody is compared", () => {
    // Six teams: thirty players, six to a role.
    const maps = season(12 * 40).filter((m) =>
      m.lines.every((l) => Number(/^t(\d+)/.exec(l.who)![1]) < 6),
    );
    const perf = performanceOf(maps, "lol", NOW);
    expect(perf.length).toBeGreaterThan(0);
    expect(perf.every((p) => p.measures.length === 0 && p.pool < 10)).toBe(true);
  });

  test("lines with only a name join the player that name is tied to", () => {
    const whole = performanceOf(season(12 * 40), "lol", NOW).find((p) => p.who === "t3r2")!;
    const maps = season(12 * 40);
    // The history has team 3's mid laner by name alone in the latest 200 maps.
    for (const m of maps.slice(0, 200))
      for (const l of m.lines) if (l.who === "t3r2") l.who = "h:t3r2";
    expect(aliasesOf(maps).get("h:t3r2")).toBe("t3r2");
    const perf = performanceOf(maps, "lol", NOW);
    expect(perf.some((p) => p.who === "h:t3r2")).toBe(false);
    expect(perf.find((p) => p.who === "t3r2")).toEqual(whole);
  });

  test("a name tied to two players stays apart", () => {
    const maps = season(12 * 40);
    for (const m of maps)
      for (const l of m.lines) if (l.who === "t4r0" || l.who === "t5r0") l.handle = "Same";
    expect(aliasesOf(maps).has("h:same")).toBe(false);
  });
});

describe("the sample", () => {
  const world = buildSampleWorld();

  test("a League mid laner of a whole team has every measure, among a dozen and more", () => {
    const faker = samplePerformance(world, "lol-faker", "lol")!;
    expect(faker.role).toBe(2);
    expect(faker.maps).toBeGreaterThanOrEqual(MIN_MAPS);
    expect(faker.pool).toBeGreaterThanOrEqual(10);
    expect(faker.measures.map((m) => m.key)).toHaveLength(6);
  });

  test("Dota 2 has the minute-10 measures; a team with stand-ins shows a count only", () => {
    const ame = samplePerformance(world, "dota2-ame", "dota2")!;
    expect(ame.role).toBe(0);
    expect(ame.measures.map((m) => m.key)).toContain("lh10Diff");
    const pure = samplePerformance(world, "dota2-pure", "dota2")!;
    expect(pure.maps).toBeGreaterThan(0);
    expect(pure.maps).toBeLessThan(MIN_MAPS);
    expect(pure.measures).toEqual([]);
    expect(samplePerformance(world, "cs2-zywoo", "cs2")).toBeUndefined();
  });
});

describe("words and numbers", () => {
  test("levels from tiers", () => {
    expect(levelOf("S")).toBe(1);
    expect(levelOf("A")).toBe(1);
    expect(levelOf("B")).toBe(2);
    expect(levelOf("C")).toBeUndefined();
  });

  test("percentiles by mid-rank, kept within 1 and 99", () => {
    expect(percentileOf([1, 2, 3, 4], 4)).toBe(88);
    expect(percentileOf([1, 2, 3, 4], 0)).toBe(1);
    expect(percentileOf([5, 5, 5, 5], 5)).toBe(50);
  });

  test("values as the block writes them", () => {
    expect(formatMeasure("kp", 0.684)).toBe("68%");
    expect(formatMeasure("deaths10", 2.14)).toBe("2.1");
    expect(formatMeasure("goldDiff", 23.4)).toBe("+23");
    expect(formatMeasure("csDiff", -0.42)).toBe("−0.4");
    expect(formatMeasure("lh10Diff", 0.2)).toBe("0");
  });

  test("the League key is stable", () => {
    const lines = lolPerfMap({ at: 0, level: 1, clock: 1800, lines: lolLines() })!.lines;
    expect(lolPerfKey(lines)).toBe(lolPerfKey([...lines].reverse()));
  });
});
