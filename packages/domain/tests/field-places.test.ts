import { describe, expect, test } from "vite-plus/test";
import {
  Atlas,
  type Match,
  type Stage,
  type World,
  fieldPlaces,
  readEvent,
  winnerOf,
} from "../src/index.ts";
import { disciplines } from "../src/sample/disciplines.ts";

/**
 * A Trackmania field raced until one is left. Its ranking lists those out, the best of them
 * first; a source that stopped reading before the last were placed leaves them out of it. The
 * Cup of the Day of 2026-11-29 was kept so: 59 of 64 placed, and its sixth was read as its winner.
 */

const NOW = Date.parse("2026-11-29T23:00:00Z");
const drivers = Array.from({ length: 8 }, (_, i) => `D${i + 1}`);

function race(ranking: number[]): Match {
  return {
    id: "ko",
    tournamentId: "cotd",
    stageId: "division-1",
    roundId: "division-1",
    scheduledAt: "2026-11-29T18:16:30Z",
    bestOf: 1,
    status: "finished",
    sides: drivers.map((competitorId) => ({ competitorId })),
    games: [{ label: "Track of the day", status: "finished" }],
    ranking,
  };
}

function atlasOf(match: Match): Atlas {
  const stage: Stage = {
    id: "division-1",
    name: "Division 1",
    format: "cup",
    start: "2026-11-29",
    end: "2026-11-29",
    explainer: "",
    rules: { advancePerMatch: 1, race: "knockout" },
    rounds: [{ id: "division-1", name: "Division 1", short: "D1", matchIds: [match.id] }],
  };
  const world: World = {
    now: new Date(NOW).toISOString(),
    disciplines,
    organizations: [],
    competitors: drivers.map((id) => ({
      kind: "player",
      id,
      discipline: "trackmania",
      handle: id,
      country: "",
    })),
    stints: [],
    tournaments: [
      {
        id: "cotd",
        discipline: "trackmania",
        name: "Cup of the Day",
        short: "COTD",
        tier: "B",
        organizer: "Nadeo",
        location: null,
        start: "2026-11-29",
        end: "2026-11-29",
        participantIds: drivers,
        stages: [stage],
        provenance: { source: "test", checkedAt: new Date(NOW).toISOString() },
      },
    ],
    matches: [match],
    follows: [],
    rankings: [],
  };
  return new Atlas(world);
}

const placesIn = (match: Match) => {
  const fates = readEvent(atlasOf(match), "cotd", NOW)!.steps.at(-1)!.pools[0]!.fates;
  return Object.fromEntries(
    Object.entries(fates).flatMap(([id, fate]) => (fate.place ? [[id, fate.place]] : [])),
  );
};

describe("the places of a field", () => {
  test("a whole ranking: its first won", () => {
    const m = race([3, 1, 0, 2, 4, 5, 6, 7]);
    expect(fieldPlaces(m)[0]).toEqual({ index: 3, place: 1 });
    expect(winnerOf(m)).toBe(3);
    expect(placesIn(m)).toMatchObject({ D4: "1st", D2: "2nd", D1: "3rd", D8: "8th" });
  });

  test("three not placed: the first placed is fourth, and nobody is said to have won", () => {
    const m = race([0, 5, 6, 7, 2]);
    expect(fieldPlaces(m).map((p) => p.place)).toEqual([4, 5, 6, 7, 8]);
    expect(winnerOf(m)).toBeUndefined();
    const places = placesIn(m);
    expect(places).toEqual({ D1: "4th", D6: "5th", D7: "6th", D8: "7th", D3: "8th" });
    expect(Object.values(places)).not.toContain("1st");
  });

  test("all but one placed: the one left won", () => {
    const m = race([1, 2, 3, 4, 5, 6, 7]);
    expect(winnerOf(m)).toBe(0);
    expect(placesIn(m)).toMatchObject({ D1: "1st", D2: "2nd", D8: "8th" });
  });
});
