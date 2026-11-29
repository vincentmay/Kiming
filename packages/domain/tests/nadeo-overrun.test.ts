import { describe, expect, test } from "vite-plus/test";
import {
  type NadeoCup,
  type NadeoLeaderboard,
  type NadeoMatchResults,
  OVERRUN,
  divisionId,
  mapCup,
  stateAt,
  updateKnockout,
} from "../src/sources/nadeo.ts";
import fixture from "./fixtures/nadeo-cup.json" with { type: "json" };

/**
 * A race is not over by the clock while its results leave drivers without a place. The Cup of
 * the Day of 2026-11-29 was called over at its planned end with 59 of 64 placed, and was never
 * read again.
 */

const cup = (fixture.cups.COTDs as NadeoCup[])[0]!;
const qualifier = fixture.qualifier as NadeoLeaderboard;
const results = fixture.results as NadeoMatchResults;
const end = cup.competition.endDate;
// The two best not yet placed, the others out.
const partial: NadeoMatchResults = {
  ...results,
  results: results.results.map((r) => ({ ...r, rank: r.rank && r.rank > 2 ? r.rank : null })),
};

describe("a race past its planned end", () => {
  test("a time attack ends with its clock; a race only once all are placed or long after", () => {
    expect(stateAt(end * 1000 + 1, 0, end, false)).toBe("finished");
    expect(stateAt(end * 1000 + 1, 0, end, false, true)).toBe("live");
    expect(stateAt(end * 1000 + OVERRUN - 1, 0, end, false, true)).toBe("live");
    expect(stateAt(end * 1000 + OVERRUN, 0, end, false, true)).toBe("finished");
    expect(stateAt(end * 1000 - 1, 0, end, true, true)).toBe("finished");
  });

  test("Division 1 with two still to place is raced on after its end, with those out in order", () => {
    const now = end * 1000 + 10 * 60_000;
    const mapped = mapCup({ type: "cotd", cup, qualifier, division: partial }, now);
    const d1 = mapped.matches.find((m) => m.id === divisionId(cup.competition.id))!;
    expect(d1.status).toBe("live");
    expect(d1.ranking?.length).toBe(d1.sides.length - 2);
    // No podium is said while the top is not placed.
    expect(mapped.tournament.placements).toBeUndefined();
    // The look that finds everyone placed ends it.
    expect(updateKnockout(d1, results, now + 5 * 60_000, end).status).toBe("finished");
  });

  test("long past its end, it is over with only the places known, and no winner made up", () => {
    const now = end * 1000 + OVERRUN + 60_000;
    const mapped = mapCup({ type: "cotd", cup, qualifier, division: partial }, now);
    const d1 = mapped.matches.find((m) => m.id === divisionId(cup.competition.id))!;
    expect(d1.status).toBe("finished");
    expect(d1.ranking?.length).toBe(d1.sides.length - 2);
    expect(mapped.tournament.placements).toBeUndefined();
  });
});
