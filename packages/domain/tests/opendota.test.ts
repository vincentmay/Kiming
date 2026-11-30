import { readFileSync } from "node:fs";
import { describe, expect, test } from "vite-plus/test";
import {
  type OdHero,
  type OdMatch,
  type OdPro,
  findMaps,
  heroesOf,
  proMatchesUrl,
  radiantSide,
  readMatch,
} from "../src/sources/opendota.ts";

/**
 * OpenDota as it answered on 2026-11-30: its newest professional maps (BLAST Slam IX's grand
 * final among them, Team Liquid beating Team Yandex 3–2 on 2026-11-29), its heroes, and two of
 * that final's maps, cut to the fields Kiming reads.
 */
const read = <T>(name: string): T =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8")) as T;
const pro = read<OdPro[]>("opendota-pro");
const heroes = heroesOf(read<OdHero[]>("opendota-heroes"));
const [first, last] = read<OdMatch[]>("opendota-matches");

// The final as PandaScore would give it: its own order of the two teams.
const sides = [
  { name: "Team Liquid", short: "LIQ" },
  { name: "Team Yandex", short: "TY" },
];
const scheduledAt = "2026-11-29T15:00:00Z";
const winners = [0, 0, 1, 1, 0];

describe("OpenDota", () => {
  test("pages back from a map", () => {
    expect(proMatchesUrl()).toBe("https://api.opendota.com/api/proMatches");
    expect(proMatchesUrl(9110755125)).toBe(
      "https://api.opendota.com/api/proMatches?less_than_match_id=9110755125",
    );
  });

  test("tells which side played Radiant, and leaves other teams alone", () => {
    const map = pro.find((m) => m.match_id === 9110755125)!;
    expect(radiantSide(map, sides)).toBe(1);
    expect(radiantSide(map, [...sides].reverse())).toBe(0);
    expect(radiantSide(map, [sides[0]!, { name: "Natus Vincere", short: "NAVI" }])).toBeUndefined();
    // Amateur leagues name no teams.
    expect(radiantSide(pro[0]!, sides)).toBeUndefined();
  });

  test("finds a series' maps by its teams, its day and who won each", () => {
    const found = findMaps(pro, sides, scheduledAt, winners);
    expect(found?.map((x) => x.map.match_id)).toEqual([
      9110755125, 9110886933, 9111004946, 9111100243, 9111239590,
    ]);
    expect(found?.map((x) => x.radiant)).toEqual([1, 0, 1, 0, 1]);
  });

  test("leaves a series alone where the maps say otherwise", () => {
    // Another winner of a map: some other series, or one of the two sources is wrong.
    expect(findMaps(pro, sides, scheduledAt, [0, 1, 1, 1, 0])).toBeUndefined();
    // A map the store has no winner for, or one it does not have.
    expect(findMaps(pro, sides, scheduledAt, [0, 0, 1, 1, undefined])).toBeUndefined();
    expect(findMaps(pro, sides, scheduledAt, [0, 0, 1, 1])).toBeUndefined();
    // Another day.
    expect(findMaps(pro, sides, "2026-11-26T15:00:00Z", winners)).toBeUndefined();
  });

  test("reads a map as the series' sides see it", () => {
    const game = readMatch(first!, 1, heroes, [
      [{ id: "dota2-micke", handle: "miCKe" }],
      [{ id: "dota2-ame", handle: "Ame" }],
    ]);
    // Team Yandex played Radiant and lost: Liquid's kills first.
    expect(game.firstSide).toBe(1);
    expect(game.winner).toBe(0);
    expect(game.scores).toEqual([31, 28]);
    expect(game.clock).toBe(3294);
    expect(game.ref).toBe("9110755125");
    expect(game.lines).toHaveLength(10);
    const micke = game.lines!.find((l) => l.handle === "m1CKe");
    // OpenDota writes "m1CKe": a handle that is not quite the roster's links to nobody.
    expect(micke).toMatchObject({
      playerId: "",
      side: 0,
      champion: "Luna",
      kills: 11,
      deaths: 5,
      assists: 12,
      gold: 38905,
      cs: 859,
      damage: 57364,
    });
    expect(game.lines!.find((l) => l.handle === "AMMAR_THE_F")).toMatchObject({ side: 1 });
    expect(game.lines!.filter((l) => l.side === 0)).toHaveLength(5);
    // The draft: five picks a side; the bans in the order they were made.
    expect(game.draft?.picks.map((p) => p.length)).toEqual([5, 5]);
    expect(game.draft?.bans.map((b) => b.length)).toEqual([7, 7]);
    expect(game.draft?.bans[1]?.slice(0, 2)).toEqual([
      { name: "Monkey King", key: "monkey_king" },
      { name: "Largo", key: "largo" },
    ]);
  });

  test("links a line to the roster where the names agree", () => {
    // Written another way, it is still the same name; on the other side it is not theirs.
    const game = readMatch(last!, 1, heroes, [[{ id: "dota2-boxi", handle: "BOXI" }], []]);
    expect(game.lines!.filter((l) => l.playerId === "dota2-boxi")).toMatchObject([
      { handle: "Boxi", side: 0 },
    ]);
    const wrong = readMatch(last!, 0, heroes, [[{ id: "dota2-boxi", handle: "Boxi" }], []]);
    expect(wrong.lines!.some((l) => l.playerId)).toBe(false);
  });

  test("takes the heroes played for picks where there is no draft", () => {
    const game = readMatch({ ...first!, picks_bans: null }, 0, heroes);
    expect(game.draft?.picks[0]).toHaveLength(5);
    expect(game.draft?.bans).toEqual([[], []]);
  });
});
