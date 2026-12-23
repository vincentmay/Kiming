/// <reference types="vite/client" />
import type { PerfLine, PerfMap } from "@bearing/domain/performance";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { DAY } from "@bearing/domain/days";

/**
 * "How they played" (`performance.ts`, `performanceNode.ts`): maps kept once, each player's row
 * worked out once a day, written only when it changed, and read by the player's page.
 */

const modules = import.meta.glob("./**/*.ts");
const NOW = Date.UTC(2026, 11, 1, 6);

afterEach(() => {
  vi.useRealTimers();
});

/** A dozen League teams playing each other, a map a day back from `NOW`. */
function season(maps: number, first = 0): PerfMap[] {
  const out: PerfMap[] = [];
  for (let i = first; i < first + maps; i++) {
    const a = i % 12;
    const b = (a + 1 + (Math.floor(i / 12) % 11)) % 12;
    const lines: PerfLine[] = [a, b].flatMap((team, side) =>
      [0, 1, 2, 3, 4].map((role) => ({
        who: `lol-t${team}r${role}`,
        handle: `T${team}R${role}`,
        side: side as 0 | 1,
        role,
        k: 3 + (i % 3),
        d: 3,
        a: 5,
        gold: 10_000 + team * 200 + role,
        cs: 250 + team,
        dmg: 15_000 + team * 300,
      })),
    );
    out.push({
      key: `m${i}`,
      game: "lol",
      at: NOW - (i % 300) * DAY - DAY,
      level: 1,
      minutes: 30,
      lines,
    });
  }
  return out;
}

async function live() {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: NOW, generation: 1, loading: false });
  });
  return t;
}

/** Maps written three hours before `dawn` (all, or the one keyed `only`). */
const night = (t: Awaited<ReturnType<typeof live>>, dawn: number, only?: string) =>
  t.run(async (ctx) => {
    for (const row of await ctx.db.query("perfMaps").collect())
      if (!only || row.key === only)
        await ctx.db.patch("perfMaps", row._id, { seen: dawn - 3 * 60 * 60 * 1000 });
  });

const rows = (t: Awaited<ReturnType<typeof live>>) =>
  t.run((ctx) => ctx.db.query("performance").collect());

describe("maps", () => {
  test("a map is kept once, whoever brings it", async () => {
    const t = await live();
    const maps = season(3);
    expect(await t.mutation(internal.performance.addMaps, { maps })).toEqual({ added: 3, kept: 0 });
    expect(await t.mutation(internal.performance.addMaps, { maps })).toEqual({ added: 0, kept: 3 });
  });

  test("a League game's lines from the wiki become a map at its event's level", async () => {
    const t = await live();
    const ROLES = ["Top", "Jungle", "Mid", "Bot", "Support"];
    const lines = [0, 1].flatMap((side) =>
      ROLES.map((role, r) => ({
        playerId: side ? "" : `lol-p${r}`,
        handle: `P${side}${r}`,
        side,
        kills: r,
        deaths: 2,
        assists: 3,
        role,
        gold: 9000 + r,
        cs: 200,
        damage: 12_000,
      })),
    );
    await t.run(async (ctx) => {
      await ctx.db.insert("tournaments", {
        key: "ps-serie-9",
        doc: {
          id: "ps-serie-9",
          discipline: "lol",
          name: "LCK Cup",
          short: "LCK",
          tier: "A",
          organizer: "",
          location: null,
          start: "2026-11-01",
          end: "2026-11-30",
          participantIds: [],
          stages: [],
          provenance: { source: "test", checkedAt: "2026-11-30T00:00:00Z" },
        },
      });
      await ctx.db.insert("matches", {
        key: "ps-match-9",
        live: false,
        at: NOW - DAY,
        doc: {
          id: "ps-match-9",
          tournamentId: "ps-serie-9",
          stageId: "",
          roundId: "",
          scheduledAt: new Date(NOW - DAY).toISOString(),
          bestOf: 1,
          status: "finished",
          sides: [{ competitorId: "a" }, { competitorId: "b" }],
          games: [{ label: "Game 1", status: "finished", winner: 0 }],
        },
      });
    });
    await t.mutation(internal.leaguepedia.apply, {
      key: "ps-match-9",
      games: [{ index: 0, firstSide: 0, lines, clock: 1800 }],
    });
    const kept = await t.run((ctx) => ctx.db.query("perfMaps").collect());
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ game: "lol", level: 1, minutes: 30, at: NOW - DAY });
    expect(kept[0]!.lines.map((l) => l.who).slice(0, 6)).toEqual([
      "lol-p0",
      "lol-p1",
      "lol-p2",
      "lol-p3",
      "lol-p4",
      "h:p10",
    ]);
  });
});

describe("the daily recompute", () => {
  test("writes every player once, then only what changed", async () => {
    const t = await live();
    // The maps came in during the night, the run is at dawn.
    await t.mutation(internal.performance.addMaps, { maps: season(12 * 40) });
    await night(t, NOW);
    const first = await t.action(internal.performanceNode.recompute, {});
    expect(first).toMatchObject({ rebuilt: true, players: 60, written: 60, gone: 0 });
    expect(first.read).toBe(12 * 40);
    const mid = (await rows(t)).find((r) => r.who === "lol-t11r2")!;
    expect(mid).toMatchObject({ game: "lol", role: 2, level: 1, pool: 12 });
    expect(mid.maps).toBeGreaterThanOrEqual(30);
    expect(mid.measures.map((m) => m.key)).toEqual([
      "kp",
      "goldShare",
      "dmgShare",
      "deaths10",
      "goldDiff",
      "csDiff",
    ]);

    // A day on with nothing new: nothing read from the table, nothing written.
    vi.setSystemTime(NOW + DAY);
    const quiet = await t.action(internal.performanceNode.recompute, {});
    expect(quiet).toMatchObject({ rebuilt: false, read: 0, written: 0 });

    // One new map: only it is read, and only the rows it moved are written.
    vi.setSystemTime(NOW + 2 * DAY);
    await t.mutation(internal.performance.addMaps, { maps: season(1, 5000) });
    await night(t, NOW + 2 * DAY, "m5000");
    const next = await t.action(internal.performanceNode.recompute, {});
    expect(next.read).toBe(1);
    expect(next.written).toBeGreaterThan(0);
    expect(next.written).toBeLessThan(60);
  });

  test("players with no map left in the window lose their row", async () => {
    const t = await live();
    await t.mutation(internal.performance.addMaps, { maps: season(24) });
    await t.action(internal.performanceNode.recompute, {});
    expect((await rows(t)).length).toBe(60);
    vi.setSystemTime(NOW + 400 * DAY);
    const later = await t.action(internal.performanceNode.recompute, {});
    expect(later.gone).toBe(60);
    expect(await rows(t)).toEqual([]);
  });

  test("does nothing on the sample", async () => {
    const t = convexTest(schema, modules);
    expect(await t.action(internal.performanceNode.recompute, {})).toMatchObject({ players: 0 });
  });
});

describe("the player's page", () => {
  test("by the player's id, or by their name within the game", async () => {
    const t = await live();
    await t.mutation(internal.performance.addMaps, { maps: season(12 * 40) });
    await t.action(internal.performanceNode.recompute, {});
    const mine = await t.query(api.performance.of, { player: "lol-t3r1", game: "lol" });
    expect(mine?.who).toBe("lol-t3r1");
    expect(await t.query(api.performance.of, { player: "lol-t3r1", game: "dota2" })).toBeNull();
    await t.run(async (ctx) => {
      await ctx.db.insert("performance", {
        who: "h:ame",
        game: "dota2",
        role: 0,
        level: 1,
        maps: 12,
        total: 12,
        pool: 40,
        measures: [],
      });
    });
    const named = await t.query(api.performance.of, {
      player: "ps-player-ame",
      game: "dota2",
      handle: "Ame",
    });
    expect(named).toMatchObject({ who: "h:ame", maps: 12 });
    expect(
      await t.query(api.performance.of, { player: "ps-player-ame", game: "lol", handle: "Ame" }),
    ).toBeNull();
  });
});
