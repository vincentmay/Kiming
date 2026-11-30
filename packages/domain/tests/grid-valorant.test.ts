import { describe, expect, test } from "vite-plus/test";
import type { Match } from "../src/model.ts";
import {
  type GridSeriesState,
  SERIES_QUERY,
  VALORANT_STATE_QUERY,
  laidOver,
  readState,
  readValorantGame,
  seriesQuery,
  titleOf,
} from "../src/sources/grid.ts";

/**
 * Valorant from GRID (added 2026-11-30). Like League's, the fixtures are not answers GRID gave:
 * the key lives only on the deployment. They are written by hand to GRID's Series State
 * reference with the fields `VALORANT_STATE_QUERY` asks for. A Bo3 of VCT EMEA: GRID names Team
 * Heretics first, the store names Fnatic first; Fnatic won 2-1.
 */

const player = (id: string, name: string, k: number, d: number, a: number, agent: string) => ({
  id,
  name,
  kills: k,
  deaths: d,
  killAssistsGiven: a,
  character: { name: agent },
});

const map = (n: number, name: string | null, th: number, fnc: number, finished = true) => ({
  sequenceNumber: n,
  started: true,
  finished,
  map: name ? { name } : null,
  teams: [
    {
      id: "th",
      name: "Team Heretics",
      won: finished && th > fnc,
      score: th,
      players: [player("p1", "Boo", 14, 15, 6, "Omen")],
    },
    {
      id: "fnc",
      name: "FNATIC",
      won: finished && fnc > th,
      score: fnc,
      players: [
        player("p2", "Boaster", 12, 13, 9, "Astra"),
        player("p3", "kaajak", 22, 14, 3, "Jett"),
      ],
    },
  ],
});

const STATE: GridSeriesState = {
  id: "2700001",
  started: true,
  finished: true,
  teams: [
    { id: "th", name: "Team Heretics", won: false, score: 1 },
    { id: "fnc", name: "FNATIC", won: true, score: 2 },
  ],
  // Out of order, as League's games come back.
  games: [map(3, "Lotus", 9, 13), map(1, "Ascent", 13, 11), map(2, null, 7, 13)],
};

describe("Valorant from GRID", () => {
  test("its title is found by name, and its series asked for by that id", () => {
    const titles = {
      titles: [
        { id: "3", name: "League of Legends", nameShortened: "LoL" },
        { id: "25", name: "VALORANT", nameShortened: "VAL" },
      ],
    };
    expect(titleOf(titles, /^valorant$/i)).toBe("25");
    expect(titleOf(null, /^valorant$/i)).toBeUndefined();
    expect(seriesQuery("25")).toContain('titleIds: { in: ["25"] }');
    expect(SERIES_QUERY).toContain('titleIds: { in: ["3"] }');
    expect(VALORANT_STATE_QUERY).toContain("map { name }");
  });

  test("a map: its name, the rounds of each side, who won, and every line with its agent", () => {
    const game = readValorantGame(map(1, "Ascent", 13, 11), ["fnc", "th"]);
    expect(game).toMatchObject({
      label: "Ascent",
      status: "finished",
      winner: 1,
      scores: [11, 13],
    });
    expect(game?.lines).toEqual([
      {
        playerId: "",
        handle: "Boaster",
        side: 0,
        kills: 12,
        deaths: 13,
        assists: 9,
        champion: "Astra",
      },
      {
        playerId: "",
        handle: "kaajak",
        side: 0,
        kills: 22,
        deaths: 14,
        assists: 3,
        champion: "Jett",
      },
      { playerId: "", handle: "Boo", side: 1, kills: 14, deaths: 15, assists: 6, champion: "Omen" },
    ]);
    // Not these two teams: not read.
    expect(readValorantGame(map(1, "Ascent", 13, 11), ["fnc", "liquid"])).toBeNull();
    // A map without a name keeps its number; one under way says nothing of a winner.
    expect(readValorantGame(map(2, null, 5, 4, false), ["fnc", "th"])).toMatchObject({
      label: "Map 2",
      status: "live",
      scores: [4, 5],
    });
    expect(readValorantGame(map(2, null, 5, 4, false), ["fnc", "th"])?.winner).toBeUndefined();
  });

  test("a series is read as Valorant only when told so", () => {
    const official = readState(STATE, ["fnc", "th"], "2026-11-28T16:00:00Z", undefined, "valorant");
    expect(official.score).toEqual([2, 1]);
    expect(official.games?.map((g) => [g.label, g.winner, g.scores])).toEqual([
      ["Ascent", 1, [11, 13]],
      ["Map 2", 0, [13, 7]],
      ["Lotus", 0, [13, 9]],
    ]);
    // Read as League, a map has no round score and is a "Game".
    const asLeague = readState(STATE, ["fnc", "th"], "2026-11-28T16:00:00Z");
    expect(asLeague.games?.[0]?.label).toBe("Game 1");
  });

  test("laid over the match: the maps' names where the store has only numbers", () => {
    const match: Match = {
      id: "ps-match-9",
      tournamentId: "ps-serie-1",
      stageId: "ps-stage-1",
      roundId: "",
      scheduledAt: "2026-11-28T16:00:00Z",
      bestOf: 3,
      status: "finished",
      sides: [{ competitorId: "ps-team-fnc" }, { competitorId: "ps-team-th" }],
      games: [1, 0, 0].map((winner, i) => ({
        label: `Map ${i + 1}`,
        status: "finished" as const,
        winner,
      })),
    };
    const official = readState(STATE, ["fnc", "th"], match.scheduledAt, undefined, "valorant");
    const laid = laidOver(match, official);
    expect(laid.games.map((g) => g.label)).toEqual(["Ascent", "Map 2", "Lotus"]);
    expect(laid.games[0]?.scores).toEqual([11, 13]);
    expect(laid.games[2]?.lines).toHaveLength(3);
  });
});
