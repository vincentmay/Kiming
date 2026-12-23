import { readFileSync } from "node:fs";
import { describe, expect, test } from "vite-plus/test";
import { Atlas } from "../src/derive.ts";
import type { Tournament } from "../src/model.ts";
import { buildSampleWorld } from "../src/sample/index.ts";
import { SAMPLE_SEASONS } from "../src/sample/seasons.ts";
import {
  type Board,
  type Fixture,
  SEASONS,
  type TableLine,
  bandOf,
  boardsOf,
  clubKey,
  clubTable,
  cutOf,
  earned,
  fillBoard,
  finalStatuses,
  leadOf,
  leadsOf,
  lolRegionOf,
  placeEvent,
  readBoard,
  readSeason,
  seasonById,
  simulate,
  stepByRef,
  tableStatus,
} from "../src/seasons/index.ts";
import { type LpRoster, plainName, rostersUrl, rowsOf } from "../src/sources/leaguepedia.ts";
import { invitationUrl, readStandings } from "../src/sources/valve.ts";

const line = (id: string, wins: number, losses = 0): TableLine => ({ id, wins, losses });

/**
 * Every way the series left can go, and the teams' wins after each: what the statuses must hold
 * true for, checked by brute force on tables small enough to play out every way.
 */
function outcomes(lines: TableLine[], fixtures: Fixture[]): Map<string, number>[] {
  const all: Map<string, number>[] = [];
  for (let mask = 0; mask < 1 << fixtures.length; mask++) {
    const wins = new Map(lines.map((l) => [l.id, l.wins]));
    fixtures.forEach(({ a, b }, i) => {
      const winner = mask & (1 << i) ? a : b;
      wins.set(winner, wins.get(winner)! + 1);
    });
    all.push(wins);
  }
  return all;
}

/** Whether a team is certainly within the cut, whatever the tiebreaks: fewer than `cut` others level or better. */
const surelyIn = (wins: Map<string, number>, id: string, cut: number) =>
  [...wins].filter(([other, w]) => other !== id && w >= wins.get(id)!).length < cut;
/** Whether a team could be within the cut with the tiebreaks on its side. */
const couldBeIn = (wins: Map<string, number>, id: string, cut: number) =>
  [...wins].filter(([other, w]) => other !== id && w > wins.get(id)!).length < cut;

describe("what a place leads to", () => {
  const lck = seasonById("lol-lck-2026")!;
  const rounds = lck.steps.find((s) => s.key === "rounds-1-2")!;
  test("the cut is the last place that leads anywhere", () => {
    expect(cutOf(rounds)).toBe(6);
    expect(cutOf({ leads: [] })).toBe(0);
  });
  test("a place leads to the band it falls in", () => {
    expect(leadOf(rounds, 1)?.label).toBe("Road to MSI");
    expect(leadOf(rounds, 6)?.label).toBe("Road to MSI");
    expect(leadOf(rounds, 7)).toBeUndefined();
    expect(bandOf({ from: 1, to: 2 })).toBe("1st–2nd");
    expect(bandOf({ from: 3, to: 3 })).toBe("3rd");
  });
  test("a place can lead to more than one thing", () => {
    const road = lck.steps.find((s) => s.key === "road-to-msi")!;
    expect(leadsOf(road, 1).map((l) => l.note)).toEqual(["Bracket Stage"]);
    expect(leadsOf(road, 3)).toEqual([]);
  });
  test("every rule says where it was read", () => {
    for (const season of SEASONS)
      for (const step of season.steps) {
        expect(step.source, `${season.id}/${step.key}`).toMatch(/^https:\/\//);
        for (const lead of step.leads) expect(lead.source).toMatch(/^https:\/\//);
        expect(step.start <= step.end, `${season.id}/${step.key}`).toBe(true);
      }
  });
  test("every step another one leads to exists", () => {
    for (const season of SEASONS)
      for (const step of season.steps) {
        if (step.ref) expect(stepByRef(step.ref), step.ref).toBeDefined();
        for (const lead of step.leads) {
          if (!lead.step) continue;
          const ref = lead.step.includes("/") ? lead.step : `${season.id}/${lead.step}`;
          expect(stepByRef(ref), `${season.id}/${step.key} → ${ref}`).toBeDefined();
        }
      }
  });
  test("every board's slots are filled from steps that exist, and add up", () => {
    for (const season of SEASONS)
      for (const { board } of boardsOf(season)) {
        for (const slot of board.slots)
          if ("step" in slot.fill) expect(stepByRef(slot.fill.step), slot.fill.step).toBeDefined();
        expect(board.regions.map((r) => r.key)).toEqual(
          expect.arrayContaining([...new Set(board.slots.map((s) => s.region))]),
        );
      }
    const worlds = boardsOf(seasonById("lol-lck-2026")!).find((b) => b.board.key === "worlds")!;
    expect(worlds.board.slots).toHaveLength(19);
    const msi = boardsOf(seasonById("lol-lck-2026")!).find((b) => b.board.key === "msi")!;
    expect(msi.board.slots).toHaveLength(11);
    const singapore = boardsOf(seasonById("cs2-major-singapore-2026")!)[0]!.board;
    expect(singapore.slots).toHaveLength(32);
    for (const stage of ["Stage 1", "Stage 2", "Stage 3"])
      expect(singapore.slots.filter((s) => s.stage === stage)).toHaveLength(
        stage === "Stage 1" ? 16 : 8,
      );
  });
});

describe("where a team stands in a table", () => {
  test("a team no one can catch is qualified", () => {
    const lines = [line("a", 9), line("b", 8), line("c", 3), line("d", 2)];
    const fixtures = [{ a: "c", b: "d" }];
    expect(tableStatus(lines, fixtures, 2, "a")?.standing.kind).toBe("qualified");
    expect(tableStatus(lines, fixtures, 2, "b")?.standing.kind).toBe("qualified");
  });
  test("a team that cannot reach the cut even level is out", () => {
    const lines = [line("a", 6), line("b", 6), line("c", 2), line("d", 1)];
    const fixtures = [
      { a: "c", b: "d" },
      { a: "c", b: "a" },
    ];
    expect(tableStatus(lines, fixtures, 2, "d")?.standing.kind).toBe("out");
    expect(tableStatus(lines, fixtures, 2, "c")?.standing.kind).toBe("out");
  });
  test("a team that could finish level with the cut is never out", () => {
    const lines = [line("a", 5), line("b", 4), line("c", 3)];
    const fixtures = [{ a: "c", b: "a" }];
    // c can reach four, level with b: a tiebreak could still put it through.
    expect(tableStatus(lines, fixtures, 2, "c")?.standing.kind).not.toBe("out");
  });
  test("inside the cut, it says by how much", () => {
    const lines = [line("a", 7), line("b", 5), line("c", 3), line("d", 3)];
    const fixtures = [
      { a: "a", b: "b" },
      { a: "c", b: "d" },
      { a: "b", b: "c" },
      { a: "a", b: "d" },
    ];
    const b = tableStatus(lines, fixtures, 2, "b")!;
    expect(b.standing).toEqual({ kind: "in", ahead: 2 });
    expect(b.needs).toBeGreaterThan(0);
    const c = tableStatus(lines, fixtures, 2, "c")!;
    expect(c.standing).toEqual({ kind: "chasing", behind: 2 });
  });
  test("level on the cut is inside it, by nothing", () => {
    const lines = [line("a", 7), line("b", 5), line("c", 5), line("d", 1)];
    const fixtures = [
      { a: "b", b: "c" },
      { a: "a", b: "d" },
    ];
    expect(tableStatus(lines, fixtures, 2, "b")?.standing).toEqual({ kind: "in", ahead: 0 });
  });
  test("every status holds however the series left are played", () => {
    const random = (() => {
      let a = 7;
      return () => (a = (a * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    })();
    for (let round = 0; round < 300; round++) {
      const teams = 4 + Math.floor(random() * 3);
      const ids = Array.from({ length: teams }, (_, i) => `t${i}`);
      const lines = ids.map((id) => line(id, Math.floor(random() * 6)));
      const fixtures: Fixture[] = [];
      const count = 1 + Math.floor(random() * 7);
      for (let i = 0; i < count; i++) {
        const a = ids[Math.floor(random() * teams)]!;
        const b = ids[Math.floor(random() * teams)]!;
        if (a !== b) fixtures.push({ a, b });
      }
      const cut = 1 + Math.floor(random() * (teams - 1));
      const all = outcomes(lines, fixtures);
      for (const id of ids) {
        const status = tableStatus(lines, fixtures, cut, id)!;
        if (status.standing.kind === "qualified")
          expect(all.every((wins) => surelyIn(wins, id, cut))).toBe(true);
        if (status.standing.kind === "out")
          expect(all.some((wins) => couldBeIn(wins, id, cut))).toBe(false);
        if (status.needs !== undefined) {
          const start = lines.find((l) => l.id === id)!.wins;
          const enough = all.filter((wins) => wins.get(id)! - start >= status.needs!);
          expect(enough.every((wins) => surelyIn(wins, id, cut))).toBe(true);
        }
      }
    }
  });
});

describe("the chance to make the cut", () => {
  const lines = [
    line("a", 6),
    line("b", 5),
    line("c", 5),
    line("d", 3),
    line("e", 2),
    line("f", 0),
  ];
  const fixtures: Fixture[] = [
    { a: "a", b: "b" },
    { a: "c", b: "d" },
    { a: "e", b: "f" },
    { a: "b", b: "d" },
    { a: "c", b: "e" },
    { a: "a", b: "f" },
  ];
  test("each chance is between nothing and certainty, and they add up to the places", () => {
    const even = simulate(lines, fixtures, 3, () => 0.5, 2000, 3);
    for (const p of even.values()) {
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(1);
    }
    const sum = [...even.values()].reduce((x, y) => x + y, 0);
    expect(sum).toBeCloseTo(3, 9);
  });
  test("a team that is out has no chance, and one that is in has every chance", () => {
    const even = simulate(lines, fixtures, 3, () => 0.5, 2000, 3);
    expect(even.get("f")).toBe(0);
    expect(tableStatus(lines, fixtures, 3, "f")?.standing.kind).toBe("out");
    const sure = simulate([line("a", 9), line("b", 1)], [], 1, () => 0.5);
    expect(sure.get("a")).toBe(1);
  });
  test("the stronger side's chances follow from the win chance", () => {
    const strong = simulate(
      lines,
      fixtures,
      3,
      (a, b) => (a === "d" ? 0.95 : b === "d" ? 0.05 : 0.5),
      4000,
      5,
    );
    const even = simulate(lines, fixtures, 3, () => 0.5, 4000, 5);
    expect(strong.get("d")!).toBeGreaterThan(even.get("d")!);
  });
  test("the same seed gives the same chances", () => {
    expect(simulate(lines, fixtures, 3, () => 0.6, 500, 9)).toEqual(
      simulate(lines, fixtures, 3, () => 0.6, 500, 9),
    );
  });
});

describe("filling a board", () => {
  const board: Board = {
    key: "b",
    title: "Road to Somewhere",
    step: "x/final",
    regions: [
      { key: "A", name: "A" },
      { key: "B", name: "B" },
    ],
    slots: [
      { region: "A", fill: { step: "x/playoffs", place: 1 }, source: "https://example.org" },
      { region: "A", fill: { step: "x/playoffs", place: 2 }, source: "https://example.org" },
      { region: "B", fill: { text: "Championship points" }, source: "https://example.org" },
    ],
  };
  test("a decided place fills its slot, and a listing confirms it", () => {
    const filled = fillBoard(
      board,
      (step, place) => (step === "x/playoffs" && place === 1 ? "t1" : undefined),
      new Map([["A", ["t1"]]]),
      () => "Playoffs",
    );
    expect(filled[0]).toMatchObject({ team: "t1", confirmed: true, open: "Playoffs 1st" });
    expect(filled[1]).toMatchObject({ team: undefined, confirmed: false, open: "Playoffs 2nd" });
    expect(filled[2]).toMatchObject({ team: undefined, open: "Championship points" });
  });
  test("teams listed at the event take their region's open slots", () => {
    const filled = fillBoard(
      board,
      () => undefined,
      new Map([
        ["A", ["t9"]],
        ["B", ["t5"]],
      ]),
      () => "Playoffs",
    );
    expect(filled.map((f) => f.team)).toEqual(["t9", undefined, "t5"]);
    expect(filled.every((f) => !f.team || f.confirmed)).toBe(true);
  });
  test("a team decided for one slot is not used again", () => {
    const filled = fillBoard(
      board,
      (_, place) => (place === 1 ? "t1" : undefined),
      new Map([["A", ["t1", "t2"]]]),
      () => "Playoffs",
    );
    expect(filled.map((f) => f.team)).toEqual(["t1", "t2", undefined]);
  });
  test("teams that take slots of several stages are not said to start in either", () => {
    const slots = board.slots.map((slot, i) => ({ ...slot, stage: i ? "Play-In" : "Bracket" }));
    const filled = fillBoard(
      { ...board, slots },
      () => undefined,
      new Map([["A", ["t1", "t2"]]]),
      () => "Playoffs",
    );
    expect(filled.map((f) => [f.team, f.slot.stage])).toEqual([
      ["t1", undefined],
      ["t2", undefined],
      [undefined, "Play-In"],
    ]);
  });
});

test("a table that is over says who went on, and nothing where only a tiebreak knows", () => {
  const rows = [
    { id: "a", rank: 1 },
    { id: "b", rank: 2 },
    { id: "c", rank: 2 },
    { id: "d", rank: 4 },
  ];
  const kinds = (went: string[]) => {
    const all = finalStatuses(rows, 2, new Set(went));
    return rows.map((r) => all.get(r.id)?.standing.kind);
  };
  expect(kinds(["a", "c"])).toEqual(["qualified", "out", "qualified", "out"]);
  expect(kinds([])).toEqual(["qualified", undefined, undefined, "out"]);
});

/** A Kiming event, as a source would hand it over, for the matching of steps. */
function event(
  name: string,
  start: string,
  end: string,
  more: Partial<Tournament> = {},
): Tournament {
  return {
    id: name,
    discipline: "lol",
    name,
    short: name,
    series: name.split(" ")[0],
    tier: "S",
    organizer: "",
    location: null,
    start,
    end,
    participantIds: [],
    stages: [],
    provenance: { source: "test", checkedAt: "2026-11-28T00:00:00Z" },
    ...more,
  };
}

describe("which step an event is", () => {
  test("by the league's name, the step's words and its days", () => {
    expect(placeEvent(event("LCK Rounds 1-2 2026", "2026-04-01", "2026-05-31"), SEASONS)).toEqual({
      id: "lol-lck-2026",
      step: "rounds-1-2",
    });
    expect(placeEvent(event("LEC Summer 2026", "2026-07-24", "2026-08-30"), SEASONS)?.step).toBe(
      "summer",
    );
    expect(
      placeEvent(event("LEC Summer Playoffs 2026", "2026-09-05", "2026-09-20"), SEASONS)?.step,
    ).toBe("summer-playoffs");
    expect(
      placeEvent(event("Mid-Season Invitational 2026", "2026-06-27", "2026-07-12"), SEASONS),
    ).toEqual({ id: "lol-intl-2026", step: "msi" });
  });
  test("not at all when the days are another year's", () => {
    expect(placeEvent(event("LCK Rounds 1-2 2025", "2025-04-01", "2025-05-31"), SEASONS)).toBe(
      undefined,
    );
    expect(placeEvent(event("LoL KeSPA Cup 2026", "2026-07-20", "2026-08-18"), SEASONS)).toBe(
      undefined,
    );
  });
  test("a split and its playoffs kept as one event are marked stage by stage", () => {
    const stage = (id: string, name: string, start: string, end: string) => ({
      id,
      name,
      format: "round-robin" as const,
      start,
      end,
      explainer: "",
      rounds: [],
    });
    const mark = placeEvent(
      event("LEC Spring 2026", "2026-03-28", "2026-06-07", {
        stages: [
          stage("s1", "Regular Season", "2026-03-28", "2026-05-10"),
          stage("s2", "Playoffs", "2026-05-23", "2026-06-07"),
        ],
      }),
      SEASONS,
    );
    expect(mark).toEqual({
      id: "lol-lec-2026",
      step: "spring",
      stages: [
        { stage: "s1", step: "spring" },
        { stage: "s2", step: "spring-playoffs" },
      ],
    });
  });
  test("a Counter-Strike Major and a Rocket League open", () => {
    expect(
      placeEvent(
        event("PGL Major Singapore 2026", "2026-11-24", "2026-12-13", { discipline: "cs2" }),
        SEASONS,
      ),
    ).toEqual({ id: "cs2-major-singapore-2026", step: "major" });
    expect(
      placeEvent(
        event("RLCS Club Kick-Off Open EU 2027", "2026-11-20", "2026-11-22", {
          discipline: "rocket-league",
        }),
        SEASONS,
      ),
    ).toEqual({ id: "rl-rlcs-2027", step: "open-eu" });
  });
});

describe("the sources", () => {
  const read = (name: string): unknown =>
    JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));
  test("who played at an international event, by region", () => {
    expect(decodeURIComponent(rostersUrl(["2026 First Stand"])).replaceAll("+", " ")).toContain(
      "OverviewPage IN ('2026 First Stand')",
    );
    const rows = rowsOf<LpRoster>(read("leaguepedia-rosters"));
    expect(rows).toHaveLength(31);
    const msi = rows.filter((r) => r.page === "2026 Mid-Season Invitational");
    expect(msi).toHaveLength(11);
    const regions = msi.map((r) => lolRegionOf(r.region));
    expect(regions.every(Boolean)).toBe(true);
    expect(regions.filter((r) => r === "CBLOL")).toHaveLength(1);
    expect(plainName("LYON (2024 American Team)")).toBe("LYON");
  });
  test("Valve's invitation standings, by region", () => {
    expect(invitationUrl("europe", "2026-11-02")).toBe(
      "https://raw.githubusercontent.com/ValveSoftware/counter-strike_regional_standings/main/invitation/2026/standings_europe_2026_11_02.md",
    );
    const rows = readStandings(
      readFileSync(new URL("./fixtures/valve-invitation-europe.md", import.meta.url), "utf8"),
    );
    expect(rows[0]).toMatchObject({ rank: 1, team: "MOUZ" });
    // The regional rank, not the global one the details link carries.
    expect(rows[2]).toMatchObject({ rank: 3, team: "Aurora" });
  });
});

describe("the sample's season", () => {
  const world = buildSampleWorld();
  const atlas = new Atlas(world);
  const now = Date.parse(world.now);
  const lck = SAMPLE_SEASONS.find((s) => s.id === "lol-lck-2026")!;
  const read = readSeason(atlas, lck, now);
  test("has a step being played, with a table and every team's standing", () => {
    const step = read.steps[read.at]!;
    expect(step.state).toBe("now");
    expect(step.table?.lines.length).toBe(10);
    expect(step.table?.statuses.size).toBe(10);
    expect(read.steps.filter((s) => s.state === "done").map((s) => s.rule.key)).toEqual([
      "cup",
      "first-stand",
    ]);
  });
  test("its finished steps say who earned what", () => {
    const cup = read.steps.find((s) => s.rule.key === "cup")!;
    expect(cup.winner).toBeDefined();
    expect(earned(cup, cup.winner!)?.leads.map((l) => l.label)).toEqual(["First Stand"]);
  });
  test("its boards fill from those places", () => {
    const intl = SAMPLE_SEASONS.find((s) => s.id === "lol-intl-2026")!;
    const stand = intl.own!.find((b) => b.key === "first-stand")!;
    const filled = readBoard(
      stand,
      [read],
      new Map([["LCK", ["lol-geng"]]]),
      (ref) => stepByRef(ref)?.step.name ?? ref,
    );
    const lck = filled.filter((f) => f.slot.region === "LCK");
    expect(lck.map((f) => [f.team, f.confirmed])).toEqual([
      ["lol-geng", true],
      ["lol-bfx", false],
    ]);
    expect(filled.find((f) => f.slot.region === "LEC")?.open).toBe("Versus Playoffs 1st");
  });
});

describe("the Esports World Cup", () => {
  test("a game's event is found by its id, whatever its name", () => {
    expect(
      placeEvent(
        event("Some Odd Name", "2026-08-12", "2026-08-16", {
          id: "ps-serie-10850",
          discipline: "rocket-league",
        }),
        SEASONS,
      ),
    ).toEqual({ id: "ewc-2026", step: "rocket-league" });
    expect(
      placeEvent(
        event("LoL EWC 2026", "2026-07-15", "2026-07-19", { id: "ps-serie-10765" }),
        SEASONS,
      ),
    ).toEqual({ id: "lol-intl-2026", step: "ewc" });
  });
  test("clubs earn their best place in each game, counted from what Kiming has", () => {
    const world = buildSampleWorld();
    const atlas = new Atlas(world);
    const ewc = seasonById("ewc-2026")!;
    const table = clubTable(readSeason(atlas, ewc, Date.parse(world.now)), atlas);
    const falcons = table.find((line) => line.key === "falcons")!;
    // Rocket League won (1000), Counter-Strike 5th–8th (200), and chess: Nakamura 3rd (500),
    // Firouzja's 4th for the same club not counted again.
    expect(falcons.points).toBe(1700);
    expect(falcons.results.map((r) => r.game).sort()).toEqual(["chess", "cs2", "rocket-league"]);
    // Carlsen played for Team Liquid, which has no other team in the sample.
    expect(table.find((line) => line.key === "liquid")?.points).toBe(1000);
    expect(falcons.final).toEqual({ rank: 2, prize: 5_000_000 });
    expect(table[0]!.points).toBeGreaterThanOrEqual(table.at(-1)!.points);
    expect(clubKey("Team Falcons")).toBe(clubKey("Falcons"));
  });
});
