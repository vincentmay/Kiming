import { readFileSync } from "node:fs";
import { describe, expect, test } from "vite-plus/test";
import type { Match } from "../src/model.ts";
import {
  type Candidate,
  type GridSeriesPage,
  type GridSeriesState,
  type Official,
  bestOfOf,
  dataOf,
  disagreements,
  laidOver,
  lightOfficial,
  pickMatch,
  readGridGame,
  readState,
  seconds,
  seriesOf,
} from "../src/sources/grid.ts";
import { championKeys } from "../src/sources/leaguepedia.ts";

/**
 * The fixtures are not answers GRID gave: without a key GRID answers nothing, not even what its
 * schema is. They are written by hand to GRID's API reference (Central Data's `allSeries`,
 * Series State's `seriesState`), with the fields `SERIES_QUERY` and `STATE_QUERY` ask for, and
 * with the names of League's objectives as GRID's events name them. Once the key is set, a real
 * answer should take their place (see `convex/grid.ts`).
 *
 * A Bo3 of the LCK Cup: GRID names Hanwha Life first, the store names Gen.G first. Gen.G won
 * 2-1; the games come back out of order.
 */
const read = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));
const page = dataOf<GridSeriesPage>(read("grid-series"));
const state = dataOf<{ seriesState: GridSeriesState }>(read("grid-state"))!.seriesState;

const GEN = { id: "ps-team-2882", name: "Gen.G", short: "GEN" };
const HLE = { id: "ps-team-2883", name: "Hanwha Life Esports", short: "HLE" };
const T1 = { id: "ps-team-126061", name: "T1", short: "T1" };
const DK = { id: "ps-team-128217", name: "Dplus KIA", short: "DK" };
/** GRID's ids of the team on each side of the store's match: Gen.G, then Hanwha Life. */
const TEAMS = ["47494", "47557"];

const keys = championKeys({
  data: {
    KSante: { id: "KSante", name: "K'Sante" },
    Kaisa: { id: "Kaisa", name: "Kai'Sa" },
    LeeSin: { id: "LeeSin", name: "Lee Sin" },
    Azir: { id: "Azir", name: "Azir" },
  },
});

describe("the series of Central Data", () => {
  const series = seriesOf(page);

  test("every series is read, with its time as Kiming writes instants", () => {
    expect(series.map((s) => s.id)).toEqual(["2810455", "2810456", "2810470"]);
    expect(series[0]).toEqual({
      id: "2810455",
      tournament: { id: "828471", name: "LCK Cup 2027 - Group Stage", short: "LCK Cup 2027" },
      scheduledAt: "2026-11-21T08:00:00Z",
      bestOf: 3,
      teams: [
        {
          id: "47557",
          name: "Hanwha Life Esports",
          short: "HLE",
          image: "https://cdn.grid.gg/assets/team-logos/hle.png",
        },
        {
          id: "47494",
          name: "Gen.G Esports",
          short: "GEN",
          image: "https://cdn.grid.gg/assets/team-logos/gen.png",
        },
      ],
    });
    expect(series[1]!.bestOf).toBe(5);
  });

  test("a series whose teams are still to be decided has none", () => {
    expect(series[2]!.teams).toEqual([]);
  });

  test("the length of a series from its format", () => {
    expect(bestOfOf({ name: "best-of-5", nameShortened: "Bo5" })).toBe(5);
    expect(bestOfOf({ name: "Best of 1" })).toBe(1);
    expect(bestOfOf(null)).toBe(1);
  });

  test("an answer that carries errors is no answer", () => {
    const refused = {
      errors: [{ message: "Requester unauthorized", extensions: { errorType: "UNAUTHENTICATED" } }],
      data: null,
    };
    expect(dataOf(refused)).toBeNull();
    expect(seriesOf(dataOf<GridSeriesPage>(refused))).toEqual([]);
  });
});

describe("a series found among the store's matches", () => {
  const [hleGen, t1Dk, open] = seriesOf(page);
  const at = Date.parse("2026-11-21T08:00:00Z");
  const pool: Candidate[] = [
    { key: "ps-match-1", at: at + 15 * 60_000, sides: [GEN, HLE] },
    { key: "ps-match-2", at: at + 2.5 * 3600_000, sides: [T1, DK] },
    // The same two teams a week later: another match.
    { key: "ps-match-3", at: at + 7 * 24 * 3600_000, sides: [HLE, GEN] },
  ];

  test("by its two teams at about the same time, whichever way round GRID names them", () => {
    expect(pickMatch(hleGen!, pool)).toEqual({ key: "ps-match-1", order: [1, 0] });
    expect(pickMatch(t1Dk!, pool)).toEqual({ key: "ps-match-2", order: [0, 1] });
  });

  test("not when the teams differ, or the times are hours apart, or a side is undecided", () => {
    expect(pickMatch(t1Dk!, [pool[0]!])).toBeNull();
    expect(pickMatch(hleGen!, [pool[2]!])).toBeNull();
    expect(pickMatch(open!, pool)).toBeNull();
  });

  test("a GRID team already linked is known by its id, whatever its name", () => {
    const renamed = {
      ...hleGen!,
      teams: hleGen!.teams.map((t) => ({ ...t, name: "?", short: "?" })),
    };
    expect(pickMatch(renamed, pool)).toBeNull();
    expect(pickMatch(renamed, pool, { "47557": HLE.id, "47494": GEN.id })).toEqual({
      key: "ps-match-1",
      order: [1, 0],
    });
  });
});

describe("a series as Series State has it", () => {
  const official = readState(state, TEAMS, "2026-11-21T08:00:00Z", { patch: "16.23.1", keys });

  test("finished, with the score by the store's sides", () => {
    expect(official.status).toBe("finished");
    expect(official.score).toEqual([2, 1]);
    expect(official.games?.map((g) => g.label)).toEqual(["Game 1", "Game 2", "Game 3"]);
    expect(official.games?.map((g) => g.winner)).toEqual([0, 1, 0]);
  });

  test("a game: the sides, the kills, the objectives, the gold and the length", () => {
    const first = official.games![0]!;
    expect(first).toMatchObject({
      status: "finished",
      winner: 0,
      // Hanwha Life was on blue: the store's second side.
      firstSide: 1,
      clock: 1885,
      scores: [17, 8],
      // Plates are not towers; the herald is none of these.
      objectives: { towers: [9, 3], dragons: [3, 1], barons: [1, 0], gold: [63980, 54210] },
    });
    // The elder is a dragon.
    expect(official.games![2]!.objectives?.dragons).toEqual([3, 2]);
  });

  test("every player's line, by name, with the champion", () => {
    const lines = official.games![0]!.lines!;
    expect(lines).toHaveLength(10);
    expect(lines.find((l) => l.handle === "Chovy")).toEqual({
      playerId: "",
      handle: "Chovy",
      side: 0,
      kills: 5,
      deaths: 1,
      assists: 7,
      gold: 14520,
      champion: "Orianna",
    });
    expect(lines.filter((l) => l.side === 1).map((l) => l.handle)).toEqual([
      "Zeus",
      "Peanut",
      "Zeka",
      "Viper",
      "Delight",
    ]);
  });

  test("the draft in the order it was made, with pictures where their names are known", () => {
    const draft = official.games![0]!.draft!;
    expect(draft.patch).toBe("16.23.1");
    expect(draft.bans[0]!.map((c) => c.name)).toEqual([
      "Ambessa",
      "Corki",
      "Ashe",
      "Jax",
      "Taliyah",
    ]);
    expect(draft.picks[1]).toEqual([
      { name: "Azir", key: "Azir" },
      { name: "Kai'Sa", key: "Kaisa" },
      { name: "Rell" },
      { name: "Vi" },
      { name: "K'Sante", key: "KSante" },
    ]);
    // A game without draft actions has no draft.
    expect(official.games![1]!.draft).toBeUndefined();
  });

  test("objectives whose names are not understood are left out, not counted as none", () => {
    const game = state.games!.find((g) => g.sequenceNumber === 2)!;
    const odd = {
      ...game,
      teams: game.teams!.map((t) => ({
        ...t,
        objectives: [{ type: "structureDestroyed", completionCount: 5 }],
      })),
    };
    const result = readGridGame(odd, TEAMS);
    expect(result?.objectives).toBeUndefined();
    expect(result?.scores).toEqual([9, 21]);
  });

  test("a game of other teams is not read; a game not begun is only its label", () => {
    expect(readGridGame(state.games![0]!, ["1", "2"])).toBeNull();
    const waiting = {
      sequenceNumber: 4,
      started: false,
      finished: false,
      teams: state.games![0]!.teams,
    };
    expect(readGridGame(waiting, TEAMS)).toEqual({ label: "Game 4", status: "scheduled" });
  });

  test("a series under way", () => {
    const live = readState(
      { ...state, finished: false, games: state.games!.slice(0, 1) },
      TEAMS,
      "2026-11-21T08:00:00Z",
    );
    expect(live.status).toBe("live");
  });

  test("durations", () => {
    expect(seconds("PT31M24.512S")).toBe(1885);
    expect(seconds("PT1H2M")).toBe(3720);
    expect(seconds("PT")).toBeUndefined();
    expect(seconds(null)).toBeUndefined();
  });
});

describe("GRID's record laid over the store's match", () => {
  const official: Official = readState(state, TEAMS, "2026-11-21T08:00:00Z", { keys });
  const match: Match = {
    id: "ps-match-1",
    tournamentId: "ps-serie-9001",
    stageId: "ps-stage-1",
    roundId: "",
    scheduledAt: "2026-11-21T08:15:00Z",
    bestOf: 3,
    status: "finished",
    sides: [{ competitorId: GEN.id }, { competitorId: HLE.id }],
    games: [
      {
        label: "Game 1",
        status: "finished",
        winner: 0,
        // From the lolesports feed: kills a little short, the course of the game.
        scores: [16, 8],
        events: [{ at: 900, side: 0, kind: "tower" }],
        lead: [0, 120, 800],
        // From Leaguepedia: the players identified, and the role.
        lines: [
          {
            playerId: "lol-chovy",
            handle: "Chovy",
            side: 0,
            kills: 5,
            deaths: 1,
            assists: 7,
            role: "Mid",
          },
        ],
      },
      { label: "Game 2", status: "finished", winner: 1 },
      { label: "Game 3", status: "finished", winner: 0 },
    ],
  };

  test("GRID's word stands for what it has; what it lacks is kept", () => {
    const laid = laidOver(match, official);
    expect(laid.scheduledAt).toBe("2026-11-21T08:00:00Z");
    const first = laid.games[0]!;
    expect(first.scores).toEqual([17, 8]);
    expect(first.events).toEqual(match.games[0]!.events);
    expect(first.lead).toEqual([0, 120, 800]);
    expect(first.lines).toHaveLength(10);
    expect(first.lines!.find((l) => l.handle === "Chovy")).toMatchObject({
      playerId: "lol-chovy",
      role: "Mid",
      gold: 14520,
    });
    expect(first.objectives?.towers).toEqual([9, 3]);
  });

  test("a match kept to watch later is given no result", () => {
    const veiled = { ...match, veiled: true, status: "scheduled" as const, games: [] };
    const laid = laidOver(veiled, official);
    expect(laid.status).toBe("scheduled");
    expect(laid.games).toEqual([]);
  });

  test("a series GRID has not finished leaves the games to the live feed", () => {
    const live = { ...match, status: "live" as const };
    expect(laidOver(live, { ...official, status: "live" })).toBe(live);
    const waiting = { ...match, status: "scheduled" as const, games: [] };
    expect(laidOver(waiting, { scheduledAt: "2026-11-21T09:00:00Z", status: "scheduled" })).toEqual(
      {
        ...waiting,
        scheduledAt: "2026-11-21T09:00:00Z",
      },
    );
  });

  test("an event's page gets the games without their inside", () => {
    const light = lightOfficial(official);
    expect(light.games![0]!.lines).toBeUndefined();
    expect(light.games![0]!.draft).toBeUndefined();
    expect(light.games![0]!.winner).toBe(0);
  });
});

describe("where the two disagree", () => {
  const official = readState(state, TEAMS, "2026-11-21T08:00:00Z");
  const base: Match = {
    id: "ps-match-1",
    tournamentId: "e",
    stageId: "s",
    roundId: "",
    scheduledAt: "2026-11-21T08:00:00Z",
    bestOf: 3,
    status: "finished",
    sides: [{ competitorId: GEN.id }, { competitorId: HLE.id }],
    games: [0, 1, 0].map((winner, i) => ({
      label: `Game ${i + 1}`,
      status: "finished" as const,
      winner,
    })),
  };

  test("nothing, where they agree", () => {
    expect(disagreements(base, official)).toEqual([]);
  });

  test("who won a game", () => {
    const other = { ...base, games: base.games.map((g, i) => (i === 2 ? { ...g, winner: 1 } : g)) };
    expect(disagreements(other, official)).toEqual(["games won by 011, officially 010"]);
  });

  test("the start time of a match still to come, by more than a quarter of an hour", () => {
    const soon = { ...base, status: "scheduled" as const, games: [] };
    const moved: Official = { scheduledAt: "2026-11-21T09:00:00Z", status: "scheduled" };
    expect(disagreements(soon, moved)).toEqual([
      "start 2026-11-21T08:00:00Z, officially 2026-11-21T09:00:00Z",
    ]);
    expect(disagreements(soon, { ...moved, scheduledAt: "2026-11-21T08:10:00Z" })).toEqual([]);
  });
});
