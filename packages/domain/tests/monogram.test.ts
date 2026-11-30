import { describe, expect, test } from "vite-plus/test";
import { initialsOf, monogramContrast, monogramOf } from "../src/monogram.ts";
import { signatureOf } from "../src/signature.ts";

describe("monograms", () => {
  test("initials: first and last word, family-first names turned round", () => {
    expect(initialsOf("Garry Kasparov")).toBe("GK");
    expect(initialsOf("Carlsen, Magnus")).toBe("MC");
    expect(initialsOf("Jan-Krzysztof Duda")).toBe("JD");
    expect(initialsOf("Lê Quang Liêm")).toBe("LL");
    expect(initialsOf("GM Hikaru Nakamura")).toBe("HN");
    expect(initialsOf("s1mple")).toBe("S");
    expect(initialsOf("ZywOo")).toBe("Z");
    expect(initialsOf("Wei Yi")).toBe("WY");
    expect(initialsOf("Михаил Таль")).toBe("МТ");
    expect(initialsOf("刘政楠")).toBe("刘");
    expect(initialsOf("")).toBe("");
  });

  test("white letters read on every player's monogram, at 4.5 to 1 or better", () => {
    for (let i = 0; i < 400; i++) {
      for (const country of ["SE", "BR", "IN", "US", "CN"]) {
        const pair = signatureOf({ id: `p${i}`, country });
        for (const colour of [pair.primary, pair.secondary]) {
          const m = monogramOf(colour);
          expect(monogramContrast(m)).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
    for (const colour of ["#ffff00", "#ffffff", "#000000", "#3ea6ff", "#ff2d55"])
      expect(monogramContrast(monogramOf(colour))).toBeGreaterThanOrEqual(4.5);
  });

  test("the colour stays the player's: two hues give two monograms, one gives the same", () => {
    expect(monogramOf("#3ea6ff")).toEqual(monogramOf("#3ea6ff"));
    expect(monogramOf("#3ea6ff").bottom).not.toBe(monogramOf("#ff2d55").bottom);
    expect(monogramOf("not a colour").top).toMatch(/^#[0-9a-f]{6}$/);
  });
});
