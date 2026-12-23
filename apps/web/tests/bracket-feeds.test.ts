import type { Match, TreeRead } from "@bearing/domain";
import { describe, expect, test } from "vite-plus/test";
import { type Placed, feedsOf } from "../src/parts/stages/bracket-feeds.js";

const match = (id: string, teams: (string | null)[], finished = false) =>
  ({
    id,
    status: finished ? "finished" : "scheduled",
    sides: teams.map((competitorId) => ({ competitorId })),
    games: [],
  }) as unknown as Match;

const at = (m: Match, column: number, y: number): Placed => ({
  match: m,
  part: 0,
  column,
  x: 0,
  y,
  code: m.id,
  title: m.id,
});

const tree = (links: TreeRead["links"], winners: TreeRead["winners"] = {}): TreeRead => ({
  upper: [],
  lower: [],
  links,
  winners,
});

describe("which row of a plate a way in fills", () => {
  test("a line goes to the open side, not to a team seeded past the round", () => {
    const r1 = at(match("r1", ["faze", "not"]), 0, 30);
    const r2 = at(match("r2", ["geng", null]), 1, 30);
    const { into, flipped } = feedsOf([r1, r2], tree({ r1: { winner: "r2" } }), undefined);
    expect(into.get("r2")?.[0]?.row).toBe(1);
    expect(flipped.has("r2")).toBe(false);
  });

  test("with no open side left, a line is not drawn into a seeded team", () => {
    const ub = at(match("ub", ["x", "l"], true), 0, 0);
    const lb = at(match("lb", ["a", "b"]), 0, 100);
    const to = at(match("to", ["seeded", "l"]), 1, 100);
    const { into } = feedsOf(
      [ub, lb, to],
      tree({ ub: { loser: "to" }, lb: { winner: "to" } }, { ub: 0 }),
      undefined,
    );
    const feeds = into.get("to") ?? [];
    expect(feeds.find((f) => f.kind === "lost")?.row).toBe(1);
    expect(feeds.find((f) => f.drawn)?.row).toBe(-1);
  });

  test("two lines listed the other way round turn the plate over, so they do not cross", () => {
    const a = at(match("a", ["p", "q"]), 0, 0);
    const b = at(match("b", ["r", "s"]), 0, 100);
    const to = at(match("to", ["r", "p"]), 1, 50);
    const { into, flipped } = feedsOf(
      [a, b, to],
      tree({ a: { winner: "to" }, b: { winner: "to" } }),
      undefined,
    );
    expect(into.get("to")?.map((f) => [f.from.match.id, f.row])).toEqual([
      ["a", 1],
      ["b", 0],
    ]);
    expect(flipped.has("to")).toBe(true);
  });

  test("a single line from below meets the lower row", () => {
    const from = at(match("from", ["c", "d"]), 0, 100);
    const to = at(match("to", ["c", null]), 1, 0);
    const { into, flipped } = feedsOf([from, to], tree({ from: { winner: "to" } }), undefined);
    expect(into.get("to")?.[0]?.row).toBe(0);
    expect(flipped.has("to")).toBe(true);
  });
});
