/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

const player = (id: string, handle: string) => ({
  key: id,
  doc: { kind: "player" as const, id, discipline: "lol" as const, handle, country: "KR" },
});

async function world(t: ReturnType<typeof convexTest>) {
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: 0, generation: 1, loading: false });
    await ctx.db.insert("competitors", {
      key: "t1",
      doc: { kind: "team", id: "t1", discipline: "lol", name: "T1", short: "T1", region: "" },
    });
    await ctx.db.insert("competitors", player("faker", "Faker"));
    await ctx.db.insert("competitors", player("zeus", "Zeus"));
    // Two League players go by "Cloud": which one the wiki means is not guessed.
    await ctx.db.insert("competitors", player("cloud-a", "Cloud"));
    await ctx.db.insert("competitors", player("cloud-b", "Cloud"));
    await ctx.db.insert("stints", {
      key: "s1",
      doc: { id: "s1", playerId: "faker", teamId: "t1", role: "Mid" },
    });
  });
}

const squad = {
  team: "t1",
  page: "T1",
  members: [
    { name: "Faker", page: "Faker", role: "Mid", since: "2019-12-08", contract: "2029-11-19" },
    { name: "Zeus", page: "Zeus", role: "Top", since: "2026-11-25", returning: true },
    { name: "Cloud", page: "Cloud (Moon Hyeon-ho)", role: "Support" },
  ],
  moves: [
    {
      id: "2026-11-25_Zeus_T1_0",
      date: "2026-11-25",
      kind: "join" as const,
      name: "Zeus",
      page: "Zeus",
      role: "Top",
      returning: true,
      source: { url: "https://x.com/T1LoL/status/1", title: "T1's X Post" },
    },
  ],
};

describe("squads from Leaguepedia", () => {
  test("written once with Kiming's ids, and not again while the wiki says the same", async () => {
    const t = convexTest(schema, modules);
    await world(t);
    await t.mutation(internal.squads.putSquads, {
      squads: [squad],
      asked: ["t1"],
      today: "2026-11-30",
    });
    const first = await t.run((ctx) => ctx.db.query("squads").first());
    expect(first?.members.map((m) => [m.name, m.player ?? null])).toEqual([
      ["Faker", "faker"],
      ["Zeus", "zeus"],
      ["Cloud", null],
    ]);
    expect(first?.moves[0]?.player).toBe("zeus");

    await t.mutation(internal.squads.putSquads, {
      squads: [squad],
      asked: ["t1"],
      today: "2026-12-01",
    });
    const second = await t.run((ctx) => ctx.db.query("squads").first());
    expect(second?._creationTime).toBe(first?._creationTime);
    expect(second).toEqual(first);
    const asked = await t.run((ctx) =>
      ctx.db
        .query("digests")
        .withIndex("by_key", (q) => q.eq("key", "lpsquad:t1"))
        .first(),
    );
    expect(asked?.hash).toBe("2026-12-01");
  });

  test("a team the wiki knows nothing of is marked asked, and nothing is written", async () => {
    const t = convexTest(schema, modules);
    await world(t);
    await t.mutation(internal.squads.putSquads, {
      squads: [{ team: "t1", page: "T1", members: [], moves: [] }],
      asked: ["t1"],
      today: "2026-11-30",
    });
    expect(await t.run((ctx) => ctx.db.query("squads").take(10))).toEqual([]);
  });

  test("the team's page gets its squad and the people it names; the player's page their place", async () => {
    const t = convexTest(schema, modules);
    await world(t);
    await t.mutation(internal.squads.putSquads, {
      squads: [squad],
      asked: ["t1"],
      today: "2026-11-30",
    });
    const team = await t.query(api.rosters.team, { team: "t1" });
    expect(team.squad?.members.length).toBe(3);
    expect(team.competitors.map((c) => c.id).sort()).toEqual(["faker", "zeus"]);

    const faker = await t.query(api.rosters.player, { player: "faker" });
    expect(faker.places).toEqual([
      expect.objectContaining({
        team: "t1",
        member: expect.objectContaining({ contract: "2029-11-19" }),
      }),
    ]);
  });

  test("the teams to ask: those the changes touched first, then those never asked", async () => {
    const t = convexTest(schema, modules);
    await world(t);
    const queue = await t.query(internal.squads.squadState, {
      touched: [{ id: "t1", name: "T1", short: "T1", wiki: "T1" }],
      count: 18,
      today: "2026-11-30",
    });
    expect(queue.map((q) => q.id)).toEqual(["t1"]);
    await t.mutation(internal.squads.putSquads, { squads: [], asked: ["t1"], today: "2026-11-30" });
    // Asked today: not again today.
    const again = await t.query(internal.squads.squadState, {
      touched: [{ id: "t1", name: "T1", short: "T1", wiki: "T1" }],
      count: 18,
      today: "2026-11-30",
    });
    expect(again).toEqual([]);
  });
});
