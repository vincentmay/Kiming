import { readFileSync } from "node:fs";
import { describe, expect, test } from "vite-plus/test";
import { Atlas, readEvent, seriesScore, winnerOf } from "../src/index.ts";
import { disciplines } from "../src/sample/disciplines.ts";
import { teamColors } from "../src/sources/colors.ts";
import {
  type PandaMatch,
  type PandaPast,
  type PandaSerie,
  leagueOf,
  leagueOfEvent,
  mapResult,
  mapSerie,
  prizeOf,
  seriesToFollow,
} from "../src/sources/pandascore.ts";

/** BLAST Rivals Fall 2026 as PandaScore answered on 2026-11-16: two groups and the playoffs. */
const source = JSON.parse(
  readFileSync(new URL("./fixtures/pandascore-serie.json", import.meta.url), "utf8"),
) as PandaSerie;
const now = Date.UTC(2026, 10, 16, 12, 0);
const mapped = mapSerie(source, "cs2", now);
const atlas = new Atlas({
  now: new Date(now).toISOString(),
  disciplines: [],
  organizations: [],
  competitors: mapped.competitors,
  stints: mapped.stints,
  tournaments: [mapped.tournament],
  matches: mapped.matches,
  follows: [],
  rankings: [],
});

describe("PandaScore", () => {
  test("one edition of a competition becomes one tournament with its stages", () => {
    const t = mapped.tournament;
    expect(t.name).toBe("BLAST Rivals Fall 2026");
    expect(t.discipline).toBe("cs2");
    expect(t.tier).toBe("S");
    expect(t.prize).toEqual({ amount: 1_000_000, currency: "USD" });
    expect(t.location?.country).toBe("HK");
    expect(t.stages.map((s) => s.name)).toEqual(["Group A", "Group B", "Playoffs"]);
    expect(t.provenance.source).toBe("PandaScore");
    // Nobody says who organises it, so nothing is said.
    expect(t.organizer).toBe("");
  });

  test("every match sits in a round of its stage, between known teams or named places", () => {
    expect(mapped.matches).toHaveLength(source.matches.length);
    for (const m of mapped.matches) {
      expect(atlas.roundOf(m)?.matchIds, m.id).toContain(m.id);
      for (const side of m.sides) {
        if (side.competitorId) expect(atlas.team(side.competitorId), m.id).toBeDefined();
        else expect(side.placeholder).toBeTruthy();
      }
    }
  });

  test("the series score is what PandaScore reports", () => {
    for (const raw of source.matches.filter((m) => m.status === "finished")) {
      const m = atlas.match(`ps-match-${raw.id}`)!;
      const score = seriesScore(m);
      raw.opponents!.forEach((o, i) => {
        const reported = raw.results!.find((r) => r.team_id === o.opponent.id)!.score;
        expect(score[i], raw.name).toBe(reported);
      });
      expect(winnerOf(m)).not.toBeUndefined();
    }
  });

  test("a group where losers play on is double elimination; the playoffs are a single tree", () => {
    const [groupA, , playoffs] = mapped.tournament.stages;
    expect(groupA!.format).toBe("double-elim");
    expect(groupA!.explainer).toContain("losers play on");
    expect(playoffs!.format).toBe("single-elim");
    expect(playoffs!.rounds.at(-1)!.matchIds).toHaveLength(1);
    // The bracket's links say where each winner goes.
    const final = atlas.match(playoffs!.rounds.at(-1)!.matchIds[0]!)!;
    const feeders = mapped.matches.filter((m) => m.next?.winner === final.id);
    expect(feeders).toHaveLength(2);
  });

  test("the winner of the last stage is first, and whoever lost the final is second", () => {
    const places = mapped.tournament.placements!;
    expect(places.map((p) => p.place)).toEqual(["1st", "2nd"]);
    const final = atlas.match(mapped.tournament.stages.at(-1)!.rounds.at(-1)!.matchIds[0]!)!;
    const w = winnerOf(final) as number;
    expect(places[0]!.competitorIds).toEqual([final.sides[w]!.competitorId]);
    expect(places[1]!.competitorIds).toEqual([final.sides[1 - w]!.competitorId]);
  });

  test("teams have their players, with no join date made up", () => {
    const team = mapped.competitors.find((c) => c.kind === "team" && c.name === "FURIA")!;
    const roster = atlas.roster(team.id);
    expect(roster.length).toBeGreaterThanOrEqual(5);
    for (const { stint } of roster) expect(stint.from).toBeUndefined();
  });

  test("each team's line-up at the edition is kept, for its roster history", () => {
    const team = mapped.competitors.find((c) => c.kind === "team" && c.name === "FURIA")!;
    const lineup = mapped.lineups.find((l) => l.team === team.id)!;
    expect(lineup.who.length).toBeGreaterThanOrEqual(5);
    expect(lineup.roles).toHaveLength(lineup.who.length);
    const players = new Set(atlas.roster(team.id).map((r) => r.player.id));
    for (const id of lineup.who) expect(players.has(id)).toBe(true);
  });

  test("a team has a colour only when one is known for it", () => {
    expect(teamColors("Team Vitality")?.primary).toBe("#f5e50a");
    expect(teamColors("VITALITY Esports")?.primary).toBe("#f5e50a");
    expect(teamColors("A Team Nobody Has Heard Of")).toBeUndefined();
  });

  test("a prize pool is read only when its currency is one Bearing can name", () => {
    expect(prizeOf("250,000 Euro")).toEqual({ amount: 250_000, currency: "EUR" });
    expect(prizeOf("5000 Gil")).toBeUndefined();
    expect(prizeOf(null)).toBeUndefined();
  });

  test("only the top tiers are followed, busiest first", () => {
    const list = [
      { serie_id: 1, tournament: { tier: "s" } },
      { serie_id: 2, tournament: { tier: "d" } },
      { serie_id: 3, tournament: { tier: "a" } },
      { serie_id: 3, tournament: { tier: "a" } },
    ];
    expect(seriesToFollow(list, ["s", "a"], 5)).toEqual([3, 1]);
    expect(seriesToFollow(list, ["s", "a"], 1)).toEqual([3]);
  });
});

/**
 * A Major's playoffs as PandaScore hands them over before anyone is through: eight teams in a
 * single-elimination bracket, and a match for third place played by the losers of the
 * semifinals before the grand final.
 */
describe("a single-elimination bracket with a match for third place", () => {
  const at = (day: number, hour: number) =>
    `2026-12-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:00:00Z`;
  const match = (id: number, name: string, when: string, games: number): PandaMatch => ({
    id,
    name: `${name}: TBD vs TBD`,
    status: "not_started",
    scheduled_at: when,
    number_of_games: games,
    tournament_id: 900,
    opponents: [],
    games: [],
  });
  const quarters = [1, 2, 3, 4].map((n) => match(n, `Quarterfinal ${n}`, at(10, n * 3), 3));
  const semis = [5, 6].map((n) => match(n, `Semifinal ${n - 4}`, at(11, n), 3));
  const third = match(7, "3rd place decider", at(12, 6), 3);
  const final = match(8, "Grand final", at(13, 8), 5);
  const feeds: Record<number, PandaMatch["previous_matches"]> = {
    5: [
      { type: "winner", match_id: 1 },
      { type: "winner", match_id: 2 },
    ],
    6: [
      { type: "winner", match_id: 3 },
      { type: "winner", match_id: 4 },
    ],
    7: [
      { type: "loser", match_id: 5 },
      { type: "loser", match_id: 6 },
    ],
    8: [
      { type: "winner", match_id: 5 },
      { type: "winner", match_id: 6 },
    ],
  };
  const all = [...quarters, ...semis, third, final];
  const serie: PandaSerie = {
    league: { id: 1, name: "PGL Major" },
    serie: { id: 2, full_name: "Singapore 2026", begin_at: at(10, 0), end_at: at(13, 23) },
    tournaments: [
      {
        id: 900,
        name: "Playoffs",
        tier: "s",
        has_bracket: true,
        begin_at: at(10, 0),
        end_at: at(13, 23),
        teams: Array.from({ length: 8 }, (_, i) => ({ id: 100 + i, name: `Team ${i + 1}` })),
      },
    ],
    matches: all,
    brackets: { 900: all.map((m) => ({ ...m, previous_matches: feeds[m.id] ?? [] })) },
    rosters: {},
  };
  const mapped = mapSerie(serie, "cs2", Date.parse(at(1, 0)));
  const [playoffs] = mapped.tournament.stages;

  test("is single elimination, not double: the match for third is no lower bracket", () => {
    expect(playoffs!.format).toBe("single-elim");
    expect(playoffs!.explainer).toBe(
      "8 teams, single elimination: lose once and you are out. The losers of the semifinals play for third place. Series are best-of-three and best-of-five.",
    );
  });

  test("the match for third is a round of its own, before the final", () => {
    expect(playoffs!.rounds.map((r) => r.name)).toEqual([
      "Quarterfinals",
      "Semifinals",
      "3rd place decider",
      "Grand final",
    ]);
    expect(playoffs!.rounds.map((r) => r.matchIds.length)).toEqual([4, 2, 1, 1]);
    const decider = mapped.matches.find((m) => m.id === "ps-match-7")!;
    expect(decider.sides.map((s) => s.placeholder)).toEqual([
      "Loser of Semifinal 1",
      "Loser of Semifinal 2",
    ]);
  });

  test("and is read as such: one tree, the match for third beside it", () => {
    const world = new Atlas({
      now: at(1, 0),
      disciplines,
      organizations: [],
      competitors: mapped.competitors,
      stints: [],
      tournaments: [mapped.tournament],
      matches: mapped.matches,
      follows: [],
      rankings: [],
    });
    const pool = readEvent(world, mapped.tournament.id, Date.parse(at(1, 0)))!.steps[0]!.pools[0]!;
    expect(pool.how).toBe("8 teams, single elimination");
    expect(pool.trees[0]!.lower).toEqual([]);
    expect(pool.trees[0]!.third).toBe("ps-match-7");
  });
});

describe("who won, where the source does not say", () => {
  const day = (d: number) => `2026-12-${d}T12:00:00Z`;
  const team = (id: number) => ({ opponent: { id, name: `Team ${id}` } });
  const only: PandaMatch = {
    id: 1,
    name: "Opening match",
    status: "finished",
    scheduled_at: day(10),
    number_of_games: 5,
    tournament_id: 9,
    winner_id: 11,
    opponents: [team(11), team(12)],
    games: [],
  };
  const placed = (now: number) =>
    mapSerie(
      {
        league: { id: 1, name: "LCK" },
        serie: { id: 2, full_name: "Spring 2027", begin_at: day(10), end_at: null },
        tournaments: [
          { id: 9, name: "Playoffs", tier: "a", has_bracket: true, end_at: day(20), teams: [] },
        ],
        matches: [only],
        brackets: { 9: [only] },
        rosters: {},
      },
      "lol",
      now,
    ).tournament.placements?.map((p) => p.competitorIds);

  test("nobody while the bracket still runs, though its next match is not listed yet", () => {
    expect(placed(Date.parse(day(12)))).toBeUndefined();
    expect(placed(Date.parse(day(21)))).toEqual([["ps-team-11"], ["ps-team-12"]]);
  });
});

describe("results for the ratings", () => {
  const base: PandaPast = {
    id: 1201,
    status: "finished",
    forfeit: false,
    draw: false,
    begin_at: "2026-11-20T15:00:00Z",
    end_at: "2026-11-20T17:42:10Z",
    winner_id: 7,
    opponents: [
      { type: "Team", opponent: { id: 3, name: "MOUZ" } },
      { type: "Team", opponent: { id: 7, name: "Team Vitality" } },
    ],
    results: [
      { team_id: 3, score: 1 },
      { team_id: 7, score: 2 },
    ],
    tournament: { tier: "s" },
  };

  test("a finished series becomes a result, named as the store names its teams", () => {
    expect(mapResult(base, "cs2")).toEqual({
      key: "ps-match-1201",
      game: "cs2",
      at: Date.parse("2026-11-20T17:42:10Z"),
      teams: ["ps-team-3", "ps-team-7"],
      names: ["MOUZ", "Team Vitality"],
      winner: 1,
      score: [1, 2],
      tier: "s",
    });
  });

  test("the league, event, stage and LAN come with it, from the same payload (§11.8)", () => {
    const full: PandaPast = {
      ...base,
      league_id: 4106,
      serie_id: 9001,
      tournament_id: 17000,
      tournament: { tier: "c", type: "offline" },
      league: {
        id: 4106,
        name: "LCK Challengers League",
        image_url: "https://cdn.pandascore.co/images/league/image/4106/lck-cl.png",
      },
    };
    expect(mapResult(full, "lol")).toMatchObject({
      league: "ps-league-4106",
      event: "ps-serie-9001",
      stage: "ps-stage-17000",
      lan: true,
      tier: "c",
    });
    // What a page calls the event: the league's name and the edition's, from the same payload.
    expect(mapResult(full, "lol")?.label).toBe("LCK Challengers League");
    expect(mapResult({ ...full, serie: { full_name: "Spring 2019" } }, "lol")?.label).toBe(
      "LCK Challengers League Spring 2019",
    );
    expect(mapResult(base, "cs2")?.label).toBeUndefined();
    expect(mapResult({ ...full, tournament: { type: "online" } }, "lol")?.lan).toBe(false);
    expect(
      mapResult({ ...full, tournament: { type: "online/offline" } }, "lol")?.lan,
    ).toBeUndefined();
    expect(leagueOf(full)).toEqual({
      key: "ps-league-4106",
      name: "LCK Challengers League",
      image: "https://cdn.pandascore.co/images/league/image/4106/lck-cl.png",
    });
    expect(leagueOf(base)).toBeUndefined();
    // An event kept before: its league from its picture's address and its series.
    expect(
      leagueOfEvent({
        name: "LCK Challengers League 2026 Rounds 1-2",
        series: "LCK Challengers League",
        image: "https://cdn.pandascore.co/images/league/image/4106/lck-cl.png",
      }),
    ).toMatchObject({ key: "ps-league-4106", name: "LCK Challengers League" });
    expect(leagueOfEvent({ name: "Some Cup 2026" })).toBeUndefined();
  });

  test("a draw is kept without a winner; what says nothing about strength is left out", () => {
    expect(mapResult({ ...base, winner_id: null, draw: true }, "cs2")?.winner).toBeUndefined();
    expect(mapResult({ ...base, winner_id: null, draw: true }, "cs2")?.key).toBe("ps-match-1201");
    expect(mapResult({ ...base, winner_id: null }, "cs2")).toBeNull();
    expect(mapResult({ ...base, forfeit: true }, "cs2")).toBeNull();
    expect(mapResult({ ...base, status: "canceled" }, "cs2")).toBeNull();
    expect(mapResult({ ...base, opponents: base.opponents!.slice(0, 1) }, "cs2")).toBeNull();
    expect(mapResult({ ...base, end_at: null, begin_at: null }, "cs2")).toBeNull();
  });
});
