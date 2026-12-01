import { describe, expect, test } from "vite-plus/test";
import type { Player, Team } from "../src/model.ts";
import { foldText, namedTerms, searchHolds, searchTerms, searchText } from "../src/search.ts";

const player = (handle: string, name?: string): Player => ({
  kind: "player",
  id: `p-${handle}`,
  discipline: "trackmania",
  handle,
  ...(name && { name }),
  country: "",
});

const team: Team = {
  kind: "team",
  id: "t-navi",
  discipline: "cs2",
  name: "Natus Vincere",
  short: "NAVI",
  region: "EU",
};

/** Whether a search for what was typed would find the terms, as Convex matches them. */
function finds(terms: string, typed: string): boolean {
  const have = terms.split(" ");
  const asked = searchText(typed).split(" ");
  const last = asked.pop()!;
  return asked.every((w) => have.includes(w)) && have.some((w) => w.startsWith(last));
}

describe("search words", () => {
  test("accents and case are folded", () => {
    expect(foldText("Lê Quang Liêm")).toBe("le quang liem");
    expect(foldText("Jan-Krzysztof Duda Łódź")).toBe("jan-krzysztof duda lodz");
    expect(foldText("Ø Æ ß")).toBe("o ae ss");
    expect(finds(searchTerms(player("Le", "Lê Quang Liêm")), "liem")).toBe(true);
  });

  test("a handle joined by punctuation is found by its letters", () => {
    expect(finds(searchTerms(player("MASSA_")), "massa")).toBe(true);
    expect(finds(searchTerms(player("Zy.__.")), "zy")).toBe(true);
    expect(finds(searchTerms(player("OxiD._.")), "oxid")).toBe(true);
  });

  test("the middle of a handle is found, by where its case changes and by its endings", () => {
    const terms = searchTerms(player("EvenOliveTM.exe"));
    expect(finds(terms, "olive")).toBe(true);
    expect(finds(terms, "olivetm")).toBe(true);
    expect(finds(terms, "even")).toBe(true);
    // A word that is only a handle's middle, not where its case changes.
    expect(finds(searchTerms(player("bmxbandit.")), "bandit")).toBe(true);
  });

  test("a handle with a tag before it is found by the handle", () => {
    expect(finds(searchTerms(player("[BIG] Massa")), "massa")).toBe(true);
    expect(finds(searchTerms(player("BIG.Massa")), "massa")).toBe(true);
  });

  test("a team by its name and its short tag", () => {
    const terms = searchTerms(team);
    expect(finds(terms, "navi")).toBe(true);
    expect(finds(terms, "vincere")).toBe(true);
    expect(finds(terms, "natus vin")).toBe(true);
  });

  test("words are cut to Convex's 32 characters", () => {
    const terms = searchTerms(player("a".repeat(50)));
    expect(terms.split(" ").every((w) => w.length <= 32)).toBe(true);
  });

  test("what is shown holds what was typed, accents and case aside", () => {
    expect(searchHolds("Lê Quang Liêm", "liem")).toBe(true);
    expect(searchHolds("MASSA_", "massa")).toBe(true);
    expect(searchHolds("Natus Vincere", "natusvin")).toBe(true);
    expect(searchHolds("Fnatic", "liquid")).toBe(false);
  });
});

describe("other names", () => {
  test("a person of note is found by the given and family name of every name they go by", () => {
    const terms = searchTerms(player("Fischer", "Bobby Fischer"), [
      "Robert James Fischer",
      "Michaił Tal",
    ]);
    for (const word of ["robert", "fischer", "bobby", "michail"])
      expect(finds(terms, word)).toBe(true);
    // Not the words between, which only make the row longer and rank it lower.
    expect(terms.split(" ")).not.toContain("james");
    // Their words are not cut into endings, as a handle's are.
    expect(terms.split(" ")).not.toContain("ames");
  });

  test("no more than sixteen words of them", () => {
    const many = Array.from({ length: 100 }, (_, i) => `Name${i} Other${i}`);
    const terms = searchTerms(player("X"), many).split(" ");
    expect(terms.length).toBeLessThanOrEqual(16 + 4);
  });
});

describe("a person of note's own index", () => {
  test("every word of every name, middle names and patronymics too, folded", () => {
    const named = namedTerms([
      "Bobby Fischer",
      "Robert James Fischer",
      "Michaił Nechemjewitsch Tal",
    ]);
    expect(named.split(" ")).toEqual(
      expect.arrayContaining([
        "bobby",
        "fischer",
        "robert",
        "james",
        "michail",
        "nechemjewitsch",
        "tal",
      ]),
    );
    expect(named.split(" ").filter((w) => w === "fischer")).toHaveLength(1);
  });

  test("no more than sixty-four words", () => {
    const many = Array.from({ length: 100 }, (_, i) => `Name${i} Other${i}`);
    expect(namedTerms(many).split(" ").length).toBe(64);
  });
});
