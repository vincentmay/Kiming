import { describe, expect, test } from "vite-plus/test";
import { Atlas, type Player, type Tournament, isTopEvent, prominence } from "../src/index.ts";
import { buildSampleWorld } from "../src/sample/index.ts";

/**
 * Lists put the event that matters more first. The letter tier alone left the World
 * Championship tied with a two-player show match (both "S" from Lichess), and the date then put
 * the show match first (seen on Live and the schedule, 2026-11-25).
 */

const base = buildSampleWorld();

const player = (id: string, rating: number): Player => ({
  kind: "player",
  id,
  discipline: "chess",
  handle: id,
  country: "",
  rating: { system: "FIDE", value: rating },
});

const event = (
  id: string,
  name: string,
  tier: Tournament["tier"],
  participantIds: string[] = [],
  more: Partial<Tournament> = {},
): Tournament => ({
  id,
  discipline: "chess",
  name,
  short: name,
  tier,
  organizer: "",
  location: null,
  start: "2026-11-24",
  end: "2026-12-11",
  participantIds,
  stages: [],
  provenance: base.tournaments[0]!.provenance,
  ...more,
});

const events = [
  event("wcc", "FIDE World Chess Championship 2026", "S", ["gukesh", "sindarov"]),
  event("ladder", "Ladder Legends by Lichess: GM Peng vs GM Salgado López", "S", [
    "peng",
    "salgado",
  ]),
  event("total", "Total Chess World Championship Tour Pilot 2026: Finals", "S", [
    "a1",
    "a2",
    "a3",
    "a4",
  ]),
  event("london", "London Chess Classic 2026: Masters", "A", ["b1", "b2", "b3", "b4"]),
  event("cadets", "FIDE World Cadet Championship 2026: G10", "A", ["c1", "c2", "c3", "c4"]),
  event("junior", "FIDE World Junior Chess Championship 2026: Open", "A"),
  event("league", "1. Bundesliga Austria 2026/2027", "B"),
  {
    ...event("major", "PGL Major Singapore 2026", "S"),
    discipline: "cs2" as const,
    prize: { amount: 1_250_000, currency: "USD" },
  },
  { ...event("dl", "DreamLeague Season 30 2026", "S"), discipline: "dota2" as const },
  { ...event("qual", "PGL Cluj-Napoca: Closed Qualifier 2027", "B"), discipline: "cs2" as const },
  { ...event("rb", "Red Bull League of Its Own 2026", "C"), discipline: "lol" as const },
];

const atlas = new Atlas({
  ...base,
  tournaments: [...base.tournaments, ...events],
  competitors: [
    ...base.competitors,
    player("gukesh", 2752),
    player("sindarov", 2740),
    player("peng", 2580),
    player("salgado", 2570),
    ...["a1", "a2", "a3", "a4"].map((id) => player(id, 2773)),
    ...["b1", "b2", "b3", "b4"].map((id) => player(id, 2693)),
    ...["c1", "c2", "c3", "c4"].map((id) => player(id, 1844)),
  ],
});
const p = (id: string) => prominence(atlas, atlas.tournament(id)!);

describe("prominence", () => {
  test("the World Championship stands above every other chess event", () => {
    for (const other of ["ladder", "total", "london", "cadets", "junior", "league"])
      expect(p("wcc")).toBeGreaterThan(p(other));
  });

  test("a show match of the top tier falls below the real events", () => {
    expect(p("ladder")).toBeLessThan(p("total"));
    expect(p("ladder")).toBeLessThan(p("london"));
    expect(isTopEvent(atlas, atlas.tournament("ladder")!)).toBe(false);
  });

  test("the junior and cadet title events are not the title match", () => {
    expect(p("junior")).toBeLessThan(p("wcc") - 400);
    expect(p("cadets")).toBeLessThan(p("london"));
  });

  test("a Major stands above an ordinary event of its tier; a qualifier and a show below", () => {
    expect(p("major")).toBeGreaterThan(p("dl"));
    expect(p("qual")).toBeLessThan(p("league"));
    expect(p("rb")).toBeLessThan(400);
  });

  test("the world title match is worth more than a team game's group stage of the top tier", () => {
    expect(p("wcc")).toBeGreaterThan(p("dl"));
  });
});
