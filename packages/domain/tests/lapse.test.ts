import { describe, expect, test } from "vite-plus/test";
import { Atlas } from "../src/derive.ts";
import { lapse, lapsed } from "../src/freshness.ts";
import type { Match, World } from "../src/model.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const NOW = Date.parse("2026-11-29T22:35:00Z");
const ago = (hours: number) => new Date(NOW - hours * HOUR).toISOString();

const live = (over: Partial<Match> = {}): Match => ({
  id: "x",
  tournamentId: "t",
  stageId: "s",
  roundId: "r",
  scheduledAt: ago(2),
  bestOf: 1,
  status: "live",
  sides: [{ competitorId: "a" }, { competitorId: "b" }],
  games: [{ label: "Game 1", status: "live" }],
  ...over,
});

describe("lapsed", () => {
  test("a game of chess said to be live a day and a half after it began is not", () => {
    // The Austrian Bundesliga's boards: live since 13:00 the day before, their game never begun.
    const stuck = live({
      scheduledAt: ago(33.6),
      games: [{ label: "Round 1", status: "scheduled" }],
    });
    expect(lapsed(stuck, "chess", NOW)).toBe(true);
    expect(lapsed(live(), "chess", NOW)).toBe(false);
  });

  test("a long classical game is still live after six hours", () => {
    expect(lapsed(live({ scheduledAt: ago(6) }), "chess", NOW)).toBe(false);
  });

  test("a match of many games is given time for each", () => {
    expect(lapsed(live({ scheduledAt: ago(8), bestOf: 3 }), "cs2", NOW)).toBe(false);
    expect(lapsed(live({ scheduledAt: ago(8), bestOf: 1 }), "cs2", NOW)).toBe(true);
    expect(lapsed(live({ scheduledAt: ago(8), bestOf: 7 }), "rocket-league", NOW)).toBe(true);
  });

  test("a chess match of several days counts from its latest game", () => {
    const match = live({
      scheduledAt: ago(50),
      bestOf: 14,
      games: [
        { label: "Game 1", status: "finished", startedAt: ago(50) },
        { label: "Game 2", status: "live", startedAt: ago(2) },
      ],
    });
    expect(lapsed(match, "chess", NOW)).toBe(false);
  });

  test("what is not live never lapses", () => {
    expect(lapsed(live({ status: "scheduled", scheduledAt: ago(99) }), "cs2", NOW)).toBe(false);
    expect(lapsed(live({ status: "finished", scheduledAt: ago(99) }), "cs2", NOW)).toBe(false);
  });
});

describe("lapse", () => {
  test("lapsed matches are neither live nor over, nor are their games", () => {
    const old = live({ id: "old", scheduledAt: ago(30) });
    const fresh = live({ id: "fresh" });
    const out = lapse([fresh, old], () => "cs2", NOW);
    expect(out[0]).toBe(fresh);
    expect(out[1]).toMatchObject({ id: "old", status: "scheduled", lapsed: true });
    expect(out[1]!.games[0]!.status).toBe("scheduled");
  });

  test("nothing lapsed: the same list, so that nothing is drawn again", () => {
    const list = [live()];
    expect(lapse(list, () => "cs2", NOW)).toBe(list);
  });

  test("the atlas counts only what is still under way as live", () => {
    const world = {
      now: new Date(NOW).toISOString(),
      disciplines: [],
      organizations: [],
      competitors: [],
      stints: [],
      tournaments: [{ id: "t", discipline: "chess", stages: [] }],
      matches: [live({ id: "stuck", scheduledAt: ago(33.6) }), live({ id: "on" })],
      follows: [],
    } as unknown as World;
    const atlas = new Atlas(world);
    expect(atlas.live().map((m) => m.id)).toEqual(["on"]);
    expect(atlas.match("stuck")).toMatchObject({ status: "scheduled", lapsed: true });
  });
});
