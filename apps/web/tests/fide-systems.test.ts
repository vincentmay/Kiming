import { describe, expect, test } from "vite-plus/test";
import { fideSystems } from "../src/view/ranking/fide.js";
import { isSystemId } from "../src/view/ranking/system.js";

describe("FIDE's top lists on the Rankings", () => {
  test("a tab each, standard first and as the one somebody else keeps, honestly named", () => {
    const systems = fideSystems({
      day: "2026-12-03",
      players: [
        { id: "fide-1503014", name: "Magnus Carlsen", title: "GM", country: "NO" },
        { id: "fide-2016192", name: "Hikaru Nakamura", title: "GM", image: "https://p/n" },
      ],
      standard: [
        { id: "fide-1503014", rank: 1, rating: 2823 },
        { id: "fide-2016192", rank: 2, rating: 2792 },
      ],
      rapid: [],
      blitz: [
        { id: "fide-2016192", rank: 1, rating: 2880 },
        { id: "fide-1503014", rank: 2, rating: 2860 },
      ],
    });
    // A list with nobody on it is no tab.
    expect(systems.map((s) => [s.id, s.tab, s.title, s.keeper, s.day])).toEqual([
      ["official", "Classical", "FIDE classical rating", "FIDE", "2026-12-03"],
      ["blitz", "Blitz", "FIDE blitz rating", "FIDE", "2026-12-03"],
    ]);
    // Every player opens their page, whether or not Kiming has them in an event.
    expect(systems[1]!.places[0]).toEqual({
      id: "fide-2016192",
      name: "Hikaru Nakamura",
      rank: 1,
      value: 2880,
      note: "GM",
      kind: "player",
      image: "https://p/n",
      country: undefined,
    });
  });

  test("an address names a system or none", () => {
    expect(["kiming", "official", "rapid", "blitz"].every(isSystemId)).toBe(true);
    expect(isSystemId("classical")).toBe(false);
    expect(isSystemId(undefined)).toBe(false);
  });
});
