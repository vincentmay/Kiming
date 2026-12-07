import { describe, expect, it } from "vite-plus/test";
import { seriesScore } from "../src/derive.ts";
import {
  type LichessBroadcast,
  type LichessGame,
  mapBroadcast,
  playOf,
} from "../src/sources/lichess.ts";

const NOW = Date.parse("2026-11-17T17:00:00Z");
const player = (name: string, fideId: number) => ({ name, fideId, rating: 2700, fed: "NOR" });
const A = player("Alpha, Anna", 1);
const B = player("Beta, Bo", 2);
const C = player("Gamma, Cy", 3);
const D = player("Delta, Di", 4);
const game = (id: string, white: object, black: object, status: string): LichessGame => ({
  id,
  players: [white, black],
  status,
  fen: "8/8/8/8/8/8/8/8 w - - 0 30",
});
const round = (id: string, name: string, at: string, more: object = {}) => ({
  id,
  name,
  url: `https://lichess.org/broadcast/x/${id}`,
  startsAt: Date.parse(at),
  ...more,
});

/** Two matches of several games: A against B, C against D, colours changing each game. */
const matchPlay: LichessBroadcast = {
  tour: { id: "tourX", name: "A Knockout | Semifinals", url: "https://lichess.org/broadcast/x" },
  rounds: [
    round("r1", "Game 1 | Blitz", "2026-11-17T14:00:00Z", { finished: true }),
    round("r2", "Game 2 | Rapid", "2026-11-17T15:00:00Z", {
      finished: true,
      customScoring: { white: { win: 4, draw: 2 }, black: { win: 4, draw: 2 } },
    }),
    round("r3", "Game 3 | Classic", "2026-11-17T16:30:00Z", { ongoing: true }),
    round("r4", "Game 4 | Blitz", "2026-11-18T14:00:00Z"),
    round("r5", "Armageddon", "2026-11-18T19:00:00Z"),
  ],
  games: {
    r1: [game("g1", A, B, "1-0"), game("g2", C, D, "½-½")],
    r2: [game("g3", B, A, "½-½"), game("g4", D, C, "1-0")],
    r3: [game("g5", A, B, "*"), game("g6", C, D, "*")],
  },
};

describe("a broadcast played as matches", () => {
  it("is told from one played in rounds by who meets whom in rounds next to each other", () => {
    expect(playOf(matchPlay)).toBe("fixed");
    const rounds: LichessBroadcast = {
      ...matchPlay,
      games: {
        r1: [game("g1", A, B, "1-0"), game("g2", C, D, "½-½")],
        r2: [game("g3", A, C, "½-½"), game("g4", D, B, "1-0")],
      },
    };
    expect(playOf(rounds)).toBe("games");
    // One round alone cannot tell.
    expect(playOf({ ...matchPlay, games: { r3: matchPlay.games.r3! } })).toBeUndefined();
    expect(mapBroadcast(rounds, NOW).matches).toHaveLength(4);
  });

  it("is a team competition's boards, even where two players meet in both games of a round", () => {
    const on = (p: object, team: string) => ({ ...p, team });
    const teams: LichessBroadcast = {
      ...matchPlay,
      tour: { ...matchPlay.tour, teamTable: true },
      games: {
        r1: [game("g1", on(A, "North"), on(B, "South"), "1-0")],
        r2: [game("g3", on(B, "South"), on(A, "North"), "½-½")],
      },
    };
    // Even after an earlier look took it for matches.
    const mapped = mapBroadcast(teams, NOW, "fixed", true);
    expect(mapped.play).toBe("games");
    expect(mapped.matches.map((m) => m.teams)).toEqual([
      ["North", "South"],
      ["South", "North"],
    ]);
  });

  it("becomes one match for each two players, with their games in it", () => {
    const mapped = mapBroadcast(matchPlay, NOW);
    expect(mapped.play).toBe("fixed");
    expect(mapped.matches.map((m) => m.id)).toEqual(["lichess-tourX-1-2", "lichess-tourX-3-4"]);
    const [first, second] = mapped.matches;
    expect(first!.games.map((g) => g.label)).toEqual([
      "Game 1 | Blitz",
      "Game 2 | Rapid",
      "Game 3 | Classic",
    ]);
    // Who has White changes from game to game; the sides of the match stay where they are.
    expect(first!.games.map((g) => g.firstSide)).toEqual([0, 1, 0]);
    expect(first!.games.map((g) => g.ref)).toEqual(["r1/g1", "r2/g3", "r3/g5"]);
    // A won the blitz game for one point, and the rapid draw gave each two.
    expect(seriesScore(first!)).toEqual([3, 2]);
    // D won the rapid game with White: four points, on top of the half from the blitz draw.
    expect(seriesScore(second!)).toEqual([0.5, 4.5]);
    expect(first!.status).toBe("live");
    // Every round but the tie-break counts towards the match.
    expect(first!.bestOf).toBe(4);
    expect(mapped.tournament.stages[0]).toMatchObject({
      id: "matches",
      rounds: [{ matchIds: ["lichess-tourX-1-2", "lichess-tourX-3-4"] }],
    });
  });

  it("is a Swiss whose new round still carried the pairings of the one before", () => {
    // Round 2 began on boards that still had round 1's names (London Chess Classic 2026).
    const swiss: LichessBroadcast = {
      tour: {
        id: "tourS",
        name: "An Open | Rapidplay",
        url: "https://lichess.org/broadcast/s",
        info: { format: "10-round Swiss" },
      },
      rounds: [
        round("r1", "Round 1", "2026-11-17T12:00:00Z", { finished: true }),
        round("r2", "Round 2", "2026-11-17T13:30:00Z", { ongoing: true }),
      ],
      games: {
        r1: [game("g1", A, B, "1-0"), game("g2", C, D, "½-½")],
        r2: [game("g3", B, A, "*"), game("g4", D, C, "*")],
      },
    };
    expect(playOf(swiss)).toBe("fixed");
    // Its own words say it is played in rounds: so it is, even after a look took it for matches.
    expect(mapBroadcast(swiss, NOW).play).toBe("games");
    expect(mapBroadcast(swiss, NOW, "matches").play).toBe("games");
    expect(mapBroadcast(swiss, NOW, "matches").tournament.stages[0]!.id).toBe("rounds");
    // Without those words, a look at every round begun undoes what a look at a few made of it.
    const told = { ...swiss, tour: { ...swiss.tour, info: {} } };
    const fixedNow = {
      ...told,
      games: { ...told.games, r2: [game("g3", A, C, "*"), game("g4", D, B, "*")] },
    };
    expect(mapBroadcast(fixedNow, NOW, "matches").play).toBe("games");
    // A look at the round being played alone keeps what was found before.
    const partial = { ...fixedNow, games: { r2: fixedNow.games.r2 } };
    expect(mapBroadcast(partial, NOW, "matches").play).toBe("matches");
  });

  it("keeps what a look at every round found when a look at the latest two says otherwise", () => {
    // Round 3 began on round 2's names; round 1 was read before and is not fetched again.
    const latest: LichessBroadcast = {
      tour: { id: "tourT", name: "An Open", url: "https://lichess.org/broadcast/t" },
      rounds: [
        round("r1", "Round 1", "2026-11-17T10:00:00Z", { finished: true }),
        round("r2", "Round 2", "2026-11-17T12:00:00Z", { finished: true }),
        round("r3", "Round 3", "2026-11-17T14:00:00Z", { ongoing: true }),
      ],
      games: {
        r2: [game("g3", A, C, "1-0"), game("g4", B, D, "½-½")],
        r3: [game("g5", C, A, "*"), game("g6", D, B, "*")],
      },
    };
    const look = mapBroadcast(latest, NOW, "games", true);
    expect([look.play, look.whole]).toEqual(["games", false]);
    // Without a whole look behind it, the latest two rounds are all there is to go by.
    expect(mapBroadcast(latest, NOW, "games").play).not.toBe("games");
  });

  it("says of a game left without a result in a round that is over that it is not known", () => {
    const rounds: LichessBroadcast = {
      tour: { id: "tourR", name: "An Open", url: "https://lichess.org/broadcast/r" },
      rounds: [round("r1", "Round 1", "2026-11-17T12:00:00Z", { finished: true })],
      games: { r1: [game("g1", A, B, "1-0"), game("g2", C, D, "*")] },
    };
    const [played, unplayed] = mapBroadcast(rounds, NOW).matches;
    expect(played!.lapsed).toBeUndefined();
    expect(unplayed).toMatchObject({ status: "scheduled", lapsed: true });
  });

  it("is still a match when only the round being played was looked at", () => {
    const one = { ...matchPlay, games: { r3: matchPlay.games.r3! } };
    const mapped = mapBroadcast(one, NOW, "fixed");
    expect(mapped.play).toBe("fixed");
    expect(mapped.matches[0]!.id).toBe("lichess-tourX-1-2");
    expect(mapped.matches[0]!.games).toHaveLength(1);
    // Without having been told, one round is a round of games.
    expect(mapBroadcast(one, NOW).matches[0]!.id).toBe("lichess-g5");
  });

  it("waits for the next day between games, and is over when no round is left", () => {
    const evening = {
      ...matchPlay,
      rounds: matchPlay.rounds.map((r) =>
        r.id === "r3" ? { ...r, ongoing: undefined, finished: true } : r,
      ),
      games: { ...matchPlay.games, r3: [game("g5", A, B, "0-1"), game("g6", C, D, "1-0")] },
    };
    const night = mapBroadcast(evening, Date.parse("2026-11-17T20:00:00Z"));
    expect(night.matches[0]!.status).toBe("scheduled");
    expect(night.matches[0]!.scheduledAt).toBe("2026-11-18T14:00:00Z");
    // An hour before the next game it is being played again.
    expect(mapBroadcast(evening, Date.parse("2026-11-18T13:10:00Z")).matches[0]!.status).toBe(
      "live",
    );
    const done = {
      ...evening,
      rounds: evening.rounds.map((r) => ({ ...r, finished: true })),
      games: { ...evening.games, r4: [game("g7", B, A, "½-½"), game("g8", D, C, "½-½")] },
    };
    expect(mapBroadcast(done, Date.parse("2026-11-18T20:00:00Z")).matches[0]!.status).toBe(
      "finished",
    );
  });
});
