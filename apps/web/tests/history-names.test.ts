import { describe, expect, test as it } from "vite-plus/test";
import { shownName } from "../src/data/history.js";

describe("shownName", () => {
  it("puts the given name first and keeps the family name short", () => {
    expect(shownName("Carlsen, Magnus")).toEqual({ name: "Magnus Carlsen", family: "Carlsen" });
  });

  it("calls a player filed under an initial by the given name", () => {
    expect(shownName("D, Gukesh")).toEqual({ name: "Gukesh D", family: "Gukesh" });
    expect(shownName("R., Praggnanandhaa")).toEqual({
      name: "Praggnanandhaa R.",
      family: "Praggnanandhaa",
    });
  });

  it("leaves a name without a comma as it is", () => {
    expect(shownName("Gukesh D")).toEqual({ name: "Gukesh D", family: "Gukesh D" });
  });
});
