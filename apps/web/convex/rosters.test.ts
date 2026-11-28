/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

const lineup = (event: string, team: string, from: string, to: string, who: string[]) => ({
  key: `e|${event}|${team}`,
  team,
  game: "cs2" as const,
  src: "events" as const,
  played: [{ from, to, who, roles: who.map(() => "") }],
});

async function live(t: ReturnType<typeof convexTest>) {
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: 0, generation: 1, loading: false });
    for (const [id, handle] of [
      ["p1", "ropz"],
      ["p2", "ZywOo"],
      ["p3", "apEX"],
    ])
      await ctx.db.insert("competitors", {
        key: id,
        doc: { kind: "player", id, discipline: "cs2", handle, country: "" },
      });
    await ctx.db.insert("competitors", {
      key: "vit",
      doc: {
        kind: "team",
        id: "vit",
        discipline: "cs2",
        name: "Vitality",
        short: "VIT",
        region: "",
      },
    });
  });
}

describe("the roster history job", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-28T04:20:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  test("a line-up handed over again unchanged is not written again", async () => {
    const t = convexTest(schema, modules);
    const row = lineup("ev1", "vit", "2026-01-10", "2026-01-20", ["p1", "p2"]);
    await t.mutation(internal.ingest.put, { lineups: [row] });
    const first = await t.run((ctx) => ctx.db.query("lineups").first());
    vi.setSystemTime(new Date("2026-11-28T05:20:00Z"));
    // The same, its fields in another order.
    await t.mutation(internal.ingest.put, {
      lineups: [{ played: row.played, src: row.src, game: row.game, team: row.team, key: row.key }],
    });
    const second = await t.run((ctx) => ctx.db.query("lineups").first());
    expect(second?.at).toBe(first?.at);
    // A change is written, with the moment it changed.
    await t.mutation(internal.ingest.put, {
      lineups: [lineup("ev1", "vit", "2026-01-10", "2026-01-20", ["p1", "p3"])],
    });
    const third = await t.run((ctx) => ctx.db.query("lineups").first());
    expect(third?.at).toBeGreaterThan(first!.at);
  });

  test("the history is worked out once, and a run with nothing new writes nothing", async () => {
    const t = convexTest(schema, modules);
    await live(t);
    await t.mutation(internal.ingest.put, {
      lineups: [
        lineup("ev1", "vit", "2025-01-10", "2025-01-20", ["p1", "p2"]),
        lineup("ev2", "vit", "2025-06-01", "2025-06-08", ["p1", "p2"]),
        lineup("ev3", "vit", "2026-10-01", "2026-10-08", ["p2", "p3"]),
      ],
    });
    await t.mutation(internal.rosters.derive, {});
    const tenures = await t.run((ctx) => ctx.db.query("tenures").collect());
    expect(
      tenures
        .map((x) => [x.player, x.from, x.to, x.fromBy])
        .sort((a, b) => a[0]!.localeCompare(b[0]!)),
    ).toEqual([
      ["p1", "2025-01-10", "2025-06-08", "events"],
      ["p2", "2025-01-10", "2026-10-08", "events"],
      ["p3", "2026-10-01", "2026-10-08", "events"],
    ]);
    const cursor = await t.run((ctx) =>
      ctx.db
        .query("digests")
        .withIndex("by_key", (q) => q.eq("key", "rosters:at"))
        .first(),
    );
    expect(Number(cursor?.hash)).toBeGreaterThan(0);

    // Nothing changed since: the next run reads one empty range and stops.
    vi.setSystemTime(new Date("2026-11-29T04:20:00Z"));
    await t.mutation(internal.rosters.derive, {});
    const again = await t.run((ctx) => ctx.db.query("tenures").collect());
    expect(again).toEqual(tenures);
    const still = await t.run((ctx) =>
      ctx.db
        .query("digests")
        .withIndex("by_key", (q) => q.eq("key", "rosters:at"))
        .first(),
    );
    expect(still).toEqual(cursor);
  });

  test("a team worked out again keeps the stretches that did not change as they were", async () => {
    const t = convexTest(schema, modules);
    await live(t);
    await t.mutation(internal.ingest.put, {
      lineups: [
        lineup("ev1", "vit", "2025-01-10", "2025-01-20", ["p1", "p2"]),
        lineup("ev2", "vit", "2025-06-01", "2025-06-08", ["p1", "p2"]),
      ],
    });
    await t.mutation(internal.rosters.derive, {});
    const before = await t.run((ctx) => ctx.db.query("tenures").collect());
    // Another event without p1: p2's stretch grows, p1's stays as it was.
    await t.mutation(internal.ingest.put, {
      lineups: [lineup("ev3", "vit", "2025-09-01", "2025-09-08", ["p2", "p3"])],
    });
    await t.mutation(internal.rosters.derive, {});
    const after = await t.run((ctx) => ctx.db.query("tenures").collect());
    const p1 = (list: typeof before) => list.find((x) => x.player === "p1");
    expect(p1(after)).toEqual(p1(before));
    expect(after.find((x) => x.player === "p2")?.to).toBe("2025-09-08");
  });

  test("Valve's match days and the wiki's names are matched to the team's players", async () => {
    const t = convexTest(schema, modules);
    await live(t);
    await t.mutation(internal.ingest.put, {
      lineups: [lineup("ev1", "vit", "2024-01-10", "2024-01-20", ["p1", "p2"])],
    });
    await t.mutation(internal.rosters.putValve, {
      teams: [
        {
          team: "vit",
          days: [
            { from: "2024-03-04", to: "2024-03-04", who: ["@ropz", "@ZywOo"] },
            { from: "2024-05-20", to: "2024-05-20", who: ["@ropz", "@ZywOo", "@nobody"] },
          ],
        },
      ],
    });
    // The same days again add nothing.
    await t.mutation(internal.rosters.putValve, {
      teams: [
        { team: "vit", days: [{ from: "2024-03-04", to: "2024-03-04", who: ["@ZywOo", "@ropz"] }] },
      ],
    });
    const valve = await t.run((ctx) =>
      ctx.db
        .query("lineups")
        .withIndex("by_key", (q) => q.eq("key", "valve|vit"))
        .first(),
    );
    expect(valve?.played).toHaveLength(2);
    await t.mutation(internal.rosters.derive, {});
    const view = await t.query(api.rosters.team, { team: "vit" });
    expect(view.main.find((x) => x.player === "p1")).toMatchObject({
      from: "2024-01-10",
      fromBy: "events",
      to: "2024-05-20",
      toBy: "valve",
    });
    // Nobody the store has is called "nobody": that name is left out.
    expect(view.main.map((x) => x.player).sort()).toEqual(["p1", "p2"]);
    expect(view.competitors.map((c) => c.id).sort()).toEqual(["p1", "p2", "vit"]);
  });

  test("nothing is worked out on the sample", async () => {
    const t = convexTest(schema, modules);
    await t.run((ctx) =>
      ctx.db.insert("source", { kind: "sample", loadedAt: 0, generation: 1, loading: false }),
    );
    await t.mutation(internal.ingest.put, {
      lineups: [lineup("ev1", "vit", "2025-01-10", "2025-01-20", ["p1"])],
    });
    await t.mutation(internal.rosters.derive, {});
    expect(await t.run((ctx) => ctx.db.query("tenures").collect())).toEqual([]);
  });
});
