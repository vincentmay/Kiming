import { readFileSync } from "node:fs";
import { describe, expect, test } from "vite-plus/test";
import {
  type StoredMatch,
  type WikiMatch,
  daysFit,
  fieldsOf,
  plain,
  plan,
  readArticle,
  sameTeam,
  teamKey,
  templates,
  titleFits,
} from "../src/sources/wikipedia.ts";

/**
 * "PGL Major Singapore 2026" as Wikipedia had it on 2026-11-28 (revision 1388520561), trimmed
 * to its infobox, headings, matches and the head of its playoff bracket. Text CC BY-SA 4.0.
 */
const { parse } = JSON.parse(
  readFileSync(new URL("./fixtures/wikipedia-major.json", import.meta.url), "utf8"),
) as { parse: { title: string; revid: number; wikitext: string } };
/** The store's matches of the same event that morning, as the job reads them. */
const stored = JSON.parse(
  readFileSync(new URL("./fixtures/wikipedia-stored.json", import.meta.url), "utf8"),
) as StoredMatch[];
const article = readArticle(parse.wikitext);
const find = (a: string, b: string) => article.find((m) => m.teams[0] === a && m.teams[1] === b)!;

describe("reading a Major's article", () => {
  test("every match with both teams named is read; the bracket of unknowns is not", () => {
    expect(templates(parse.wikitext, "Esports match")).toHaveLength(57);
    expect(article).toHaveLength(57);
  });

  test("a match has its teams, series score, maps and day", () => {
    expect(find("HEROIC", "Imperial")).toEqual({
      teams: ["HEROIC", "Imperial"],
      score: [0, 1],
      pending: false,
      maps: [{ name: "Mirage", scores: [6, 13] }],
      day: "2026-11-24",
    });
  });

  test("a map not played is named but has no score", () => {
    const m = find("Imperial", "FlyQuest");
    expect(m.score).toEqual([0, 2]);
    expect(m.maps).toEqual([
      { name: "Dust II", scores: [11, 13] },
      { name: "Cache", scores: [9, 13] },
      { name: "Inferno" },
    ]);
  });

  test("a match not filled in yet says nothing about its result", () => {
    const waiting = article.filter((m) => m.pending);
    expect(waiting.length).toBeGreaterThan(0);
    for (const m of waiting) {
      expect(m.score).toBeUndefined();
      expect(m.maps.every((map) => !map.scores)).toBe(true);
    }
  });

  test("links, notes and emphasis are taken off a value", () => {
    expect(plain("[[Heroic (esports)|HEROIC]]")).toBe("HEROIC");
    expect(plain("[[Eternal Fire (esports)]]")).toBe("Eternal Fire");
    expect(plain("GOSH{{efn|name=BCGameName}}")).toBe("GOSH");
    expect(plain("''TBD''")).toBe("TBD");
    expect(fieldsOf("{{Esports match | team1 = [[A|B]] | team2 = C{{efn|x=y}} }}")).toEqual({
      team1: "[[A|B]]",
      team2: "C{{efn|x=y}}",
    });
  });
});

describe("telling teams apart", () => {
  test("two sources' spellings of one team give one key", () => {
    const pairs: [string, string][] = [
      ["Team Liquid", "Liquid"],
      ["FaZe Clan", "FaZe"],
      ["FUT Esports", "FUT"],
      ["BetBoom Team", "BETBOOM"],
      ["Ninjas in Pyjamas", "NIP"],
      ["Made in Brazil", "MIBR"],
      ["The MongolZ", "TheMongolz"],
      ["DENDELE", "DENDELE CS"],
      ["Aurora Gaming", "Aurora"],
      ["G2 Esports", "G2"],
    ];
    for (const [a, b] of pairs) expect(sameTeam(teamKey(a), teamKey(b)), `${a} / ${b}`).toBe(true);
  });

  test("short names are not taken as the start of a longer one", () => {
    expect(sameTeam(teamKey("9z"), teamKey("9INE"))).toBe(false);
    expect(sameTeam(teamKey("G2"), teamKey("GamerLegion"))).toBe(false);
    expect(sameTeam(teamKey("Vitality"), teamKey("Virtus.pro"))).toBe(false);
  });
});

describe("pairing the article with the store", () => {
  const result = plan(article, stored);

  test("every match of the store with both teams known is found in the article", () => {
    const named = stored.filter((m) => m.sides.every((s) => s.name));
    expect(result.paired).toBe(named.length);
    expect(result.disagreements).toEqual([]);
  });

  test("every finished map gets its name and score, and the winners agree", () => {
    const maps = result.fills.reduce((n, f) => n + f.games.length, 0);
    expect(result.fills.length).toBeGreaterThan(40);
    expect(maps).toBeGreaterThan(60);
    for (const fill of result.fills) {
      const m = stored.find((s) => s.id === fill.id)!;
      for (const g of fill.games) {
        expect(m.games[g.index]!.winner).toBe(g.winner);
        expect(g.scores[g.winner]!).toBeGreaterThan(g.scores[1 - g.winner]!);
        expect(g.label).toMatch(/^[A-Z]/);
      }
    }
  });

  test("the score is turned round where the store names the teams the other way", () => {
    const at = "2026-11-24T04:00:00Z";
    const ours: StoredMatch = {
      id: "x",
      scheduledAt: at,
      status: "finished",
      sides: [{ name: "Imperial" }, { name: "Heroic" }],
      games: [{ label: "Map 1", status: "finished", winner: 0 }],
    };
    expect(plan(article, [ours]).fills).toEqual([
      { id: "x", games: [{ index: 0, label: "Mirage", scores: [13, 6], winner: 0 }] },
    ]);
  });

  test("where the winners differ, nothing is taken and it is said", () => {
    const ours: StoredMatch = {
      id: "y",
      scheduledAt: "2026-11-24T04:00:00Z",
      status: "finished",
      sides: [{ name: "Heroic" }, { name: "Imperial" }],
      games: [{ label: "Map 1", status: "finished", winner: 0 }],
    };
    const p = plan(article, [ours]);
    expect(p.fills).toEqual([]);
    expect(p.disagreements).toHaveLength(1);
  });

  test("two meetings of the same teams are told apart by their day", () => {
    const a: WikiMatch = {
      teams: ["A Team", "B Team"],
      score: [1, 0],
      pending: false,
      maps: [{ name: "Nuke", scores: [13, 5] }],
      day: "2026-11-24",
    };
    const b: WikiMatch = { ...a, maps: [{ name: "Anubis", scores: [13, 9] }], day: "2026-12-10" };
    const ours: StoredMatch = {
      id: "z",
      scheduledAt: "2026-12-10T08:00:00Z",
      status: "finished",
      sides: [{ name: "A Team" }, { name: "B Team" }],
      games: [{ label: "Map 1", status: "finished", winner: 0 }],
    };
    expect(plan([a, b], [ours]).fills[0]!.games[0]!.label).toBe("Anubis");
    // A meeting the article does not have yet is not mistaken for the earlier one.
    expect(plan([a], [ours]).paired).toBe(0);
  });

  test("a game the store has not finished is not filled in", () => {
    const ours: StoredMatch = {
      id: "w",
      scheduledAt: "2026-11-24T04:00:00Z",
      status: "live",
      sides: [{ name: "Heroic" }, { name: "Imperial" }],
      games: [{ label: "Map 1", status: "live" }],
    };
    expect(plan(article, [ours]).fills).toEqual([]);
  });
});

describe("finding the article", () => {
  test("a Major of the event's year that shares a word of its name", () => {
    expect(titleFits("PGL Major Singapore 2026", "PGL Major Singapore 2026", "2026")).toBe(true);
    expect(titleFits("IEM Cologne Major 2026", "PGL Major Singapore 2026", "2026")).toBe(false);
    expect(titleFits("PGL Major Copenhagen 2024", "PGL Major Singapore 2026", "2026")).toBe(false);
    expect(titleFits("PGL Astana 2026", "PGL Astana 2026", "2026")).toBe(false);
  });

  test("whose matches are played on the event's days", () => {
    expect(daysFit(article, "2026-11-24", "2026-12-13")).toBe(true);
    expect(daysFit(article, "2026-06-02", "2026-06-21")).toBe(false);
  });
});
