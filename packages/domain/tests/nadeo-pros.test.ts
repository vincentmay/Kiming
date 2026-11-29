import { describe, expect, test } from "vite-plus/test";
import {
  type NadeoCompetition,
  type NadeoRound,
  type ProRead,
  mapCompetition,
  proEvent,
  proMatchId,
  tmioCountry,
  tmioZonePath,
  webAddress,
  zoneCountry,
} from "../src/sources/nadeo.ts";

const A = "34c6cbff-c169-4f75-9998-2c73b8ee3673";
const B = "05477e79-25fd-48c2-84c7-e1621aa46517";
const C = "8bca7c81-86b9-4cc6-a99c-8be6bd87e51c";
const D = "b05db0f8-d845-47d2-b0e5-795717038ac6";

/**
 * The OverDrive Major of 2026-11-22 as trackmania.io showed it on 2026-11-29 (competition
 * 46796): the competition's fields, two of its nine rounds, and one match's results, in the
 * shapes of Nadeo's Meet API that trackmania.io passes on. Cut down by hand.
 */
const competition: NadeoCompetition = {
  id: 46796,
  liveId: "LID-COMP-p5pmspt4ypembpy",
  name: "OverDrive 2026 Major",
  description: "OverDrive League 2026 Major",
  startDate: 1795269600,
  endDate: 1795373400,
  participantType: "TEAM",
  clubId: 129512,
  logoUrl:
    "https://trackmania-prod-club-public.s3.eu-west-1.amazonaws.com/competitions/club/1/logo/x.png",
};

const rounds: NadeoRound[] = [
  { id: 102379, position: 1, name: "Round 2", startDate: 1795272600, endDate: 1795276200 },
  { id: 102378, position: 0, name: "Round 1", startDate: 1795269600, endDate: 1795272600 },
];

const read = (extra: Partial<ProRead> = {}): ProRead => ({
  competition,
  rounds,
  matches: {
    "102378": [
      {
        id: 147272,
        name: "Round 1 - 1",
        clubMatchLiveId: "x",
        position: 0,
        isCompleted: true,
      },
      { id: 147273, name: "Round 1 - 2", clubMatchLiveId: "y", position: 1, isCompleted: true },
    ],
    "102379": [
      { id: 147276, name: "Round 2 - 1", clubMatchLiveId: "z", position: 0, isCompleted: false },
    ],
  },
  results: {
    "147272": {
      matchLiveId: "x",
      results: [
        { participant: A, rank: 2, score: 0, zone: "World|Europe|France|Hauts-de-France|Nord" },
        { participant: B, rank: 1, score: 3, zone: "World|Europe|Germany|Sachsen|Dresden" },
        { participant: C, rank: 3, score: 0 },
        // A team's own line, where a source gives one, is no driver.
        { participant: "rnboi", rank: 1, score: 3 },
      ],
    },
  },
  names: { [A]: "NablaTM", [B]: "GranaDy." },
  ...extra,
});

const NOW = Date.UTC(2026, 10, 29, 12, 0);

describe("the professionals' online events", () => {
  test("known by name; the rest of the community's competitions are not", () => {
    expect(proEvent("OverDrive 2026 Major")?.tier).toBe("A");
    expect(proEvent("ODL Div 1 Week 3")?.tier).toBe("B");
    expect(proEvent("ODL Div 2 Week 3")?.tier).toBe("C");
    expect(proEvent("OverDrive EMEA OQ 5")?.tier).toBe("B");
    expect(proEvent("TM SUMMIT - EMEA")?.tier).toBe("A");
    expect(proEvent("[Q] EWC 26: Europe")?.organizer).toBe("Esports World Cup");
    expect(proEvent("[Q] ENC 26: EU West")?.organizer).toBe("Esports Nations Cup");
    expect(proEvent("$o$f80Baltic Weekly #2")).toBeUndefined();
  });

  test("an event: a stage for each round in order, a match for each match read", () => {
    const { tournament, matches, players } = mapCompetition(read(), NOW);
    expect(tournament.id).toBe("nadeo-46796");
    expect(tournament.tier).toBe("A");
    expect(tournament.organizer).toBe("OverDrive");
    expect(tournament.image).toBe(competition.logoUrl);
    expect(tournament.start).toBe("2026-11-21");
    expect(tournament.stages.map((s) => s.name)).toEqual(["Round 1", "Round 2"]);
    expect(tournament.stages[0]!.rounds[0]!.matchIds).toEqual([
      proMatchId(46796, 147272),
      proMatchId(46796, 147273),
    ]);
    // Only the match whose results were read is handed over; the others stay as they are.
    expect(matches).toHaveLength(1);
    const m = matches[0]!;
    expect(m.sides.map((s) => s.competitorId)).toEqual([`nadeo-${B}`, `nadeo-${A}`, `nadeo-${C}`]);
    expect(m.ranking).toEqual([0, 1, 2]);
    expect(m.status).toBe("finished");
    expect(players.map((p) => p.handle)).toEqual(["NablaTM", "GranaDy.", "Driver 8bca7c"]);
    expect(players.find((p) => p.id === `nadeo-${B}`)?.country).toBe("DE");
    // No race format is claimed: Nadeo does not say how a round is raced.
    expect(tournament.stages.every((s) => s.format === "rounds" && !s.rules)).toBe(true);
  });

  test("drivers met in earlier reads stay in the event", () => {
    const { tournament } = mapCompetition(read({ drivers: [D] }), NOW);
    expect(tournament.participantIds).toContain(`nadeo-${D}`);
  });

  test("a country from trackmania.io where Nadeo gives no zone", () => {
    const { players } = mapCompetition(read({ countries: { [C]: "FR" } }), NOW);
    expect(players.find((p) => p.id === `nadeo-${C}`)?.country).toBe("FR");
  });
});

describe("zones and addresses", () => {
  test("a zone's country is the first part of its path that names one", () => {
    expect(zoneCountry("World|Europe|France|Île-de-France")).toBe("FR");
    expect(zoneCountry("Europe|Netherlands|Noord-Holland")).toBe("NL");
    expect(zoneCountry("World|North America|United States|Georgia")).toBe("US");
    expect(zoneCountry("World|Europe")).toBeUndefined();
  });

  test("trackmania.io's zone from the town up is a path from the world down", () => {
    const zone = {
      name: "Berlin",
      parent: {
        name: "Germany",
        flag: "GER",
        parent: { name: "Europe", parent: { name: "World" } },
      },
    };
    expect(tmioZonePath(zone)).toBe("World|Europe|Germany|Berlin");
    expect(zoneCountry(tmioZonePath(zone))).toBe("DE");
    expect(tmioCountry(zone)).toBe("DE");
    // A country's name the runtime would not know: its three letters.
    expect(
      tmioCountry({ name: "Somewhere", flag: "NED", parent: { name: "Europe", flag: "europe" } }),
    ).toBe("NL");
  });

  test("only a web address over https is a picture", () => {
    expect(webAddress(" https://a.b/c.png ")).toBe("https://a.b/c.png");
    expect(webAddress("/cimg/abc")).toBeUndefined();
    expect(webAddress(null)).toBeUndefined();
  });
});

describe("countries by name", () => {
  test("today's codes, not retired ones that share the name", () => {
    expect(zoneCountry("World|Europe|Germany")).toBe("DE");
    expect(zoneCountry("World|Europe|Serbia")).toBe("RS");
    expect(zoneCountry("World|Asia|Vietnam")).toBe("VN");
    expect(zoneCountry("World|Asia|Yemen")).toBe("YE");
    expect(zoneCountry("World|Africa|Zimbabwe")).toBe("ZW");
  });
});
