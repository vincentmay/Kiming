import { describe, expect, test } from "vite-plus/test";
import {
  type Known,
  LumbraIdentity,
  eventKey,
  fitOf,
  inLife,
  knownOf,
  seatName,
  variantsOf,
} from "../src/lumbra-identity.ts";
import type { WikiPerson } from "../src/people.ts";

const person = (p: Partial<WikiPerson> & Pick<WikiPerson, "q" | "name">): WikiPerson => ({
  id: p.fide ? `fide-${p.fide}` : `wd-${p.q}`,
  names: [],
  aka: [],
  links: 50,
  ...p,
});

const FISCHER = person({
  q: "Q41314",
  name: "Bobby Fischer",
  family: "Fischer",
  born: 1943,
  died: 2008,
  aka: ["Bobby Fischer", "Robert James Fischer", "Robert Fischer", "Robert J Fischer", "Fischer"],
});
const TAL = person({
  q: "Q102664",
  name: "Mikhail Tal",
  family: "Tal",
  born: 1936,
  died: 1992,
  aka: ["Mikhail Tal", "Mikhail Nekhemievich Tal", "Mihail Tal", "Misha Tal"],
});
const PETROSIAN = person({
  q: "Q180636",
  name: "Tigran Petrosian",
  family: "Petrosian",
  born: 1929,
  died: 1984,
  aka: ["Tigran Petrosian", "Tigran Vartanovich Petrosian", "Petrosian, Tigran Vartanovich"],
});
const PETROSIAN_L = person({
  q: "Q1",
  name: "Tigran L. Petrosian",
  family: "Petrosian",
  fide: 13301616,
  born: 1984,
  aka: ["Tigran L. Petrosian", "Tigran Levoni Petrosian"],
});
const ANAND = person({
  q: "Q2",
  name: "Viswanathan Anand",
  family: "Viswanathan",
  fide: 5000017,
  born: 1969,
  aka: ["Viswanathan Anand", "Vishy Anand", "V. Anand"],
});
const KARPOV = person({
  q: "Q3",
  name: "Anatoly Karpov",
  family: "Karpov",
  fide: 4100026,
  born: 1951,
  aka: ["Anatoly Karpov", "Anatoly Yevgenyevich Karpov"],
});
const CAPABLANCA = person({
  q: "Q4",
  name: "José Raúl Capablanca",
  family: "Capablanca",
  born: 1888,
  died: 1942,
  aka: ["José Raúl Capablanca", "Jose Capablanca", "Capablanca"],
});
const people = [FISCHER, TAL, PETROSIAN, PETROSIAN_L, ANAND, KARPOV, CAPABLANCA];

describe("names", () => {
  test("a seat's name, family first", () => {
    expect(seatName("Tal, Mikhail N")).toEqual({
      family: ["tal"],
      given: ["mikhail", "n"],
      numbered: false,
    });
    expect(seatName("Fischer, R.")).toMatchObject({ family: ["fischer"], given: ["r"] });
    expect(seatName("Capablanca")).toMatchObject({ family: ["capablanca"], given: [] });
    expect(seatName("Mikhail Tal")).toMatchObject({ family: ["tal"], given: ["mikhail"] });
    expect(seatName("Fischer, Thomas1").numbered).toBe(true);
  });

  test("a person's names, both ways where Wikidata's family name is not last", () => {
    const v = variantsOf(ANAND).map((x) => `${x.family}: ${x.given.join(" ")}`);
    expect(v).toContain("viswanathan: anand");
    expect(v).toContain("anand: viswanathan");
    expect(variantsOf(FISCHER).map((x) => x.given.join(" "))).toContain("robert james");
    // A family name of two words, though Wikidata names only its last ("Wely").
    const vanWely = { name: "Loek van Wely", family: "Wely", aka: ["Loek van Wely"] };
    expect(fitOf(seatName("Van Wely, Loek"), { variants: variantsOf(vanWely) })).toBe("full");
    // The family name first, though Wikidata names the last word ("Liêm").
    const liem = { name: "Lê Quang Liêm", family: "Liêm", aka: ["Lê Quang Liêm"] };
    expect(fitOf(seatName("Le, Quang Liem"), { variants: variantsOf(liem) })).toBe("full");
    // Given names agree word by word: another Le Quang is someone else.
    expect(fitOf(seatName("Le, Quang Long"), { variants: variantsOf(liem) })).toBeUndefined();
    const spassky = {
      name: "Boris Spassky",
      family: "Spassky",
      aka: ["Boris Vasilievich Spassky"],
    };
    expect(fitOf(seatName("Spassky, Boris Vasily"), { variants: variantsOf(spassky) })).toBe(
      "full",
    );
  });

  test("how a name fits a person", () => {
    const f = knownOf(FISCHER);
    expect(fitOf(seatName("Fischer, Robert James"), f)).toBe("full");
    expect(fitOf(seatName("Fischer, Robert J"), f)).toBe("full");
    expect(fitOf(seatName("Fischer, R."), f)).toBe("initial");
    expect(fitOf(seatName("Fischer"), f)).toBe("family");
    expect(fitOf(seatName("Fischer, Detlev"), f)).toBeUndefined();
    expect(fitOf(seatName("Fischer, Thomas1"), f)).toBeUndefined();
    // A second given name that is not theirs.
    expect(fitOf(seatName("Petrosian, Tigran L"), knownOf(PETROSIAN))).toBeUndefined();
    expect(fitOf(seatName("Petrosian, Tigran V"), knownOf(PETROSIAN))).toBe("full");
    expect(fitOf(seatName("Anand, Viswanathan"), knownOf(ANAND))).toBe("full");
  });

  test("a life, from eight years old", () => {
    const f = knownOf(FISCHER);
    expect(inLife(f, 1950)).toBe(false);
    expect(inLife(f, 1956)).toBe(true);
    expect(inLife(f, 2009)).toBe(false);
  });

  test("generic events tell nothing of who was there", () => {
    expect(eventKey("Unknown", 1970)).toBeUndefined();
    expect(eventKey("Casual game", 1858)).toBeUndefined();
    expect(eventKey("Palma de Mallorca Interzonal", 1970)).toBe(
      "Palma de Mallorca Interzonal|1970",
    );
  });
});

describe("LumbraIdentity", () => {
  type Seat = [string, number | undefined, number, string | undefined, number?, number?];
  const seats: Seat[] = [
    // Fischer: his whole name; an id Wikidata does not know (2000016), under his name.
    ["Fischer, Robert James", undefined, 1962, "Stockholm Interzonal|1962", 20],
    ["Fischer, Robert James", undefined, 1970, "Siegen Olympiad|1970", 10, 2740],
    ["Fischer, Robert James", undefined, 1971, "Candidates|1971", 10, 2760],
    ["Fischer, Robert James", undefined, 1972, "Reykjavik|1972", 10, 2785],
    // Another Robert Fischer, rated 1850, after three years of Bobby's at 2700: not Bobby.
    ["Fischer, Robert", undefined, 1973, "Open|1973", 3, 1850],
    // The same id on another Robert Fischer's club games, years after: not Bobby's.
    ["Fischer, Robert J", 2000016, 1986, "Club|1986", 4],
    // The 1992 match, a firm year alone: it does not reach 1995.
    ["Robert James Fischer", undefined, 1992, "Sveti Stefan|1992", 10],
    ["Fischer, Robert J", 2000016, 1995, "New York Open|1995", 2],
    ["Fischer, Robert J", 2000016, 1970, "Palma de Mallorca Interzonal|1970", 20],
    ["Fischer, Robert J", 2000016, 1972, "World Championship|1972", 20],
    ["Fischer, R.", undefined, 1970, "Palma de Mallorca Interzonal|1970", 3],
    ["Fischer, R.", undefined, 1988, "Bundesliga|1988", 3],
    // "Fischer, Robert" is Bobby in 1959 (firm games near) and someone else in 1985.
    ["Fischer, Robert", undefined, 1959, "Zurich|1959", 5],
    ["Fischer, Robert James", undefined, 1959, "Candidates|1959", 5],
    ["Fischer, Robert", undefined, 1985, "Club|1985", 5],
    ["Fischer, Robert", undefined, 1990, "Club|1990", 5],
    // Tal, by an old FIDE id and by his name.
    ["Tal, Mikhail N", undefined, 1960, "World Championship|1960", 30],
    ["Tal, M", undefined, 1960, "World Championship|1960", 2],
    // Petrosian: two of them.
    ["Petrosian, Tigran Vartanovich", undefined, 1964, "Moscow|1964", 3],
    ["Petrosian, Tigran Vartanovich", undefined, 1965, "Moscow|1965", 3],
    ["Petrosian, Tigran", undefined, 1966, "World Championship|1966", 20],
    ["Petrosian, Tigran", undefined, 2010, "Open|2010", 10],
    ["Petrosian, Tigran L", 13301616, 2010, "Open|2010", 10],
    // Karpov before FIDE's ids, and a namesake with a FIDE id in 2015.
    ["Karpov, Anatoly", undefined, 1974, "Candidates|1974", 40, 2700],
    ["Karpov, Anatoly", undefined, 1972, "Junior|1972", 4],
    ["Karpov, Anatoly", 4100026, 2005, "Rapid|2005", 10],
    ["Karpov, Anatoly", 99999, 2015, "Open|2015", 5],
    ["Karpov, Anatoly", undefined, 2015, "Open|2015", 5],
    // Capablanca by family name alone, in an era with no other Capablanca.
    ["Capablanca, Jose Raul", undefined, 1925, "Moscow|1925", 30],
    ["Capablanca", undefined, 1927, "New York|1927", 5],
    ["Capablanca", undefined, 1960, undefined, 2],
    // No one, and a thin name.
    ["NN", undefined, 1900, undefined, 4],
    ["Kumar, A", undefined, 2005, undefined, 4],
  ];
  const ids = new LumbraIdentity(people.map(knownOf) as Known[]);
  for (const [name, fide, year, event, times = 1, elo = 0] of seats)
    for (let i = 0; i < times; i++) ids.see(name, fide, year, event, elo);
  ids.close();
  const pid = (name: string, fide: number | undefined, year: number, event?: string, elo = 0) =>
    ids.resolve(name, fide, year, event, elo);

  test("an id Wikidata does not know, taken by the person whose name its games give", () => {
    expect(ids.adoptions()).toContainEqual({ fide: 2000016, id: "wd-Q41314" });
    expect(pid("Fischer, Robert J", 2000016, 1972, "World Championship|1972")).toEqual({
      pid: "wd-Q41314",
      how: "adopted",
    });
    // Far from his firm years, the id is its own player's.
    expect(pid("Fischer, Robert J", 2000016, 1986, "Club|1986").pid).toBe("fide-2000016");
    // A firm year alone (the 1992 match) stands for itself, not the years around it.
    expect(pid("Robert James Fischer", undefined, 1992, "Sveti Stefan|1992").pid).toBe("wd-Q41314");
    expect(pid("Fischer, Robert J", 2000016, 1995, "New York Open|1995").pid).toBe("fide-2000016");
  });

  test("a whole name, in the person's life and near their firm games", () => {
    expect(pid("Fischer, Robert James", undefined, 1962, "Stockholm Interzonal|1962").pid).toBe(
      "wd-Q41314",
    );
    expect(pid("Fischer, Robert", undefined, 1959, "Zurich|1959")).toEqual({
      pid: "wd-Q41314",
      how: "full",
    });
    expect(pid("Fischer, Robert", undefined, 1985, "Club|1985")).toEqual({
      pid: "name-fischer-robert",
      how: "name",
    });
    // Near his firm years, but at a club player's rating.
    expect(pid("Fischer, Robert", undefined, 1973, "Open|1973", 1850).pid).toBe(
      "name-fischer-robert",
    );
    expect(pid("Fischer, Robert", undefined, 1973, "Open|1973", 2700).pid).toBe("wd-Q41314");
    expect(pid("Tal, Mikhail N", undefined, 1960, "World Championship|1960").pid).toBe(
      "wd-Q102664",
    );
    expect(pid("Karpov, Anatoly", undefined, 1974, "Candidates|1974").pid).toBe("fide-4100026");
    // Before ratings, near the rated games: his too.
    expect(pid("Karpov, Anatoly", undefined, 1972, "Junior|1972").pid).toBe("fide-4100026");
  });

  test("namesakes stay apart: another Tigran Petrosian, another Anatoly Karpov", () => {
    expect(pid("Petrosian, Tigran", undefined, 1966, "World Championship|1966").pid).toBe(
      "wd-Q180636",
    );
    expect(pid("Petrosian, Tigran", undefined, 2010, "Open|2010").pid).not.toBe("wd-Q180636");
    expect(pid("Petrosian, Tigran L", 13301616, 2010, "Open|2010").pid).toBe("fide-13301616");
    expect(pid("Karpov, Anatoly", 99999, 2015, "Open|2015").pid).toBe("fide-99999");
    // The namesake with an id plays in 2015: a game without one is no one's to guess.
    expect(pid("Karpov, Anatoly", undefined, 2015, "Open|2015").pid).not.toBe("fide-4100026");
  });

  test("an initial, by the event they were firmly at; never elsewhere", () => {
    expect(pid("Fischer, R.", undefined, 1970, "Palma de Mallorca Interzonal|1970")).toEqual({
      pid: "wd-Q41314",
      how: "event",
    });
    expect(pid("Fischer, R.", undefined, 1988, "Bundesliga|1988").pid).toBeNull();
    expect(pid("Tal, M", undefined, 1960, "World Championship|1960").pid).toBe("wd-Q102664");
  });

  test("a family name alone, where everyone of that name then was the person", () => {
    expect(pid("Capablanca", undefined, 1927, "New York|1927")).toEqual({
      pid: "wd-Q4",
      how: "context",
    });
    expect(pid("Capablanca", undefined, 1960).pid).toBeNull();
  });

  test("no one, and thin names, have no page", () => {
    expect(pid("NN", undefined, 1900).pid).toBeNull();
    expect(pid("Kumar, A", undefined, 2005).pid).toBeNull();
  });
});
