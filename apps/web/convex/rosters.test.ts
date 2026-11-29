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
    // Days played are `first`, never `from`; the team's first line-up on record is an edge.
    expect(
      tenures
        .map((x) => [x.player, x.from, x.first, x.firstEdge ?? false, x.to])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    ).toEqual([
      ["p1", undefined, "2025-01-10", true, "2025-06-08"],
      ["p2", undefined, "2025-01-10", true, "2026-10-08"],
      ["p3", undefined, "2026-10-01", false, "2026-10-08"],
    ]);
    const cursor = await t.run((ctx) =>
      ctx.db
        .query("digests")
        .withIndex("by_key", (q) => q.eq("key", "rosters:at2"))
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
        .withIndex("by_key", (q) => q.eq("key", "rosters:at2"))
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
      first: "2024-01-10",
      firstBy: "events",
      to: "2024-05-20",
      toBy: "valve",
    });
    // Nobody the store has is called "nobody": that name is left out.
    expect(view.main.map((x) => x.player).sort()).toEqual(["p1", "p2"]);
    expect(view.competitors.map((c) => c.id).sort()).toEqual(["p1", "p2", "vit"]);
  });

  test("a dated join on the roster is the start, years before Kiming's first match", async () => {
    const t = convexTest(schema, modules);
    await live(t);
    await t.run(async (ctx) => {
      await ctx.db.insert("competitors", {
        key: "t1",
        doc: { kind: "team", id: "t1", discipline: "lol", name: "T1", short: "T1", region: "" },
      });
      await ctx.db.insert("competitors", {
        key: "faker",
        doc: { kind: "player", id: "faker", discipline: "lol", handle: "Faker", country: "KR" },
      });
      await ctx.db.insert("stints", {
        key: "s1",
        doc: {
          id: "s1",
          playerId: "faker",
          teamId: "t1",
          role: "Mid",
          from: "2019-12-08",
          fromBy: "leaguepedia",
        },
      });
    });
    await t.mutation(internal.ingest.put, {
      lineups: [
        {
          key: "e|lck|t1",
          team: "t1",
          game: "lol",
          src: "events",
          played: [{ from: "2026-01-14", to: "2026-03-01", who: ["faker"], roles: ["Mid"] }],
        },
        {
          key: "lp|t1",
          team: "t1",
          game: "lol",
          src: "leaguepedia",
          dated: [{ who: "@Faker", page: "Faker", from: "2019-12-08", open: true, role: "Mid" }],
        },
      ],
    });
    await t.mutation(internal.rosters.derive, {});
    const view = await t.query(api.rosters.player, { player: "faker" });
    expect(view.main).toHaveLength(1);
    expect(view.main[0]).toMatchObject({
      team: "t1",
      from: "2019-12-08",
      fromBy: "leaguepedia",
      first: "2026-01-14",
      role: "Mid",
    });
    // The wiki's page of the player is kept for their career.
    const page = await t.run((ctx) =>
      ctx.db
        .query("digests")
        .withIndex("by_key", (q) => q.eq("key", "lppage:faker"))
        .first(),
    );
    expect(page?.hash).toBe("Faker");
    const wanted = await t.query(internal.rosters.careerState, {
      moved: [],
      count: 10,
      today: "2026-11-28",
    });
    expect(wanted).toEqual([{ player: "faker", page: "Faker" }]);
  });

  test("a career is written once, and asked again a month later or when the wiki moves them", async () => {
    const t = convexTest(schema, modules);
    await live(t);
    await t.run((ctx) => ctx.db.insert("digests", { key: "lppage:p1", hash: "Ropz" }));
    const career = {
      player: "p1",
      page: "Ropz",
      spans: [{ teamName: "Vitality", team: "vit", from: "2025-01-01", current: true }],
      events: [
        {
          key: "a|Vitality",
          page: "a",
          name: "Event A",
          year: "2025",
          team: "vit",
          teamName: "Vitality",
          games: 3,
          wins: 2,
          kills: 9,
          deaths: 3,
          assists: 4,
          src: "leaguepedia" as const,
        },
      ],
      today: "2026-11-28",
    };
    await t.mutation(internal.rosters.putCareer, career);
    const first = await t.run((ctx) => ctx.db.query("careers").collect());
    expect(first).toHaveLength(1);
    // The same answer a day later: the day asked moves, the row stays as it was.
    await t.mutation(internal.rosters.putCareer, { ...career, today: "2026-11-29" });
    const again = await t.run((ctx) => ctx.db.query("careers").collect());
    expect(again).toEqual(first);
    const view = await t.query(api.rosters.career, { player: "p1" });
    expect(view).toMatchObject({ page: "Ropz", spans: career.spans, events: career.events });
    expect(view?.competitors.map((c) => c.id)).toEqual(["vit"]);

    const state = (today: string, moved: string[] = []) =>
      t.query(internal.rosters.careerState, { moved, count: 10, today });
    expect(await state("2026-12-10")).toEqual([]);
    expect(await state("2026-12-10", ["ropz"])).toEqual([{ player: "p1", page: "Ropz" }]);
    expect(await state("2027-01-05")).toEqual([{ player: "p1", page: "Ropz" }]);
  });

  test("an event's line-ups are the teams as they were at the event", async () => {
    const t = convexTest(schema, modules);
    await live(t);
    await t.mutation(internal.ingest.put, {
      lineups: [
        lineup("ev1", "vit", "2025-01-10", "2025-01-20", ["p1", "p2"]),
        lineup("ev10", "vit", "2025-02-10", "2025-02-20", ["p3"]),
      ],
    });
    const view = await t.query(api.rosters.event, { event: "ev1" });
    expect(view.teams).toEqual([{ team: "vit", players: [{ player: "p1" }, { player: "p2" }] }]);
    expect(view.competitors.map((c) => c.id).sort()).toEqual(["p1", "p2"]);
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
