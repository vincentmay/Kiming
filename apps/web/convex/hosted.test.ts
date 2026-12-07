/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

function event(id: string, name: string, series: string, start: string, end: string) {
  return {
    id,
    discipline: "cs2" as const,
    name,
    short: name,
    series,
    tier: "S" as const,
    organizer: "",
    location: null,
    start,
    end,
    participantIds: ["t1", "t2"],
    stages: [],
    provenance: { source: "PandaScore", checkedAt: "2026-11-28T00:00:00Z" },
  };
}

describe("organisers' pages", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  test("the backfill works a hundred events a run and goes on by itself to the last", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      for (let i = 0; i < 250; i++) {
        const day = `2025-01-${String((i % 28) + 1).padStart(2, "0")}`;
        const e = event(`e${i}`, `PGL Event ${i}`, "PGL", day, day);
        await ctx.db.insert("tournaments", { key: e.id, end: e.end, doc: e });
      }
    });
    await t.mutation(internal.hosted.backfill, {});
    const rows = () => t.run((ctx) => ctx.db.query("hosted").collect());
    expect(await rows()).toHaveLength(100);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await rows()).toHaveLength(250);
  });

  test("the backfill finds each event's organisers and a page lists them, latest first", async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      for (const e of [
        event("e1", "PGL Major Copenhagen 2024", "PGL", "2024-03-21", "2024-03-31"),
        event("e2", "PGL Bucharest 2025", "PGL", "2025-04-06", "2025-04-13"),
        event("e3", "BLAST Premier Spring Final 2025", "BLAST", "2025-06-11", "2025-06-15"),
      ])
        await ctx.db.insert("tournaments", { key: e.id, end: e.end, doc: e });
    });
    await t.mutation(internal.hosted.backfill, {});
    const pgl = await t.query(api.hosted.get, { id: "pgl" });
    expect(pgl.events.map((e) => e.id)).toEqual(["e2", "e1"]);
    const blast = await t.query(api.hosted.get, { id: "blast" });
    expect(blast.events.map((e) => e.id)).toEqual(["e3"]);
    // The event itself carries its organisers now.
    const doc = await t.run((ctx) =>
      ctx.db
        .query("tournaments")
        .withIndex("by_key", (q) => q.eq("key", "e1"))
        .first(),
    );
    expect(doc?.doc.hosts).toEqual(["pgl"]);
  });

  test("a winner from Leaguepedia reaches the organiser's page", async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      const e = {
        ...event("e1", "PGL Bucharest 2025", "PGL", "2025-04-06", "2025-04-13"),
        hosts: ["pgl"],
      };
      await ctx.db.insert("tournaments", { key: e.id, end: e.end, doc: e });
      await ctx.db.insert("competitors", {
        key: "t1",
        doc: {
          kind: "team",
          id: "t1",
          name: "Team One",
          short: "ONE",
          discipline: "cs2",
          region: "",
        },
      });
    });
    await t.mutation(internal.hosted.backfill, {});
    expect((await t.query(api.hosted.get, { id: "pgl" })).events[0]?.winners).toBeUndefined();
    await t.mutation(internal.leaguepedia.setPlaces, {
      key: "e1",
      placements: [{ place: "1st", rank: 1, competitorIds: ["t1"] }],
    });
    const page = await t.query(api.hosted.get, { id: "pgl" });
    expect(page.events[0]?.winners).toEqual(["t1"]);
    expect(page.competitors.map((c) => c.id)).toEqual(["t1"]);
  });
});
