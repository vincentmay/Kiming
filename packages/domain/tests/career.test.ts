import { readFileSync } from "node:fs";
import { describe, expect, test } from "vite-plus/test";
import {
  type CareerEvent,
  isStaff,
  joinRenamed,
  ownEvents,
  playedFor,
  seasonsOf,
  spansByDate,
} from "../src/career.ts";
import type { Match, PlayerLine } from "../src/model.ts";
import { bestTeam, rowsOf } from "../src/sources/leaguepedia.ts";
import {
  type LpCareerPlace,
  type LpCareerStats,
  type LpRename,
  careerSpansUrl,
  careerStatsUrl,
  pageKey,
  placeWords,
  readCareerEvents,
  readCareerSpans,
  renamesUrl,
  teamIdIn,
} from "../src/sources/leaguepedia-career.ts";
import type { LpSpan } from "../src/sources/leaguepedia.ts";

const fixture = <T>(name: string): T[] =>
  rowsOf<T>(JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8")));

const BIN = "Bin (Chen Ze-Bin)";
/** An address as text, with its spaces back. */
const words = (url: string) => decodeURIComponent(url.replaceAll("+", " "));
const teams = [
  { id: "lol-blg", name: "Bilibili Gaming", short: "BLG" },
  { id: "lol-rng", name: "Royal Never Give Up", short: "RNG" },
];

describe("a League career from Leaguepedia", () => {
  const spans = readCareerSpans(
    fixture<LpSpan>("leaguepedia-career-spans"),
    fixture<LpRename>("leaguepedia-career-renames"),
    teamIdIn(teams),
  ).get(pageKey(BIN))!;

  test("Bin: Suning and Weibo Gaming are one stretch, Bilibili Gaming since June 2022", () => {
    // The wiki writes his page "bin (…)" in older rows and "Bin (…)" in newer: one player.
    expect(spansByDate(spans).map((s) => [s.teamName, s.from, s.to, s.current ?? false])).toEqual([
      ["Bilibili Gaming", "2022-06-01", undefined, true],
      ["Royal Never Give Up", "2021-12-14", "2022-06-01", false],
      ["Weibo Gaming", "2019-12-08", "2021-12-13", false],
      ["Suning-S", "2019-02-24", "2019-12-08", false],
    ]);
    const weibo = spans.find((s) => s.teamName === "Weibo Gaming")!;
    expect(weibo.names).toEqual(["Suning"]);
    expect(weibo.role).toBe("Top");
    expect(spans.find((s) => s.current)).toMatchObject({ team: "lol-blg", role: "Top" });
  });

  test("every event he played, with the wiki's sums and his team's final place", () => {
    const events = readCareerEvents(
      fixture<LpCareerStats>("leaguepedia-career-stats"),
      fixture<LpCareerPlace>("leaguepedia-career-places"),
      teamIdIn(teams),
    ).get(pageKey(BIN))!;
    const msi = events.find((e) => e.key === "2022 Mid-Season Invitational|Royal Never Give Up")!;
    expect(msi).toMatchObject({
      name: "MSI 2022",
      year: "2022",
      team: "lol-rng",
      role: "Top",
      place: "1st",
      rank: 1,
      src: "leaguepedia",
    });
    expect(msi.games).toBeGreaterThan(10);
    expect(msi.kills! + msi.deaths! + msi.assists!).toBeGreaterThan(0);

    const seasons = seasonsOf(events);
    const y2022 = seasons.find((s) => s.year === "2022")!;
    expect(y2022.teams.map((t) => t.teamName)).toEqual(["Royal Never Give Up", "Bilibili Gaming"]);
    expect(y2022.best).toMatchObject({ place: "1st", name: "MSI 2022" });
    expect(y2022.kda).toBeGreaterThan(0);
    expect(y2022.killShare).toBeGreaterThan(0.3);
    expect(y2022.killShare).toBeLessThan(1);
    // The latest season first, back to his first.
    expect(seasons[0]!.year >= "2026").toBe(true);
    expect(seasons.at(-1)!.year).toBe("2019");
  });

  test("questions name the players and read on past 500 rows", () => {
    expect(words(careerSpansUrl([BIN, "O'Neil"]))).toContain(
      "T.Player IN ('Bin (Chen Ze-Bin)','O\\'Neil')",
    );
    expect(careerStatsUrl([BIN], 500)).toMatch(/&offset=500$/);
    expect(words(renamesUrl(["Suning"]))).toContain("OriginalName IN ('Suning')");
  });

  test("places as the wiki writes them, in words", () => {
    expect(placeWords("1")).toBe("1st");
    expect(placeWords("3-4")).toBe("3rd–4th");
    expect(placeWords("Q")).toBe("Q");
  });
});

describe("career pieces", () => {
  test("a rename only joins stretches the source records as a rename", () => {
    const spans = [
      { teamName: "A", from: "2020-01-01", to: "2021-01-01" },
      { teamName: "B", from: "2021-01-01", to: "2022-01-01" },
      { teamName: "C", from: "2022-01-01" },
    ];
    const joined = joinRenamed(spans, [{ from: "A", to: "B", date: "2021-01-02 00:00:00" }]);
    expect(joined.map((s) => [s.teamName, s.names, s.from, s.to])).toEqual([
      ["B", ["A"], "2020-01-01", "2022-01-01"],
      ["C", undefined, "2022-01-01", undefined],
    ]);
  });

  test("staff roles are told from roles on the stage", () => {
    expect(isStaff("Head Coach")).toBe(true);
    expect(isStaff("Analyst")).toBe(true);
    expect(isStaff("Top")).toBe(false);
    expect(isStaff("AWPer")).toBe(false);
    expect(isStaff(undefined)).toBe(false);
  });

  test("an event entered but not played counts for the place, not for the totals", () => {
    const events: CareerEvent[] = [
      {
        key: "a|T",
        page: "a",
        name: "League A",
        year: "2025",
        level: "Primary",
        teamName: "T",
        first: "2025-01-10",
        games: 10,
        wins: 6,
        kills: 30,
        deaths: 10,
        assists: 50,
        teamKills: 160,
        place: "3rd",
        rank: 3,
        src: "leaguepedia",
      },
      {
        key: "b|T",
        page: "b",
        name: "Cup B",
        year: "2025",
        level: "Secondary",
        teamName: "T",
        last: "2025-06-01",
        place: "1st",
        rank: 1,
        src: "leaguepedia",
      },
    ];
    const [season] = seasonsOf(events);
    expect(season).toMatchObject({ year: "2025", games: 10, wins: 6, kda: 8, killShare: 0.5 });
    // The top league's third place before a lesser cup's win.
    expect(season!.best).toMatchObject({ place: "3rd", name: "League A" });
  });
});

const line = (playerId: string, side: number, extra: Partial<PlayerLine> = {}): PlayerLine => ({
  playerId,
  side,
  kills: 2,
  deaths: 2,
  assists: 2,
  ...extra,
});

const match = (id: string, tournamentId: string, day: string, lines: PlayerLine[][]): Match => ({
  id,
  tournamentId,
  stageId: "s",
  roundId: "r",
  scheduledAt: `${day}T10:00:00Z`,
  bestOf: lines.length,
  status: "finished",
  sides: [{ competitorId: "t1" }, { competitorId: "t2" }],
  games: lines.map((l, i) => ({
    label: `Game ${i + 1}`,
    status: "finished" as const,
    winner: 0,
    lines: l,
  })),
});

describe("Kiming's own record of a player", () => {
  const matches = [
    match("m1", "ev1", "2026-03-01", [
      [line("a", 0, { kills: 6, deaths: 1, rating: 1.3 }), line("b", 0), line("x", 1)],
      [line("a", 0, { kills: 4, deaths: 3, rating: 1.1 }), line("c", 0), line("x", 1)],
    ]),
    match("m2", "ev2", "2026-05-01", [[line("a", 1), line("x", 0)]]),
  ];

  test("events by team, with games, wins and the source's rating", () => {
    const events = ownEvents(
      matches,
      [
        {
          id: "ev1",
          name: "Event One",
          start: "2026-02-28",
          tier: "S",
          discipline: "cs2",
          placements: [{ place: "1st", rank: 1, competitorIds: ["t1"] }],
        },
      ],
      "a",
    );
    expect(events.find((e) => e.page === "ev1")).toMatchObject({
      team: "t1",
      year: "2026",
      games: 2,
      wins: 2,
      kills: 10,
      deaths: 4,
      sourceRating: 1.2,
      rating: 1.2,
      place: "1st",
      src: "kiming",
    });
    // On the other side in the second event, and lost.
    expect(events.find((e) => e.page === "ev2")).toMatchObject({ team: "t2", wins: 0, games: 1 });
  });

  test("who played for a team at an event, the most games first", () => {
    expect(playedFor(matches.slice(0, 1), "t1")).toEqual([
      { playerId: "a", games: 2 },
      { playerId: "b", games: 1 },
      { playerId: "c", games: 1 },
    ]);
  });
});

describe("which team a source's name means", () => {
  const teams = [
    { id: "ff", name: "Falcons Force", short: "FF" },
    { id: "fal", name: "Falcons", short: "FAL" },
    { id: "fa", name: "Falcons Academy", short: "FA" },
    { id: "vit", name: "Team Vitality", short: "VIT" },
    { id: "vita", name: "Vitality Academy", short: "VITA" },
  ];
  test("the same name wins over a name that contains it", () => {
    expect(bestTeam("Falcons", teams)?.id).toBe("fal");
    expect(bestTeam("Falcons Force", teams)?.id).toBe("ff");
  });
  test("a looser match counts where it is the nearest", () => {
    expect(bestTeam("Vitality", teams)?.id).toBe("vit");
    expect(bestTeam("Nobody", teams)).toBeUndefined();
  });
});
