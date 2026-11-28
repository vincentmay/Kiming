import { readFileSync } from "node:fs";
import { describe, expect, test } from "vite-plus/test";
import {
  type LichessBroadcast,
  type LichessStanding,
  type LichessTeamRow,
  type LichessTour,
  mapBroadcast,
  mapStandings,
} from "../src/sources/lichess.ts";

/** Real answers from Lichess, trimmed: see the fixture's note. */
const fixture = JSON.parse(
  readFileSync(new URL("./fixtures/lichess-standings.json", import.meta.url), "utf8"),
) as {
  hainan: LichessStanding[];
  dutchTeams: LichessTeamRow[];
  dutchTour: LichessTour;
  dutchRounds: LichessBroadcast["rounds"];
};

describe("the organiser's table, from Lichess", () => {
  test("a score is the organiser's, a win worth two included, and so is the place", () => {
    const { standings } = mapStandings(fixture.hainan);
    const first = standings[0]!;
    // Kiming once counted 5.5 for him here, one point a win; the organiser counts two.
    expect(first).toMatchObject({ competitorId: "fide-8602883", rank: 1, score: 15.5, played: 14 });
    expect(standings.map((s) => s.rank)).toEqual([1, 2, 3, 4, 5, 6]);
    // The event is rapid and blitz: both rating changes count.
    expect(first.ratingChange).toBe(17);
    expect(first.performance).toBeGreaterThan(2600);
  });

  test("a team competition has the teams' table, in the organiser's order", () => {
    const { teams } = mapStandings(
      fixture.dutchTeams.flatMap((t) => t.players ?? []),
      fixture.dutchTeams,
    );
    expect(teams.map((t) => [t.name, t.rank, t.matchPoints, t.gamePoints])).toEqual([
      ["Apeldoorn", 1, 4, 24.5],
      ["Groninger Combinatie", 2, 3.5, 26.5],
      ["Kennemer Combinatie", 3, 3.5, 25.5],
    ]);
    const apeldoorn = teams[0]!;
    expect(apeldoorn.matches[0]).toEqual({
      roundId: "lichess-isTlRIXU",
      opponent: "Charlois Europoort",
      matchPoints: 1,
      gamePoints: 6,
    });
    expect(apeldoorn.playerIds).toHaveLength(3);
    expect(apeldoorn.playerIds[0]).toMatch(/^fide-\d+$/);
  });

  test("a broadcast read with its table carries it, its players and the organiser's pages", () => {
    const players = fixture.dutchTeams.flatMap((t) => t.players ?? []);
    const mapped = mapBroadcast(
      {
        tour: fixture.dutchTour,
        rounds: fixture.dutchRounds,
        games: {},
        standings: players,
        teams: fixture.dutchTeams,
      },
      Date.UTC(2026, 10, 28),
    );
    const t = mapped.tournament;
    expect(t.teams).toHaveLength(3);
    expect(t.standings).toHaveLength(players.length);
    // Everyone in the table plays in the event, though no round of theirs was read.
    expect(t.participantIds).toHaveLength(players.length);
    expect(mapped.competitors).toHaveLength(players.length);
    expect(t.links).toEqual({
      website: "https://schaakbond.nl/competitie/knsb-competitie/",
      standings: "https://knsb.netstand.nl/scores/index/69",
      regulations: "https://schaakbond.nl/wp-content/uploads/2024/08/KNSB-Competitiereglement.pdf",
    });
  });

  test("a broadcast read without its table says nothing about one", () => {
    const mapped = mapBroadcast(
      { tour: { ...fixture.dutchTour, info: {} }, rounds: fixture.dutchRounds, games: {} },
      Date.UTC(2026, 10, 28),
    );
    expect(mapped.tournament.standings).toBeUndefined();
    expect(mapped.tournament.teams).toBeUndefined();
    expect(mapped.tournament.links).toBeUndefined();
  });
});
