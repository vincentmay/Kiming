import { describe, expect, test } from "vite-plus/test";
import { Atlas } from "../src/derive.ts";
import { readEvent } from "../src/format/read.ts";
import type { World } from "../src/model.ts";
import { disciplines } from "../src/sample/disciplines.ts";
import {
  type CupRead,
  type NadeoCup,
  type NadeoLeaderboard,
  type NadeoMatchResults,
  competitionOf,
  crossplay,
  divisionId,
  isUnnamed,
  mapCup,
  plainName,
  qualifierId,
  tierOf,
  unnamed,
  updateKnockout,
  zoneCountry,
} from "../src/sources/nadeo.ts";
import { raceTime } from "../src/time.ts";
import fixture from "./fixtures/nadeo-cup.json" with { type: "json" };

// The fixture is hand-made in the shapes webservices.openplanet.dev documents, not recorded.
const cups = fixture.cups.COTDs as NadeoCup[];
const cup = cups[0]!;
const qualifier = fixture.qualifier as NadeoLeaderboard;
const results = fixture.results as NadeoMatchResults;

/** An instant in the cup, from its start. */
const at = (iso: string) => Date.parse(iso);
const AFTER = at("2026-11-28T21:00:00Z");
const DURING = at("2026-11-28T18:40:00Z");

const read = (extra: Partial<CupRead> = {}): CupRead => ({
  type: "cotd",
  cup,
  qualifier,
  division: results,
  track: "Lunar Spillway",
  ...extra,
});

describe("Nadeo's cups", () => {
  test("only the cup everyone plays is kept", () => {
    expect(crossplay(cups).map((c) => c.competition.id)).toEqual([41890]);
  });

  test("tiers: the evening Cup of the Day and the weekly cup are B, the Elite Cup A", () => {
    expect(tierOf("cotd", cup)).toBe("B");
    expect(tierOf("cotd", { ...cup, edition: 2 })).toBe("C");
    expect(tierOf("cotw", cup)).toBe("B");
    const elite = { ...cup, competition: { ...cup.competition, name: "COTW Elite Cup #4" } };
    expect(tierOf("cotw", elite)).toBe("A");
  });

  test("a zone's third part is its country", () => {
    expect(zoneCountry("World|Europe|France|Île-de-France|Yvelines")).toBe("FR");
    expect(zoneCountry("World|Europe|United Kingdom|England")).toBe("GB");
    expect(zoneCountry("World|North America|United States|Wisconsin")).toBe("US");
    expect(zoneCountry("World|Europe|Czechia|Středočeský kraj")).toBe("CZ");
    expect(zoneCountry("World|Asia|Brunei")).toBe("BN");
    expect(zoneCountry("World|Europe")).toBeUndefined();
    expect(zoneCountry("World")).toBeUndefined();
    expect(zoneCountry(null)).toBeUndefined();
  });

  test("track names lose their colour and style codes", () => {
    expect(plainName("$o$f80Lunar $iSpill$$way")).toBe("Lunar Spill$way");
    expect(plainName("$l[https://x.y]Link$l  Track")).toBe("Link Track");
  });

  test("times are written as racers write them", () => {
    expect(raceTime(38_106)).toBe("38.106");
    expect(raceTime(62_345)).toBe("1:02.345");
    expect(raceTime(-1)).toBe("–");
  });

  test("ids name the cup and its two matches", () => {
    expect(qualifierId(41890)).toBe("nadeo-41890-q");
    expect(divisionId(41890)).toBe("nadeo-41890-d1");
    expect(competitionOf("nadeo-41890-d1")).toBe(41890);
    expect(competitionOf("nadeo-41890")).toBeUndefined();
  });
});

describe("a Cup of the Day that is over", () => {
  const mapped = mapCup(
    read({ names: { "d46fb45d-d422-47c9-9785-67270a311e25": "Hylis" } }),
    AFTER,
  );
  const t = mapped.tournament;

  test("is an event of Trackmania with a qualifier and Division 1", () => {
    expect(t).toMatchObject({
      id: "nadeo-41890",
      discipline: "trackmania",
      name: "Cup of the Day, 28 Nov 2026",
      short: "Cup of the Day",
      tier: "B",
      organizer: "Nadeo",
      location: null,
      start: "2026-11-28",
      end: "2026-11-28",
    });
    expect(t.stages.map((s) => [s.id, s.format, s.rules?.race])).toEqual([
      ["qualifier", "cup", "time-attack"],
      ["division-1", "cup", "knockout"],
    ]);
    expect(t.stages[0]!.explainer).toContain("3,404 drivers");
    expect(t.participantIds).toHaveLength(6);
  });

  test("the qualifier is a field in order of time", () => {
    const q = mapped.matches.find((m) => m.id === "nadeo-41890-q")!;
    expect(q.status).toBe("finished");
    expect(q.scheduledAt).toBe("2026-11-28T18:01:00Z");
    expect(q.sides[0]!.competitorId).toBe("nadeo-b90e91eb-bd87-41fd-8c69-6560dbeedd2e");
    expect(q.games[0]!.times).toEqual([38106, 38156, 38206, 38251, 38252, 38264]);
    expect(q.games[0]!.label).toBe("Lunar Spillway");
    expect(q.ranking).toEqual([0, 1, 2, 3, 4, 5]);
  });

  test("Division 1 keeps the qualifying order and says who finished where", () => {
    const d = mapped.matches.find((m) => m.id === "nadeo-41890-d1")!;
    expect(d.status).toBe("finished");
    expect(d.sides.map((s) => s.competitorId)).toEqual(
      mapped.matches[0]!.sides.map((s) => s.competitorId),
    );
    // Third qualifier won, then the first, the fifth, the second, the sixth and the fourth.
    expect(d.ranking).toEqual([2, 0, 4, 1, 5, 3]);
    expect(t.placements?.map((p) => [p.place, p.competitorIds[0]])).toEqual([
      ["1st", "nadeo-d46fb45d-d422-47c9-9785-67270a311e25"],
      ["2nd", "nadeo-b90e91eb-bd87-41fd-8c69-6560dbeedd2e"],
      ["3rd", "nadeo-70bd004b-b948-4a9c-9013-4282487f035b"],
    ]);
  });

  test("drivers have the names known, their countries from the qualifier's zones", () => {
    const byId = new Map(mapped.players.map((p) => [p.id, p]));
    const hylis = byId.get("nadeo-d46fb45d-d422-47c9-9785-67270a311e25")!;
    expect(hylis).toMatchObject({ kind: "player", handle: "Hylis", country: "CZ" });
    const other = byId.get("nadeo-b90e91eb-bd87-41fd-8c69-6560dbeedd2e")!;
    expect(other.handle).toBe("Driver b90e91");
    expect(isUnnamed(other.handle)).toBe(true);
    expect(isUnnamed("Hylis")).toBe(false);
    expect(other.country).toBe("PL");
    expect(unnamed("5c78b27a-908e-41f5-bce7-09e4367dbc0d")).toBe("Driver 5c78b2");
  });

  test("is read as a time attack, then a knockout with every place", () => {
    const world: World = {
      now: new Date(AFTER).toISOString(),
      disciplines,
      organizations: [],
      competitors: mapped.players,
      stints: [],
      tournaments: [t],
      matches: mapped.matches,
      follows: [],
      rankings: [],
    };
    const event = readEvent(new Atlas(world), t.id, AFTER)!;
    expect(event.steps.map((s) => s.pools.map((p) => [p.shape, p.kind]))).toEqual([
      [["heats", "Time attack"]],
      [["heats", "Knockout"]],
    ]);
    const [first, last] = [event.steps[0]!.pools[0]!, event.steps[1]!.pools[0]!];
    expect(first.fates["nadeo-8f08302a-f670-463b-9f71-fbfacffb8bd1"]).toMatchObject({
      state: "through",
    });
    expect(last.fates["nadeo-d46fb45d-d422-47c9-9785-67270a311e25"]).toEqual({
      state: "won",
      place: "1st",
    });
    expect(last.fates["nadeo-8f08302a-f670-463b-9f71-fbfacffb8bd1"]).toEqual({
      state: "out",
      place: "6th",
    });
  });
});

describe("a Cup of the Day being raced", () => {
  // Two are out so far, the sixth and the fifth; the others still race.
  const partial: NadeoMatchResults = {
    ...results,
    results: results.results.map((r) => ({ ...r, rank: r.rank && r.rank >= 5 ? r.rank : null })),
  };
  const mapped = mapCup(read({ division: partial }), DURING);
  const d = mapped.matches.find((m) => m.id === "nadeo-41890-d1")!;

  test("Division 1 is live, with only those out in its order, the best of them first", () => {
    expect(d.status).toBe("live");
    expect(d.games[0]!.status).toBe("live");
    // The fourth qualifier went out last (6th), the sixth qualifier before (5th).
    expect(d.ranking).toEqual([5, 3]);
    expect(mapped.tournament.placements).toBeUndefined();
  });

  test("a later look brings the order up to date, and ends it", () => {
    const end = cup.competition.endDate;
    const later = updateKnockout(d, results, AFTER - 3_600_000, end);
    expect(later.status).toBe("finished");
    expect(later.ranking).toEqual([2, 0, 4, 1, 5, 3]);
    expect(later.games[0]!.status).toBe("finished");
    // Nothing new: the same match.
    expect(updateKnockout(d, partial, DURING, end).ranking).toEqual([5, 3]);
  });

  test("a look that names someone the match does not have leaves it for the full read", () => {
    const stranger: NadeoMatchResults = {
      ...results,
      results: [
        ...partial.results,
        { participant: "00000000-0000-4000-a000-000000000000", rank: null, score: null },
      ],
    };
    expect(updateKnockout(d, stranger, DURING, cup.competition.endDate)).toBe(d);
  });

  test("before the qualifier is over, nothing but the division is known", () => {
    const early = mapCup(read({ qualifier: undefined, division: undefined }), DURING);
    expect(early.matches).toEqual([]);
    expect(early.tournament.stages).toEqual([]);
  });
});
