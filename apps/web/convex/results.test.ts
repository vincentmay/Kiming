/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import { mergeHistory } from "./lib/store/meetings";
import {
  type Fresh,
  dropResult,
  patchResult,
  reachOf,
  sidesOf,
  writeResult,
} from "./lib/store/results";
import schema from "./schema";

/**
 * Every series of a team game is kept once in `results` and once per side in `teamResults`,
 * with a count per team and year in `teamYears`, all three in step (HISTORY-PLAN.md phase 1).
 */

const modules = import.meta.glob("./**/*.ts");
const AT = Date.UTC(2019, 5, 1);

const series = (key: string, winner: 0 | 1 | undefined, extra: Partial<Fresh> = {}): Fresh => ({
  key,
  game: "cs2",
  at: AT,
  teams: ["ps-team-1", "ps-team-2"],
  names: ["One", "Two"],
  ...(winner !== undefined && { winner }),
  score: winner === undefined ? [1, 1] : winner === 0 ? [2, 1] : [0, 2],
  tier: "a",
  label: "ESL Pro League Season 9 2019",
  ...extra,
});

describe("a series as each team's page lists it", () => {
  test("from each side, its score turned round for the second", () => {
    const [a, b] = sidesOf(series("ps-match-1", 0));
    expect(a).toMatchObject({ team: "ps-team-1", opponent: "ps-team-2", score: [2, 1], won: true });
    expect(b).toMatchObject({ team: "ps-team-2", opponentName: "One", score: [1, 2], won: false });
    expect(sidesOf(series("ps-match-2", undefined))[0]!.won).toBeUndefined();
    // start.gg's sets have no team pages behind them.
    expect(sidesOf(series("sgg-set-1", 0, { source: "start.gg" }))).toEqual([]);
  });
});

describe("writing results", () => {
  test("a new series gives two team rows and counts in both teams' years; again, nothing", async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      expect(await writeResult(ctx, series("ps-match-1", 0), 1)).toBe("new");
      expect(await writeResult(ctx, series("ps-match-1", 0), 2)).toBe("same");
      expect(await writeResult(ctx, series("ps-match-2", 1), 3)).toBe("new");
    });
    const one = await t.query(api.results.record, { team: "ps-team-1" });
    expect(one.years).toEqual([{ year: 2019, played: 2, won: 1, lost: 1, drawn: 0 }]);
    expect(one.first).toBe(new Date(AT).toISOString());
    const rows = await t.run((ctx) => ctx.db.query("teamResults").take(10));
    expect(rows).toHaveLength(4);
    const list = await t.query(api.results.year, { team: "ps-team-2", year: 2019 });
    expect(list.map((s) => [s.id, s.won, s.event])).toEqual([
      // The latest first: at the same moment, the one written last.
      ["ps-match-2", true, "ESL Pro League Season 9 2019"],
      ["ps-match-1", false, "ESL Pro League Season 9 2019"],
    ]);
    expect(await t.query(api.results.year, { team: "ps-team-2", year: 2018 })).toEqual([]);
  });

  test("a corrected winner moves the counts; a new year moves the row", async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      await writeResult(ctx, series("ps-match-1", 0), 1);
      expect(await writeResult(ctx, series("ps-match-1", 1), 2)).toBe("changed");
      await writeResult(ctx, series("ps-match-1", 1, { at: Date.UTC(2020, 0, 2) }), 3);
    });
    const one = await t.query(api.results.record, { team: "ps-team-1" });
    expect(one.years).toEqual([{ year: 2020, played: 1, won: 0, lost: 1, drawn: 0 }]);
    const rows = await t.run((ctx) => ctx.db.query("teamResults").take(10));
    expect(rows).toHaveLength(2);
    const [row] = await t.run((ctx) => ctx.db.query("results").take(1));
    expect(row!.seen).toBe(3);
  });

  test("what the events fill in stays where a page says nothing of it", async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      await writeResult(ctx, series("ps-match-1", 0, { event: "ps-serie-9" }), 1);
      const { event: _e, label: _l, ...bare } = series("ps-match-1", 0);
      expect(await writeResult(ctx, bare, 2)).toBe("same");
    });
    const [row] = await t.run((ctx) => ctx.db.query("results").take(1));
    expect(row).toMatchObject({ event: "ps-serie-9", label: "ESL Pro League Season 9 2019" });
  });

  test("a row kept before the team rows gets them when it is next written or patched", async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      const { label: _l, ...old } = series("ps-match-1", 0);
      await ctx.db.insert("results", old);
      await ctx.db.insert("results", { ...series("ps-match-2", 1), key: "ps-match-2" });
      expect(await writeResult(ctx, series("ps-match-1", 0), 5)).toBe("changed");
      const two = await ctx.db
        .query("results")
        .withIndex("by_key", (q) => q.eq("key", "ps-match-2"))
        .first();
      await patchResult(ctx, two!, { stage: "ps-stage-3" }, 6);
    });
    const one = await t.query(api.results.record, { team: "ps-team-1" });
    expect(one.years[0]).toMatchObject({ played: 2, won: 1, lost: 1 });
  });

  test("the one-off pass gives every older row its team rows, and only once", async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      await ctx.db.insert("results", series("ps-match-1", 0));
      await ctx.db.insert("results", series("ps-match-2", 0));
      await writeResult(ctx, series("ps-match-3", 0), 1);
    });
    await t.mutation(internal.results.sideAll, {});
    await t.mutation(internal.results.sideAll, {});
    const one = await t.query(api.results.record, { team: "ps-team-1" });
    expect(one.years[0]!.played).toBe(3);
  });

  test("a result removed takes its team rows and counts with it, and marks the copy stale", async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      await writeResult(ctx, series("ps-match-1", 0), 1);
      await ctx.db.insert("ratingMeta", { key: "history:cs2", at: 500 });
      const row = await ctx.db.query("results").first();
      await dropResult(ctx, row!);
    });
    expect((await t.query(api.results.record, { team: "ps-team-1" })).years).toEqual([]);
    const meta = await t.run((ctx) => ctx.db.query("ratingMeta").first());
    expect(meta!.at).toBe(0);
  });
});

describe("what a page says of how far back the series reach", () => {
  test("every year after the one being read, or all once it is done", () => {
    expect(reachOf(JSON.stringify({ year: 2019, page: 3 }))).toEqual({ from: 2020, done: false });
    expect(reachOf(JSON.stringify({ year: 2015, page: 1, done: true, first: 2016 }))).toEqual({
      from: 2016,
      done: true,
    });
    expect(reachOf(undefined)).toBeUndefined();
  });

  test("a team's latest history is its looked-up series and its kept ones, once each", () => {
    const looked = {
      id: "ps-match-1",
      at: "2026-11-02T10:00:00Z",
      event: "Looked",
      opponentId: "ps-team-2",
      opponent: "Two",
      image: "x.png",
      score: [2, 0],
      won: true,
    };
    const merged = mergeHistory(
      [looked],
      [
        { ...looked, event: "Kept" },
        { ...looked, id: "ps-match-2", at: "2026-11-05T10:00:00Z", event: "Kept" },
      ],
    );
    expect(merged.map((m) => [m.id, m.event])).toEqual([
      ["ps-match-2", "Kept"],
      ["ps-match-1", "Looked"],
    ]);
  });
});
