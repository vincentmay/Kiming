import { describe, expect, test } from "vite-plus/test";
import { Identities } from "../src/identity.ts";
import {
  akaFor,
  cardOf,
  fileOfImage,
  latin,
  personOf,
  readArticles,
  readFacts,
  readList,
  readNames,
  settleIds,
  slugsOf,
  titleOf,
} from "../src/people.ts";
import { KEY } from "../writer/worker.ts";

const E = "http://www.wikidata.org/entity/";
const lit = (value: string, lang?: string) => ({ value, ...(lang && { "xml:lang": lang }) });
const alias = { k: { value: "alias" } };
const answer = (rows: Record<string, { value: string }>[]) => ({ results: { bindings: rows } });

/** Bobby Fischer and Mikhail Tal, as Wikidata answers for them. */
const facts = answer([
  { p: lit(`${E}Q41314`), k: lit("chessgames"), v: lit("19233") },
  { p: lit(`${E}Q41314`), k: lit("born"), v: lit("1943-03-09T00:00:00Z") },
  { p: lit(`${E}Q41314`), k: lit("died"), v: lit("2008-01-17T00:00:00Z") },
  { p: lit(`${E}Q41314`), k: lit("citizen"), v: lit(`${E}Q189`), iso: lit("IS") },
  { p: lit(`${E}Q41314`), k: lit("citizen"), v: lit(`${E}Q30`), iso: lit("US") },
  { p: lit(`${E}Q160702`), k: lit("citizen"), v: lit(`${E}Q29`), iso: lit("ES") },
  { p: lit(`${E}Q160702`), k: lit("citizen"), v: lit(`${E}Q241`), iso: lit("CU") },
  { p: lit(`${E}Q160702`), k: lit("birth"), v: lit(`${E}Q241`), iso: lit("CU") },
  { p: lit(`${E}Q41314`), k: lit("title"), v: lit("International Master", "en") },
  { p: lit(`${E}Q41314`), k: lit("title"), v: lit("Grandmaster", "en") },
  {
    p: lit(`${E}Q41314`),
    k: lit("image"),
    v: lit("http://commons.wikimedia.org/wiki/Special:FilePath/Bobby%20Fischer%201972.jpg"),
  },
  { p: lit(`${E}Q41314`), k: lit("family"), v: lit("Fischer", "en") },
  { p: lit(`${E}Q182565`), k: lit("born"), v: lit("1936-11-09T00:00:00Z") },
  { p: lit(`${E}Q182565`), k: lit("died"), v: lit("1992-06-28T00:00:00Z") },
  { p: lit(`${E}Q182565`), k: lit("sport"), v: lit(`${E}Q211`), iso: lit("LV") },
  { p: lit(`${E}Q182565`), k: lit("citizen"), v: lit(`${E}Q15180`), iso: lit("SU") },
  { p: lit(`${E}Q1001`), k: lit("fide"), v: lit("1503014") },
  { p: lit(`${E}Q1001`), k: lit("fide"), v: lit("not a number") },
]);
const names = answer([
  { p: lit(`${E}Q41314`), v: lit("Bobby Fischer", "en") },
  { p: lit(`${E}Q41314`), v: lit("Boby Fischer", "en"), ...alias },
  { p: lit(`${E}Q41314`), v: lit("Robert James Fischer", "en"), ...alias },
  { p: lit(`${E}Q41314`), v: lit("Robert James “Bobby” Fischer", "en"), ...alias },
  { p: lit(`${E}Q41314`), v: lit("Бобби Фишер", "ru") },
  { p: lit(`${E}Q41314`), v: lit("bobby fischer", "it") },
  { p: lit(`${E}Q182565`), v: lit("Mikhail Tal", "en") },
  { p: lit(`${E}Q182565`), v: lit("Michail Tal", "de") },
  { p: lit(`${E}Q182565`), v: lit("Mihail Tal", "ro") },
  { p: lit(`${E}Q182565`), v: lit("Mikhaïl Tal", "fr") },
  { p: lit(`${E}Q182565`), v: lit("Michaił Tal", "pl") },
  { p: lit(`${E}Q182565`), v: lit("Михаил Таль", "ru") },
  { p: lit(`${E}Q182565`), v: lit("Tal, Mikhail", "en"), ...alias },
]);
const articles = answer([
  { p: lit(`${E}Q41314`), a: lit("https://en.wikipedia.org/wiki/Bobby_Fischer"), lang: lit("en") },
  { p: lit(`${E}Q41314`), a: lit("https://de.wikipedia.org/wiki/Bobby_Fischer"), lang: lit("de") },
  { p: lit(`${E}Q182565`), a: lit("https://de.wikipedia.org/wiki/Michail_Tal"), lang: lit("de") },
  { p: lit(`${E}Q182565`), a: lit("https://commons.wikimedia.org/x"), lang: lit("en") },
]);

describe("what Wikidata answers", () => {
  const f = readFacts(facts);
  const n = readNames(names);
  const a = readArticles(articles);

  test("the list of people, with their sitelinks", () => {
    expect(
      readList(answer([{ p: lit(`${E}Q41314`), links: lit("140") }, { p: lit("x") }])),
    ).toEqual([{ q: "Q41314", links: 140 }]);
  });

  test("facts: the highest title, the country played for first, years, picture", () => {
    expect(f.get("Q41314")).toEqual({
      fides: [],
      chessgames: "19233",
      born: 1943,
      died: 2008,
      country: "US",
      title: "GM",
      image: "Bobby Fischer 1972.jpg",
      family: "Fischer",
    });
    expect(f.get("Q182565")?.country).toBe("LV");
    // Born in Havana: Cuban before Spanish.
    expect(f.get("Q160702")?.country).toBe("CU");
    expect(f.get("Q1001")?.fides).toEqual([1503014]);
  });

  test("a person: names in Latin letters each once, the article in English first", () => {
    const fischer = personOf("Q41314", f.get("Q41314"), n.get("Q41314")!, a.get("Q41314"))!;
    expect(fischer).toMatchObject({
      q: "Q41314",
      id: "wd-Q41314",
      name: "Bobby Fischer",
      family: "Fischer",
      born: 1943,
      died: 2008,
      wiki: "https://en.wikipedia.org/wiki/Bobby_Fischer",
      links: 2,
    });
    // The label is the name, though an alias is listed first.
    expect(fischer.aka).toEqual([
      "Bobby Fischer",
      "Boby Fischer",
      "Robert James Fischer",
      "Robert James Bobby Fischer",
    ]);
    // A title alone is no name.
    expect(
      personOf(
        "Q9",
        undefined,
        [
          { lang: "en", name: "A Bc" },
          { lang: "en", name: "GM", alias: true },
        ],
        new Map([["en", "https://en.wikipedia.org/wiki/A"]]),
      )?.aka,
    ).toEqual(["A Bc"]);
    expect(fischer.names).toContain("Бобби Фишер");
    const tal = personOf("Q182565", f.get("Q182565"), n.get("Q182565")!, a.get("Q182565"))!;
    expect(tal.name).toBe("Mikhail Tal");
    // English first, then the languages most read (German before Romanian).
    expect(tal.aka).toEqual(["Mikhail Tal", "Tal, Mikhail", "Michail Tal", "Mihail Tal"]);
    // The only article is German, and the Commons link is no article.
    expect(tal.wiki).toBe("https://de.wikipedia.org/wiki/Michail_Tal");
    expect(tal.links).toBe(1);
  });

  test("nobody without a Wikipedia article is in", () => {
    expect(personOf("Q1001", f.get("Q1001"), [{ lang: "en", name: "X Y" }], undefined)).toBe(
      undefined,
    );
  });

  test("two people of one FIDE id: the better known keeps it", () => {
    const one = { q: "Q1", id: "fide-5", fide: 5, name: "A B", names: [], aka: [], links: 3 };
    const two = { ...one, q: "Q2", links: 1 };
    expect(settleIds([two, one]).map((p) => [p.q, p.id, p.fide])).toEqual([
      ["Q1", "fide-5", 5],
      ["Q2", "wd-Q2", undefined],
    ]);
  });

  test("titles, scripts and pictures", () => {
    expect(titleOf(["FIDE Master", "International Master"])).toBe("IM");
    expect(titleOf(["Woman Grandmaster"])).toBe("WGM");
    expect(titleOf(["honorary title"])).toBeUndefined();
    expect(latin("Mikhaïl Tal")).toBe(true);
    expect(latin("Michaił Tal")).toBe(true);
    expect(latin("Михаил Таль")).toBe(false);
    expect(latin("鮑比·費雪")).toBe(false);
    expect(fileOfImage("http://commons.wikimedia.org/wiki/Special:FilePath/A%20b_c.jpg")).toBe(
      "A b c.jpg",
    );
  });

  test("the names a game would write: family first and as written, never thin", () => {
    expect(
      slugsOf({ family: "Steinitz", aka: ["Wilhelm Steinitz", "William Steinitz", "Steinitz"] }),
    ).toEqual(["wilhelm-steinitz", "steinitz-wilhelm", "william-steinitz", "steinitz-william"]);
    expect(slugsOf({ family: "Tal", aka: ["Tal, Mikhail", "M. Tal"] })).toEqual(["tal-mikhail"]);
  });

  test("a card for the pages, and the words for search", () => {
    const p = {
      q: "Q41314",
      id: "wd-Q41314",
      name: "Bobby Fischer",
      family: "Fischer",
      names: [],
      aka: ["Bobby Fischer", "Robert James Fischer", "bobby fischer"],
      born: 1943,
      died: 2008,
      country: "US",
      title: "GM",
      image: "Bobby Fischer 1972.jpg",
      picture: "a/ab/B.jpg/250px-B.jpg",
      credit: "X, CC BY 2.0, Wikimedia Commons",
      links: 90,
      wiki: "https://en.wikipedia.org/wiki/Bobby_Fischer",
    };
    expect(cardOf(p)).toEqual({
      q: "Q41314",
      name: "Bobby Fischer",
      family: "Fischer",
      born: 1943,
      died: 2008,
      country: "US",
      title: "GM",
      picture: "a/ab/B.jpg/250px-B.jpg",
      credit: "X, CC BY 2.0, Wikimedia Commons",
      wiki: "https://en.wikipedia.org/wiki/Bobby_Fischer",
    });
    expect(akaFor(p)).toEqual(["Robert James Fischer"]);
  });

  test("the people files are names the writer takes", () => {
    expect(KEY.test("chess/wikidata-people/v1/people.json")).toBe(true);
    expect(KEY.test("chess/wikidata-people/v1/q/12.0123456789ab.json")).toBe(true);
  });
});

describe("identity with Wikidata's people", () => {
  const ids = new Identities([
    { q: "Q1001", id: "fide-1503014", fide: 1503014, slugs: ["carlsen-magnus"] },
    {
      q: "Q41314",
      id: "wd-Q41314",
      born: 1943,
      died: 2008,
      slugs: ["fischer-bobby", "fischer-robert-james"],
    },
    { q: "Q4", id: "wd-Q4", born: 1836, died: 1900, slugs: ["steinitz-william"] },
    // Two people of one name: neither is found by it.
    { q: "Q5", id: "wd-Q5", born: 1900, died: 2021, slugs: ["smith-john"] },
    { q: "Q6", id: "wd-Q6", born: 1910, died: 2022, slugs: ["smith-john"] },
    // A living player without FIDE id is never found by name.
    { q: "Q7", id: "wd-Q7", born: 1990, slugs: ["doe-jane"] },
  ]);
  ids.see({ name: "Carlsen, Magnus", fide: 1503014 });
  ids.close();

  test("a FIDE id leads to the person", () => {
    expect(ids.person("fide-1503014")?.q).toBe("Q1001");
    expect(ids.person("wd-Q41314")?.q).toBe("Q41314");
    expect(ids.person("fide-1")).toBeUndefined();
  });

  test("a great player of the past, by name, at a game of their lifetime", () => {
    expect(ids.key({ name: "Fischer, Robert James" }, "t", "1972-07-11")).toBe("wd-Q41314");
    expect(ids.key({ name: "Fischer, Bobby" }, "t", "1992-09-02")).toBe("wd-Q41314");
    // Before they could play, after they died, or a namesake with a FIDE id: not them.
    expect(ids.key({ name: "Fischer, Bobby" }, "t", "1945-01-01")).toMatch(/^name-/);
    expect(ids.key({ name: "Fischer, Bobby" }, "t", "2024-05-18")).toMatch(/^name-/);
    expect(ids.key({ name: "Smith, John" }, "t", "2000-01-01")).toMatch(/^name-/);
    expect(ids.key({ name: "Doe, Jane" }, "t", "2020-01-01")).toMatch(/^name-/);
    expect(ids.key({ name: "Carlsen, Magnus" }, "t", "2020-01-01")).toBe("name-carlsen-magnus");
  });

  test("a game naming someone long dead is an old game shown again", () => {
    expect(ids.ghost({ name: "Steinitz, William" }, "2024-05-18")?.q).toBe("Q4");
    expect(ids.ghost({ name: "Steinitz, William" }, "1890-01-01")).toBeUndefined();
    expect(ids.ghost({ name: "Fischer, Bobby", fide: 9 }, "2024-05-18")).toBeUndefined();
  });
});
