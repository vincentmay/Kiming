import { describe, expect, test } from "vite-plus/test";
import { countryOfFederation, flagCode } from "../src/sources/lichess.ts";

describe("flags of chess players", () => {
  test("a country's two letters are its flag", () => {
    expect(flagCode("DE")).toBe("de");
    expect(flagCode("xk")).toBe("xk");
  });

  test("a federation's three letters are its country's flag", () => {
    expect(flagCode("GER")).toBe("de");
    expect(flagCode("TPE")).toBe("tw");
    expect(flagCode("KEN")).toBe("ke");
    expect(flagCode("PUR")).toBe("pr");
    expect(countryOfFederation("NCA")).toBe("NI");
  });

  test("the home nations have flags of their own", () => {
    expect(flagCode("ENG")).toBe("gb-eng");
    expect(flagCode("SCO")).toBe("gb-sct");
    expect(flagCode("WLS")).toBe("gb-wls");
  });

  test("FIDE's own flag, or a federation not known, is no flag", () => {
    expect(flagCode("FID")).toBeUndefined();
    expect(flagCode("XYZ")).toBeUndefined();
    expect(flagCode("")).toBeUndefined();
    expect(flagCode(undefined)).toBeUndefined();
  });
});
