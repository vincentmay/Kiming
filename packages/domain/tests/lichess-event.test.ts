import { readFileSync } from "node:fs";
import { describe, expect, test } from "vite-plus/test";
import {
  type LichessBroadcast,
  chessTier,
  clockOf,
  gamesOfPgn,
  mapBroadcast,
  speedOfClock,
  timeControlOf,
} from "../src/sources/lichess.ts";

const source = JSON.parse(
  readFileSync(new URL("./fixtures/lichess-broadcast.json", import.meta.url), "utf8"),
) as LichessBroadcast;
const now = Date.UTC(2026, 10, 16, 9, 0);

/** The head of a written game as Lichess wrote it on 2026-11-29 (Total Chess, Budapest). */
const PGN = `[Event "2026 Total Chess World Championship Tour Pilot Group A"]
[White "Firouzja, Alireza"]
[Black "Abdusattorov, Nodirbek"]
[Result "1-0"]
[TimeControl "2700+30"]
[GameURL "https://lichess.org/broadcast/total/round-1/wgiPyqN7/b8BL4ZDG"]

1. d4 d5 1-0
`;

describe("a chess event's picture and time control", () => {
  test("the broadcast's picture is the event's mark", () => {
    const image = "https://image.lichess.org/display?fmt=webp&h=400&path=_WwmlE0iq-Ad.webp&w=800";
    const mapped = mapBroadcast({ ...source, tour: { ...source.tour, image } }, now);
    expect(mapped.tournament.image).toBe(image);
    const none = mapBroadcast({ ...source, tour: { ...source.tour, image: "" } }, now);
    expect(none.tournament.image).toBeUndefined();
  });

  test("the organiser's words, FIDE's class and the games' clock", () => {
    const tour = {
      ...source.tour,
      info: { tc: "45 min + 30 sec / move", fideTC: "standard" },
    };
    const games = gamesOfPgn(PGN);
    expect(games.b8BL4ZDG?.timeControl).toBe("2700+30");
    expect(timeControlOf(tour, [{ id: "a", timeControl: "2700+30" }])).toEqual({
      text: "45 min + 30 sec / move",
      speed: "standard",
      clock: "2700+30",
    });
    // The clock most games were played with; a broadcast that says nothing has none.
    expect(
      timeControlOf({ ...tour, info: {} }, [
        { id: "a", timeControl: "600+5" },
        { id: "b", timeControl: "180+2" },
        { id: "c", timeControl: "180+2" },
      ]),
    ).toEqual({ speed: "blitz", clock: "180+2" });
    expect(timeControlOf({ ...tour, info: { fideTC: "classical?" } }, [])).toBeUndefined();
  });

  test("a clock gives FIDE's class where the broadcast names none", () => {
    // Base and sixty increments: 45 min + 30 min, 15 + 10, 3 + 2.
    expect(speedOfClock("2700+30")).toBe("standard");
    expect(speedOfClock("900+10")).toBe("rapid");
    expect(speedOfClock("180+2")).toBe("blitz");
    expect(speedOfClock("600")).toBe("blitz");
    expect(speedOfClock("40/5400+30:1800+30")).toBe("standard");
    expect(speedOfClock("*180")).toBeUndefined();
    expect(speedOfClock(undefined)).toBeUndefined();
    // The broadcast's own word wins over the clock.
    expect(
      timeControlOf({ ...source.tour, info: { fideTC: "rapid" } }, [
        { id: "a", timeControl: "180+2" },
      ])?.speed,
    ).toBe("rapid");
  });

  test("a clock tag says something only when it is a clock", () => {
    expect(clockOf("40/5400+30:1800+30")).toBe("40/5400+30:1800+30");
    expect(clockOf("?")).toBeUndefined();
    expect(clockOf("-")).toBeUndefined();
    expect(clockOf("")).toBeUndefined();
  });
});

describe("chess tiers", () => {
  test("only the elite events stand at S", () => {
    expect(chessTier(5, "FIDE World Championship 2026")).toBe("S");
    expect(chessTier(5, "Group Stage: A", "Total Chess World Championship Tour Pilot 2026")).toBe(
      "S",
    );
    expect(chessTier(5, "Norway Chess 2026")).toBe("S");
    expect(chessTier(4, "Tata Steel Chess Masters 2027")).toBe("S");
    expect(chessTier(5, "London Chess Classic 2026")).toBe("A");
    expect(chessTier(4, "1. Bundesliga Austria 2026/2027")).toBe("B");
    expect(chessTier(4, "2026 Chinese Chess League Division A")).toBe("B");
    expect(chessTier(3, "Funchal Open 2026")).toBe("C");
  });

  test("a side event of a larger event stands a tier below it", () => {
    const group = "London Chess Classic 2026";
    expect(chessTier(5, "CSC Junior Grand Prix Under 18", group)).toBe("B");
    expect(chessTier(5, "Pro Biz Cup", group)).toBe("B");
    expect(chessTier(5, "Tata Steel Challengers 2027")).toBe("A");
    expect(chessTier(5, "Norway Chess 2026: Amateur Open")).toBe("A");
    // An age group's sections, whose own names say nothing of age.
    expect(chessTier(4, "O12", "FIDE World Cadet Championship 2026")).toBe("C");
    expect(chessTier(4, "Open", "FIDE World Junior Chess Championship 2026")).toBe("B");
  });

  test("women's events stand at most at A", () => {
    expect(chessTier(5, "FIDE Women's World Championship 2026")).toBe("A");
    expect(chessTier(5, "Women's Candidates 2026")).toBe("A");
  });
});
