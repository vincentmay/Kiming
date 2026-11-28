import { readFileSync } from "node:fs";
import { describe, expect, test } from "vite-plus/test";
import {
  type BcGroup,
  type BcReplay,
  type BcReplaySummary,
  type Lineup,
  alignReplays,
  blueOf,
  groupsUrl,
  mentions,
  readReplay,
  replaysUrl,
  searchTerms,
  seriesGroup,
} from "../src/sources/ballchasing.ts";

/**
 * Answers shaped like ballchasing.com's documented ones (ballchasing.com/doc/api): the groups
 * made on a day of an RLCS open, the replays of one series, and one replay read whole.
 */
const read = <T>(name: string): T =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8")) as T;
const groups = read<{ list: BcGroup[] }>("ballchasing-groups").list;
const replays = read<{ list: BcReplaySummary[] }>("ballchasing-replays").list;
const replay = read<BcReplay>("ballchasing-replay");

// The series as Kiming knows it from PandaScore: Karmine Corp first, and the players it has.
const sides: Lineup[] = [
  {
    name: "Karmine Corp",
    short: "KC",
    players: [
      { id: "ps-player-1", handle: "Vatira" },
      { id: "ps-player-2", handle: "Atow." },
      { id: "ps-player-3", handle: "Juicy" },
    ],
  },
  {
    name: "Rule One",
    short: "R1",
    players: [
      { id: "ps-player-4", handle: "Rw9" },
      { id: "ps-player-5", handle: "Kiileerrz" },
      { id: "ps-player-6", handle: "trk511" },
    ],
  },
];
const won = (...winners: number[]) => winners.map((winner) => ({ status: "finished", winner }));

describe("finding a series' group", () => {
  test("the searches: the teams' names, then their short names", () => {
    expect(searchTerms(sides)).toEqual(["Karmine Corp", "Rule One", "KC", "R1"]);
    const url = new URL(groupsUrl("KC", Date.UTC(2026, 10, 21, 3), Date.UTC(2026, 10, 25, 15)));
    expect(url.pathname).toBe("/api/groups");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      name: "KC",
      "created-after": "2026-11-21T03:00:00Z",
      "created-before": "2026-11-25T15:00:00Z",
      count: "50",
      "sort-by": "created",
      "sort-dir": "asc",
    });
    expect(new URL(replaysUrl("kc-vs-r1-uqtk2")).searchParams.get("group")).toBe("kc-vs-r1-uqtk2");
  });

  test("the group is one that names both teams, by name or short name as a word", () => {
    expect(seriesGroup(groups, sides)?.id).toBe("kc-vs-r1-uqtk2");
    expect(mentions("KARMINE CORP vs Rule One", sides[0]!)).toBe(true);
    // "KC" inside another word is not Karmine Corp.
    expect(mentions("KCX Weekly", sides[0]!)).toBe(false);
    expect(seriesGroup(groups.slice(2), sides)).toBeUndefined();
  });
});

describe("the replays of a series", () => {
  test("each side is told by its name and its players, whatever colour it played", () => {
    expect(blueOf(replays[0]!, sides)).toBe(0);
    expect(blueOf(replays[2]!, sides)).toBe(1);
  });

  test("in the order of the games, the same game uploaded twice and an abandoned one left out", () => {
    expect(alignReplays(replays, sides, won(0, 1, 0, 0))).toEqual([
      { index: 0, id: "r-1", blue: 0 },
      { index: 1, id: "r-2", blue: 1 },
      { index: 2, id: "r-3", blue: 1 },
      { index: 3, id: "r-4", blue: 0 },
    ]);
  });

  test("replays that tell another story are not taken", () => {
    // A game Kiming has won by the other team.
    expect(alignReplays(replays, sides, won(0, 1, 1, 0))).toBeNull();
    // More games than replays.
    expect(alignReplays(replays, sides, won(0, 1, 0, 1, 0))).toBeNull();
  });
});

describe("a replay read whole", () => {
  test("a line for every player, by Kiming's sides, with goals, saves, shots, score and boost", () => {
    const game = readReplay(replay, 0, sides)!;
    expect(game.scores).toEqual([5, 4]);
    expect(game.clock).toBe(373);
    expect(game.detail).toBe("Overtime");
    expect(game.lines?.[0]).toEqual({
      playerId: "ps-player-1",
      handle: "Vatira",
      side: 0,
      kills: 1,
      deaths: 0,
      assists: 1,
      goals: 2,
      saves: 3,
      shots: 5,
      score: 642,
      boost: 413,
    });
    expect(game.lines?.map((l) => [l.side, l.playerId, l.handle])).toEqual([
      [0, "ps-player-1", "Vatira"],
      [0, "ps-player-2", "Atow."],
      [0, "ps-player-3", "Juicy"],
      [1, "ps-player-4", "Rw9"],
      [1, "ps-player-5", "Kiileerrz"],
      [1, "", "Sub Guy"],
    ]);
  });

  test("with the colours the other way round, the lines and goals follow the sides", () => {
    const game = readReplay(replay, 1, sides)!;
    expect(game.scores).toEqual([4, 5]);
    expect(game.lines?.filter((l) => l.side === 1).map((l) => l.handle)).toEqual([
      "Vatira",
      "Atow.",
      "Juicy",
    ]);
  });

  test("a replay ballchasing has not read yet gives nothing", () => {
    expect(readReplay({ ...replay, status: "pending" }, 0, sides)).toBeNull();
  });
});
