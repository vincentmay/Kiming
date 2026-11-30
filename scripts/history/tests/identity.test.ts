import { describe, expect, test } from "vite-plus/test";
import { Identities, asciiSlug, nameSlug, nameWords, nobody, thinName } from "../src/identity.ts";

describe("names", () => {
  test("folded, family first, titles in front dropped", () => {
    expect(nameSlug("Carlsen, Magnus")).toBe("carlsen-magnus");
    expect(nameSlug("Carlsen,Magnus")).toBe("carlsen-magnus");
    expect(nameSlug("Lê, Quang Liêm")).toBe("le-quang-liem");
    expect(nameSlug("GM Carlsen, Magnus")).toBe("carlsen-magnus");
    expect(nameSlug("Øygarden, Ståle")).toBe("oygarden-stale");
    expect(nameWords("Adiba Ullah")).toEqual({ family: ["adiba", "ullah"], given: [] });
  });

  test("a thin name cannot tell people apart", () => {
    expect(thinName("Kumar, A")).toBe(true);
    expect(thinName("Li, J. H.")).toBe(true);
    expect(thinName("Wang")).toBe(true);
    expect(thinName("Li, Bo")).toBe(true);
    expect(thinName("Carlsen, Magnus")).toBe(false);
    expect(thinName("Adiba Ullah")).toBe(false);
  });

  test("placeholders are nobody", () => {
    for (const n of ["", "?", "NN", "N.N.", "Bye", "White 3", "Player"])
      expect(nobody(n)).toBe(true);
    expect(nobody("Carlsen, Magnus")).toBe(false);
  });
});

describe("Identities", () => {
  const ids = new Identities();
  ids.see({ name: "Carlsen, Magnus", fide: 1503014 });
  ids.see({ name: "Kumar, Rahul", fide: 111 });
  ids.see({ name: "Kumar, Rahul", fide: 222 });
  ids.close();

  test("a FIDE id is the player, whatever the name", () => {
    expect(ids.key({ name: "Carlsen, Magnus", fide: 1503014 }, "t1")).toBe("fide-1503014");
    expect(ids.key({ name: "Carlsen, M.", fide: 1503014 }, "t2")).toBe("fide-1503014");
  });

  test("a rare name without one is one unresolved player across events, never the FIDE player", () => {
    const a = ids.key({ name: "Carlsen, Magnus" }, "t1");
    expect(a).toBe("name-carlsen-magnus");
    expect(ids.key({ name: "CARLSEN, Magnus" }, "t2")).toBe(a);
    expect(ids.maybe("Carlsen, Magnus")).toBe("fide-1503014");
  });

  test("a name two FIDE players carry stays apart event by event", () => {
    const a = ids.key({ name: "Kumar, Rahul" }, "tata-steel-2026");
    const b = ids.key({ name: "Kumar, Rahul" }, "delhi-open-2026");
    expect(a).toMatch(/^name-kumar-rahul~[0-9a-z]+$/);
    expect(a).not.toBe(b);
    expect(ids.key({ name: "Kumar, Rahul" }, "tata-steel-2026")).toBe(a);
    expect(ids.maybe("Kumar, Rahul")).toBeUndefined();
  });

  test("a thin name stays apart event by event", () => {
    expect(ids.key({ name: "Kumar, A" }, "x")).not.toBe(ids.key({ name: "Kumar, A" }, "y"));
  });

  test("the federation, where known, keeps namesakes apart", () => {
    expect(ids.key({ name: "Doe, Johnathan", fed: "NZL" }, "x")).toBe("name-doe-johnathan.nzl");
    expect(ids.key({ name: "Doe, Johnathan" }, "x")).toBe("name-doe-johnathan");
  });

  test("a name in another script makes an address of Latin letters", () => {
    expect(ids.key({ name: "刘政楠" }, "x")).toMatch(/^name-x[0-9a-z]+~[0-9a-z]+$/);
    expect(ids.key({ name: "Иванов, Пётр" }, "x")).toMatch(/^name-x[0-9a-z]+$/);
    expect(ids.key({ name: "Иванов, Пётр" }, "x")).not.toBe(ids.key({ name: "Петров, Иван" }, "x"));
    expect(asciiSlug("li-刘")).toMatch(/^li-x[0-9a-z]+$/);
  });

  test("nobody is no player", () => {
    expect(ids.key({ name: "?" }, "x")).toBeNull();
  });

  test("keys are asked for only once every name is seen", () => {
    expect(() => new Identities().key({ name: "A, B" }, null)).toThrow();
  });
});
