import { describe, expect, test } from "vite-plus/test";
import { OPERATOR, isPlaceholder, unfilled } from "../src/screens/legal/operator.js";

describe("the operator named in the imprint and the privacy policy", () => {
  test("a placeholder is told apart from a value", () => {
    expect(isPlaceholder("FILL IN: full name")).toBe(true);
    expect(isPlaceholder("fill in")).toBe(true);
    expect(isPlaceholder("  ")).toBe(true);
    expect(isPlaceholder("Erika Mustermann")).toBe(false);
  });

  test("every value left to fill is named", () => {
    expect(
      unfilled({
        NAME: "Erika Mustermann",
        STREET: "FILL IN: street and number",
        POSTCODE_CITY: "10115 Berlin",
        COUNTRY: "Germany",
        EMAIL: "",
      }),
    ).toEqual(["STREET", "EMAIL"]);
  });

  test("a complete operator has nothing left to fill", () => {
    expect(
      unfilled({
        NAME: "Erika Mustermann",
        STREET: "Musterstraße 1",
        POSTCODE_CITY: "10115 Berlin",
        COUNTRY: "Germany",
        EMAIL: "kiming@example.org",
      }),
    ).toEqual([]);
  });

  test("the country is known; it is not a placeholder", () => {
    expect(isPlaceholder(OPERATOR.COUNTRY)).toBe(false);
  });
});
