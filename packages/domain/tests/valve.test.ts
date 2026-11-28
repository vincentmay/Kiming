import { describe, expect, test } from "vite-plus/test";
import {
  globalStandings,
  likelyStandings,
  playingSince,
  readLineupMatches,
  readStandings,
} from "../src/sources/valve.ts";

// The head of the worldwide standings as Valve's repository had them on 2026-11-16.
const TABLE = `### Standings as of 2026_11_02<br />
<br />

| Standing | Points | Team Name            | Roster                                               |                                    |
| :- | -: | :- | :- | :- |
| 1        |   1960 | MOUZ                 | PR, Spinx, torzsi, xelex, xertioN                    | [details](details/2026_11_02/0001--mouz.md) |
| 2        |   1922 | Vitality             | flameZ, jL, mezii, ropz, ZywOo                       | [details](details/2026_11_02/0002--vitality.md) |
`;

describe("Valve's standings", () => {
  test("the rows of the table are read, and nothing else", () => {
    expect(readStandings(TABLE)).toEqual([
      {
        rank: 1,
        points: 1960,
        team: "MOUZ",
        roster: ["PR", "Spinx", "torzsi", "xelex", "xertioN"],
        details: "details/2026_11_02/0001--mouz.md",
      },
      {
        rank: 2,
        points: 1922,
        team: "Vitality",
        roster: ["flameZ", "jL", "mezii", "ropz", "ZywOo"],
        details: "details/2026_11_02/0002--vitality.md",
      },
    ]);
    expect(readStandings("not a table")).toEqual([]);
  });

  test("the likely days of a ranking are the first Mondays, latest first", () => {
    const likely = likelyStandings(Date.UTC(2026, 10, 16), 3);
    expect(likely.map((l) => l.file)).toEqual([
      "standings_global_2026_11_02.md",
      "standings_global_2026_10_05.md",
      "standings_global_2026_09_07.md",
    ]);
    // On the first of a month that begins on a Tuesday, this month's Monday is still to come.
    expect(likelyStandings(Date.UTC(2026, 11, 1), 2).map((l) => l.date)).toEqual(["2026-11-02"]);
  });

  test("the worldwide standings are found among a folder's files, oldest first", () => {
    const listing = [
      { name: "standings_global_2026_11_02.md" },
      { name: "standings_europe_2026_11_02.md" },
      { name: "details" },
      { name: "standings_global_2026_10_05.md" },
    ];
    expect(globalStandings(listing)).toEqual([
      { file: "standings_global_2026_10_05.md", date: "2026-10-05" },
      { file: "standings_global_2026_11_02.md", date: "2026-11-02" },
    ]);
    expect(globalStandings({ message: "rate limited" })).toEqual([]);
  });

  test("a lineup's matches say since when each of its players has played in it", () => {
    // G2's file of 2026-11-02, a few of its rows: r1nkle came in for SunPayus in July.
    const file = `| Match Played | Match ID | Date       | Opponent       | W/L | Age Weight | Event Weight | Bounty Collected | Opponent Network | LAN Wins  | H2H Adj. | Roster                                    |
| -: | -: | :- | :- | :- | :- | :- | :- | :- | :- | -: | :- |
|           41 |      184 | 2026-10-26 | DENDELE        | L   | 1.000      | -            | -                | -                | -         |   -23.14 | HeavyGod, huNter-, MATYS, NertZ, r1nkle   |
|           17 |     4018 | 2026-07-22 | Nemiga         | W   | 0.513      | 0.903        | 0.476 (0.221)    | 0.990 (0.458)    | -         |     8.50 | HeavyGod, huNter-, MATYS, NertZ, r1nkle   |
|           16 |     4626 | 2026-06-19 | Spirit         | L   | 0.294      | -            | -                | -                | -         |    -2.16 | HeavyGod, huNter-, MATYS, NertZ, SunPayus |
|            1 |     5870 | 2026-05-08 | Fisher College | W   | 0.017      | -            | -                | -                | -         |     0.00 | HeavyGod, huNter-, MATYS, NertZ, SunPayus |`;
    const matches = readLineupMatches(file);
    expect(matches.map((m) => m.date)).toEqual([
      "2026-10-26",
      "2026-07-22",
      "2026-06-19",
      "2026-05-08",
    ]);
    // The four who played in every match listed: the file cannot say since when.
    expect(playingSince(matches)).toEqual({ r1nkle: "2026-07-22" });
  });
});
