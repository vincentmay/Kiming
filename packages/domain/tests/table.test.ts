import { describe, expect, test } from "vite-plus/test";
import {
  LISTED_DAYS,
  REBUILT_SERIES,
  SETTLED,
  type SeriesPlayed,
  type TableRow,
  activeDaysOf,
  chessActive,
  chessCutoff,
  chessLastOf,
  chessLastOfBoth,
  coreOf,
  joinSuccessors,
  rateByStrength,
  rosterMarksOf,
  successorRows,
  successorsOf,
  tableOf,
  withTable,
} from "../src/predict/index.ts";
import type { Rated } from "../src/rating.ts";
import { DAY } from "../src/days.ts";

const NOW = Date.UTC(2026, 11, 1);

/** Five (or `n`) players of a team, `p1`…: `squad("a", 1, 2, 3)` is a-p1, a-p2, a-p3. */
const squad = (team: string, ...numbers: number[]) => numbers.map((n) => `${team}-p${n}`);
const five = (team: string) => squad(team, 1, 2, 3, 4, 5);

/** A series `day` days before now, the first side winning, with the line-ups given. */
function played(
  day: number,
  a: string,
  b: string,
  la?: readonly string[],
  lb?: readonly string[],
  names?: readonly [string, string],
): SeriesPlayed & { names?: readonly string[] } {
  return {
    at: NOW - day * DAY,
    teams: [a, b],
    winner: 0,
    score: [2, 1],
    lineups: [la, lb],
    ...(names && { names }),
  };
}

const row = (team: string, rating: number, daysAgo: number, deviation = 50): TableRow => ({
  team,
  rating,
  deviation,
  lastPlayed: NOW - daysAgo * DAY,
});

describe("the active windows (RATINGS-V2.md §5.6)", () => {
  test("each game's window", () => {
    expect(["cs2", "dota2", "rocket-league"].map(activeDaysOf)).toEqual([90, 90, 90]);
    expect(["lol", "valorant", "r6siege"].map(activeDaysOf)).toEqual([120, 120, 120]);
    expect(LISTED_DAYS).toBe(180);
  });

  test("exactly 90 days is active in CS2, a moment more is greyed; League waits 120", () => {
    const rows = [row("a", 1900, 90), { ...row("b", 1800, 90), lastPlayed: NOW - 90 * DAY - 1 }];
    const cs2 = tableOf(rows, NOW, { game: "cs2", settled: SETTLED });
    expect(cs2.get("a")).toEqual({ rank: 1, listed: 1, idle: false });
    expect(cs2.get("b")).toEqual({ listed: 2, idle: true });
    const lol = tableOf(
      [row("a", 1900, 120), { ...row("b", 1800, 120), lastPlayed: NOW - 120 * DAY - 1 }],
      NOW,
      { game: "lol", settled: SETTLED },
    );
    expect(lol.get("a")?.rank).toBe(1);
    expect(lol.get("b")).toEqual({ listed: 2, idle: true });
  });

  test("exactly 180 days is listed, greyed; a moment more is gone", () => {
    const table = tableOf(
      [row("a", 1900, 180), { ...row("b", 1800, 180), lastPlayed: NOW - 180 * DAY - 1 }],
      NOW,
      { game: "valorant", settled: SETTLED },
    );
    expect(table.get("a")).toEqual({ listed: 1, idle: true });
    expect(table.has("b")).toBe(false);
  });

  test("#1 is always active: a greyed team above it keeps its row but no number", () => {
    const table = tableOf(
      [row("idle", 2000, 100), row("x", 1900, 10), row("y", 1800, 20), row("z", 1700, 95)],
      NOW,
      { game: "cs2", settled: SETTLED },
    );
    expect([...table].map(([team, p]) => [team, p.rank, p.listed])).toEqual([
      ["idle", undefined, 1],
      ["x", 1, 2],
      ["y", 2, 3],
      ["z", undefined, 4],
    ]);
  });

  test("the unsettled, the unplaceable and those whose core left are not listed", () => {
    const table = tableOf(
      [row("a", 1900, 5, SETTLED), row("b", 1850, 5), row("c", 1800, 5), row("d", 1700, 5)],
      NOW,
      {
        game: "cs2",
        settled: SETTLED,
        marks: new Map([["c", { left: "e" }]]),
        placeable: (team) => team !== "b",
      },
    );
    expect([...table.keys()]).toEqual(["d"]);
    expect(table.get("d")?.rank).toBe(1);
  });

  test("equal ratings: the surer one first", () => {
    const table = tableOf([row("a", 1800, 5, 60), row("b", 1800, 5, 40)], NOW, {
      game: "cs2",
      settled: SETTLED,
    });
    expect(table.get("b")?.rank).toBe(1);
  });
});

describe("the roster core (§5.7)", () => {
  test("the core is the majority of a line-up", () => {
    expect(coreOf("cs2")).toBe(3);
    expect(coreOf("rocket-league")).toBe(2);
  });

  test("3 of 5 gone to one team, and no series since: left, to that team", () => {
    const marks = rosterMarksOf(
      "cs2",
      [
        played(50, "a", "x", five("a"), five("x")),
        played(20, "b", "y", [...squad("a", 1, 2, 3), ...squad("b", 4, 5)], five("y")),
      ],
      NOW,
    );
    expect(marks.get("a")).toEqual({ left: "b" });
  });

  test("2 of 5 gone: not left", () => {
    const marks = rosterMarksOf(
      "cs2",
      [
        played(50, "a", "x", five("a"), five("x")),
        played(20, "b", "y", [...squad("a", 1, 2), ...squad("b", 3, 4, 5)], five("y")),
      ],
      NOW,
    );
    expect(marks.get("a")?.left).toBeUndefined();
  });

  test("the core left, but the team played again since: not left", () => {
    const marks = rosterMarksOf(
      "cs2",
      [
        played(50, "a", "x", five("a"), five("x")),
        played(20, "b", "y", [...squad("a", 1, 2, 3), ...squad("b", 4, 5)], five("y")),
        // a plays on, its line-up unknown this time.
        played(10, "a", "x", undefined, five("x")),
      ],
      NOW,
    );
    expect(marks.get("a")?.left).toBeUndefined();
  });

  test("the core left, the team played on, and the core's new team played last: not left", () => {
    // Whether a team lost its core turns on when the players left, not on whether their new
    // team happened to play after it last did.
    const marks = rosterMarksOf(
      "cs2",
      [
        played(50, "a", "x", five("a"), five("x")),
        played(20, "b", "y", [...squad("a", 1, 2, 3), ...squad("b", 4, 5)], five("y")),
        played(10, "a", "x", undefined, five("x")),
        played(5, "b", "y", [...squad("a", 1, 2, 3), ...squad("b", 4, 5)], five("y")),
      ],
      NOW,
    );
    expect(marks.get("a")?.left).toBeUndefined();
  });

  test("a core split over two teams: to where most of them went", () => {
    const marks = rosterMarksOf(
      "cs2",
      [
        played(50, "a", "x", five("a"), five("x")),
        played(30, "b", "y", [...squad("a", 1), ...squad("b", 2, 3, 4, 5)], five("y")),
        played(20, "c", "y", [...squad("a", 2, 3), ...squad("c", 3, 4, 5)], five("y")),
      ],
      NOW,
    );
    expect(marks.get("a")).toEqual({ left: "c" });
  });

  test("Rocket League: 2 of 3 gone is the core; 1 of 3 is not", () => {
    const series = (gone: number) => [
      played(50, "a", "x", squad("a", 1, 2, 3), squad("x", 1, 2, 3)),
      played(20, "b", "y", [...squad("a", 1, 2, 3).slice(0, gone), "b-p9", "b-p8"].slice(0, 3), [
        ...squad("y", 1, 2, 3),
      ]),
    ];
    expect(rosterMarksOf("rocket-league", series(2), NOW).get("a")).toEqual({ left: "b" });
    expect(rosterMarksOf("rocket-league", series(1), NOW).get("a")?.left).toBeUndefined();
  });

  test("3 of 5 kept is the same team; 2 of 5 kept is rebuilt for its next 10 series", () => {
    const run = (keep: number, after: number) => {
      const next = [...squad("a", 1, 2, 3, 4, 5).slice(0, keep), ...squad("n", 1, 2, 3, 4, 5)];
      return rosterMarksOf(
        "cs2",
        [
          played(100, "a", "x", five("a"), five("x")),
          ...Array.from({ length: after }, (_, i) =>
            played(90 - i, "a", "x", next.slice(0, 5), five("x")),
          ),
        ],
        NOW,
      ).get("a");
    };
    expect(run(3, 1)).toBeUndefined();
    expect(run(2, 1)).toEqual({ rebuilt: true });
    expect(run(2, REBUILT_SERIES)).toEqual({ rebuilt: true });
    expect(run(2, REBUILT_SERIES + 1)).toBeUndefined();
  });

  test("Rocket League: 2 of 3 kept is the same team; 1 of 3 is rebuilt", () => {
    const run = (keep: number) =>
      rosterMarksOf(
        "rocket-league",
        [
          played(30, "a", "x", squad("a", 1, 2, 3), squad("x", 1, 2, 3)),
          played(20, "a", "x", [...squad("a", 1, 2, 3).slice(0, keep), "n1", "n2"].slice(0, 3), [
            ...squad("x", 1, 2, 3),
          ]),
        ],
        NOW,
      ).get("a");
    expect(run(2)).toBeUndefined();
    expect(run(1)).toEqual({ rebuilt: true });
  });

  test("a line-up short of five, and a series from now on, count for nothing", () => {
    const marks = rosterMarksOf(
      "cs2",
      [
        played(50, "a", "x", five("a"), five("x")),
        played(40, "a", "x", squad("n", 1, 2, 3, 4), five("x")),
        played(0, "b", "y", [...squad("a", 1, 2, 3), ...squad("b", 4, 5)], five("y")),
      ],
      NOW,
    );
    expect(marks.get("a")).toBeUndefined();
  });
});

describe("successor ids (§5.5)", () => {
  /** The old id's last series, then the new id's first, `gap` days later. */
  const carried = (newLineup: readonly string[], gap = 30, extra: SeriesPlayed[] = []) => [
    played(200, "old", "x", five("a"), five("x")),
    ...extra,
    played(200 - gap, "new", "x", newLineup, five("x")),
  ];

  test("4 of 5 carried over within 120 days: one team", () => {
    expect(successorsOf("cs2", carried([...squad("a", 1, 2, 3, 4), "n-p1"]))).toEqual(
      new Map([["old", "new"]]),
    );
  });

  test("3 of 5 carried over: not joined (a wrong merge is worse than a missed one)", () => {
    expect(successorsOf("cs2", carried([...squad("a", 1, 2, 3), "n-p1", "n-p2"])).size).toBe(0);
  });

  test("more than 120 days apart: not joined", () => {
    expect(successorsOf("cs2", carried(five("a"), 121)).size).toBe(0);
    expect(successorsOf("cs2", carried(five("a"), 120)).size).toBe(1);
  });

  test("a carried player who played for a third team in between: not joined", () => {
    const between = played(
      190,
      "third",
      "y",
      [...squad("a", 1), ...squad("t", 2, 3, 4, 5)],
      five("y"),
    );
    expect(successorsOf("cs2", carried(five("a"), 30, [between])).size).toBe(0);
  });

  test("two new ids that could both be meant: neither", () => {
    const series = [...carried(five("a")), played(170, "other", "y", five("a"), five("y"))];
    expect(successorsOf("cs2", series).size).toBe(0);
  });

  test("Rocket League needs all three", () => {
    const rl = (lineup: readonly string[]) => [
      played(200, "old", "x", squad("a", 1, 2, 3), squad("x", 1, 2, 3)),
      played(180, "new", "x", lineup, squad("x", 1, 2, 3)),
    ];
    expect(successorsOf("rocket-league", rl(squad("a", 1, 2, 3))).get("old")).toBe("new");
    expect(successorsOf("rocket-league", rl([...squad("a", 1, 2), "n"])).size).toBe(0);
  });

  test("a chain is resolved to its last id", () => {
    const series = [
      played(300, "first", "x", five("a"), five("x")),
      played(280, "second", "x", five("a"), five("x")),
      played(260, "third", "x", five("a"), five("x")),
    ];
    expect(successorsOf("cs2", series)).toEqual(
      new Map([
        ["first", "third"],
        ["second", "third"],
      ]),
    );
  });

  test("League's renames join a new name over an off-season, line-up changed or not", () => {
    const series = [
      played(300, "sk", "x", five("a"), five("x"), ["SK Telecom T1", "X"]),
      played(200, "t1", "x", five("b"), five("x"), ["T1", "X"]),
    ];
    const day = new Date(NOW - 250 * DAY).toISOString().slice(0, 10);
    const rename = { day, oldName: "SK telecom T1", newName: "T1", verb: "Rename" };
    expect(successorsOf("lol", series, [rename]).get("sk")).toBe("t1");
    // An organisation that signs a roster is not the same team.
    expect(successorsOf("lol", series, [{ ...rename, verb: "acquire" }]).size).toBe(0);
    // Two ids that played under the old name: no telling which.
    const twice = [
      ...series,
      played(310, "sk2", "x", undefined, undefined, ["SK Telecom T1", "X"]),
    ];
    expect(successorsOf("lol", twice, [rename]).size).toBe(0);
  });

  test("joined series are put under the new id, and a series between the two is dropped", () => {
    const series = [played(30, "old", "x"), played(20, "old", "new"), played(10, "x", "new")];
    const joined = joinSuccessors(series, new Map([["old", "new"]]));
    expect(joined.map((r) => r.teams)).toEqual([
      ["new", "x"],
      ["x", "new"],
    ]);
  });
});

describe("the table's say in the stored rows", () => {
  const rated = (team: string, rating: number, daysAgo: number): Rated => ({
    team,
    game: "cs2",
    name: `Team ${team}`,
    rating,
    deviation: 50,
    volatility: 0,
    series: 20,
    lastPlayed: NOW - daysAgo * DAY,
    rank: 9,
  });

  test("numbers, positions, grey and roster marks, whatever the row said before", () => {
    const rows = withTable(
      [rated("a", 1900, 100), rated("b", 1800, 10), rated("c", 1700, 10), rated("d", 1600, 10)],
      NOW,
      {
        game: "cs2",
        settled: SETTLED,
        marks: new Map([
          ["c", { left: "e" }],
          ["d", { rebuilt: true }],
        ]),
        names: new Map([["e", "Team E"]]),
      },
    );
    const by = new Map(rows.map((r) => [r.team, r]));
    expect(by.get("a")).toMatchObject({ listed: 1, idle: true });
    expect(by.get("a")?.rank).toBeUndefined();
    expect(by.get("b")).toMatchObject({ rank: 1, listed: 2 });
    expect(by.get("c")).toMatchObject({ left: { team: "e", name: "Team E" } });
    expect(by.get("c")?.rank).toBeUndefined();
    expect(by.get("c")?.listed).toBeUndefined();
    expect(by.get("d")).toMatchObject({ rank: 2, listed: 3, rebuilt: true });
  });

  test("an old id's row carries its successor's figures and points to it, unplaced", () => {
    const rows = withTable([rated("new", 1900, 5)], NOW, { game: "cs2", settled: SETTLED });
    const [old] = successorRows(rows, new Map([["old", "new"]]), new Map([["old", "Old name"]]));
    expect(old).toMatchObject({
      team: "old",
      name: "Old name",
      rating: 1900,
      into: { team: "new", name: "Team new" },
    });
    expect(old?.rank).toBeUndefined();
    expect(old?.listed).toBeUndefined();
  });

  test("rateByStrength rates a renamed team as one, and the old id points to the new", () => {
    // Four teams play each other weekly for a year; "old" carries on as "new" halfway through.
    const teams = ["old", "b", "c", "d"];
    const results: (SeriesPlayed & { names: readonly string[] })[] = [];
    for (let week = 52; week >= 1; week--)
      for (let i = 0; i < teams.length; i++)
        for (let j = i + 1; j < teams.length; j++) {
          const a = teams[i] === "old" && week < 26 ? "new" : teams[i]!;
          results.push({
            ...played(week * 7 - i, a, teams[j]!, five(teams[i]!), five(teams[j]!)),
            names: [`Team ${a}`, `Team ${teams[j]}`],
          });
        }
    const rows = rateByStrength("cs2", results, NOW, { playerSd: 0 });
    const old = rows.find((r) => r.team === "old")!;
    const next = rows.find((r) => r.team === "new")!;
    expect(old.into).toEqual({ team: "new", name: "Team new" });
    expect(old.rank).toBeUndefined();
    expect(next.series).toBe(52 * 3);
    expect(next.rank).toBeDefined();
  });
});

describe("chess: a year per time control (§8.7)", () => {
  test("the last game in each list; marked games, unknown speeds and bare years left out", () => {
    const last = chessLastOf([
      { day: "2026-03-21", speed: "s" },
      { day: "2025-11-02", speed: "s" },
      { day: "2026-10-27", speed: "r" },
      { day: "2026-11-01", speed: "r", mark: "e" },
      { day: "2026-11-02", speed: "" },
      { day: "2026", speed: "b" },
      { day: "2026-08", speed: "b" },
    ]);
    expect(last).toEqual({ standard: "2026-03-21", rapid: "2026-10-27", blitz: "2026-08-01" });
    expect(chessLastOfBoth(last, { standard: "2026-05-01", blitz: "2025-01-01" })).toEqual({
      standard: "2026-05-01",
      rapid: "2026-10-27",
      blitz: "2026-08-01",
    });
  });

  test("a year back from now, or from the end of the record's last month if earlier", () => {
    const now = Date.UTC(2026, 11, 4);
    expect(chessCutoff(now)).toBe(now - 365 * DAY);
    expect(chessCutoff(now, "2026-10")).toBe(Date.UTC(2026, 10, 1) - 365 * DAY);
    expect(chessCutoff(now, "2027-01")).toBe(now - 365 * DAY);
    const cutoff = chessCutoff(now, "2026-10");
    expect(chessActive("2025-11-01", cutoff)).toBe(true);
    expect(chessActive("2025-10-31", cutoff)).toBe(false);
    expect(chessActive(undefined, cutoff)).toBe(false);
  });
});
