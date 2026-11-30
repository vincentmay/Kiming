/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

async function live() {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: 0, generation: 1, loading: false });
  });
  return t;
}

const PRAGG = {
  key: "fide-25059530",
  name: "Praggnanandhaa R",
  handle: "Praggnanandhaa R",
  title: "GM",
  country: "IND",
  games: 823,
};

describe("chess players of the archive", () => {
  test("are found by name, as chess players, with their federation's country", async () => {
    const t = await live();
    const out = await t.mutation(internal.history.loadPlayers, { rows: [PRAGG] });
    expect(out).toEqual({ written: 1, kept: 0, same: 0 });
    const { competitors } = await t.query(api.world.search, { text: "pragg" });
    expect(competitors).toEqual([
      {
        kind: "player",
        id: "fide-25059530",
        discipline: "chess",
        handle: "Praggnanandhaa R",
        name: "Praggnanandhaa R",
        country: "IN",
        title: "GM",
      },
    ]);
  });

  test("a second run writes nothing; a changed count is written", async () => {
    const t = await live();
    await t.mutation(internal.history.loadPlayers, { rows: [PRAGG] });
    expect(await t.mutation(internal.history.loadPlayers, { rows: [PRAGG] })).toEqual({
      written: 0,
      kept: 0,
      same: 1,
    });
    expect(
      await t.mutation(internal.history.loadPlayers, { rows: [{ ...PRAGG, games: 830 }] }),
    ).toEqual({ written: 1, kept: 0, same: 0 });
    const rows = await t.run((ctx) => ctx.db.query("finds").collect());
    expect(rows).toHaveLength(1);
  });

  test("a player Kiming has as a competitor keeps their own row", async () => {
    const t = await live();
    await t.mutation(internal.ingest.put, {
      competitors: [
        {
          kind: "player",
          id: "fide-25059530",
          discipline: "chess",
          handle: "Praggnanandhaa",
          name: "R Praggnanandhaa",
          country: "IN",
        },
      ],
    });
    const before = await t.run((ctx) => ctx.db.query("finds").collect());
    expect(await t.mutation(internal.history.loadPlayers, { rows: [PRAGG] })).toEqual({
      written: 0,
      kept: 1,
      same: 0,
    });
    expect(await t.run((ctx) => ctx.db.query("finds").collect())).toEqual(before);
  });

  test("only FIDE players, and a batch at a time", async () => {
    const t = await live();
    await expect(
      t.mutation(internal.history.loadPlayers, { rows: [{ ...PRAGG, key: "name-doe" }] }),
    ).rejects.toThrow(/FIDE/);
    await expect(
      t.mutation(internal.history.loadPlayers, {
        rows: Array.from({ length: 301 }, (_, i) => ({ ...PRAGG, key: `fide-${i + 1}` })),
      }),
    ).rejects.toThrow(/At most/);
  });
});
