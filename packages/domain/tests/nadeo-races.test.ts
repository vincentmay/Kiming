import { describe, expect, test } from "vite-plus/test";
import {
  type NadeoCup,
  type NadeoLeaderboard,
  type NadeoMatchResults,
  packField,
  raceOf,
  unpackField,
} from "../src/sources/nadeo.ts";

const A = "2a1dd7a0-a4ce-4a1b-a4c0-a9ce0c79837e";
const B = "d7bc002e-4a75-4296-8837-f701ab755956";
const C = "794a286c-44d9-4276-83ce-431cba7bab74";
const D = "1ebe6d48-f2fa-41f9-b396-40be8f39851e";

const cup: NadeoCup = {
  id: 9,
  edition: 1,
  startDate: 1_761_930_000,
  endDate: 1_761_937_200,
  competition: {
    id: 12345,
    liveId: "LID-COMP-x",
    name: "COTD 2025-10-31 #1",
    startDate: 1_761_933_600,
    endDate: 1_761_937_200,
  },
  challenge: { id: 777, name: "q", startDate: 1_761_930_000, endDate: 1_761_930_900 },
};

const qualifier: NadeoLeaderboard = {
  challengeId: 777,
  cardinal: 2400,
  results: [
    { player: B, rank: 2, score: 50_412 },
    { player: A, rank: 1, score: 50_381 },
    { player: C, rank: 3, score: 50_500 },
  ],
};

const division: NadeoMatchResults = {
  matchLiveId: "LID-MTCH-x",
  results: [
    { participant: A, rank: 2, score: 58 },
    { participant: C, rank: 1, score: 59 },
    { participant: B, rank: null, score: null },
    { participant: D, rank: 3, score: 40 },
  ],
};

describe("a cup as the Trackmania rating reads it", () => {
  test("the qualifier in its order with times, then Division 1's places", () => {
    const race = raceOf("cotd", cup, qualifier, division);
    expect(race).toMatchObject({ key: "nadeo-12345", type: "cotd", edition: 1, entrants: 2400 });
    expect(race.at).toBe(1_761_933_600_000);
    expect(race.field).toEqual([
      { driver: A, time: 50_381, place: 2 },
      { driver: B, time: 50_412, place: 0 },
      { driver: C, time: 50_500, place: 1 },
      // In Division 1 without a qualifier time among the fastest kept.
      { driver: D, time: -1, place: 3 },
    ]);
  });

  test("a qualifier alone leaves everyone out of Division 1", () => {
    const race = raceOf("cotw", cup, qualifier, null);
    expect(race.field.map((e) => e.place)).toEqual([null, null, null]);
  });

  test("the field packs into a short text and back", () => {
    const { field } = raceOf("cotd", cup, qualifier, division);
    const text = packField(field);
    expect(unpackField(text)).toEqual(field);
    // 22 characters for each account id, not 36.
    expect(text.length).toBeLessThan(field.length * 36);
    expect(unpackField("")).toEqual([]);
  });

  test("an id that is not an account id is kept as it is", () => {
    const field = [{ driver: "someone", time: 1, place: null }];
    expect(unpackField(packField(field))).toEqual(field);
  });
});
