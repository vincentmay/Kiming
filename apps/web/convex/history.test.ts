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
      same: 1,
    });
    expect(await t.run((ctx) => ctx.db.query("finds").collect())).toEqual(before);
  });

  test("only chess players' ids, and a batch at a time", async () => {
    const t = await live();
    await expect(
      t.mutation(internal.history.loadPlayers, { rows: [{ ...PRAGG, key: "team-doe" }] }),
    ).rejects.toThrow(/chess player/);
    await expect(
      t.mutation(internal.history.loadPlayers, { rows: [{ ...PRAGG, key: "name-Doe John" }] }),
    ).rejects.toThrow(/chess player/);
    // A player of the old games known by name alone is found like any other.
    expect(
      await t.mutation(internal.history.loadPlayers, {
        rows: [{ ...PRAGG, key: "name-hofer-rudolf", name: "Rudolf Hofer", handle: "Hofer" }],
      }),
    ).toMatchObject({ written: 1 });
    await expect(
      t.mutation(internal.history.loadPlayers, {
        rows: Array.from({ length: 301 }, (_, i) => ({ ...PRAGG, key: `fide-${i + 1}` })),
      }),
    ).rejects.toThrow(/At most/);
  });
});

const FISCHER = {
  key: "wd-Q41314",
  name: "Bobby Fischer",
  handle: "Fischer",
  title: "GM",
  country: "US",
  games: 0,
  person: {
    q: "Q41314",
    aka: ["Robert James Fischer", "Robert Fischer"],
    fame: 120,
    image:
      "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Bobby_Fischer_1972.jpg/250px-Bobby_Fischer_1972.jpg",
    credit: "Bert Verhoeff, CC0, Wikimedia Commons",
    born: 1943,
    died: 2008,
  },
};
const TAL = {
  key: "wd-Q182565",
  name: "Mikhail Tal",
  handle: "Tal",
  title: "GM",
  country: "LV",
  games: 0,
  person: { q: "Q182565", aka: ["Michail Tal", "Mihail Tal", "Misha Tal"], fame: 80 },
};

describe("chess people of note", () => {
  test("are found by every name they go by, with their picture", async () => {
    const t = await live();
    expect(await t.mutation(internal.history.loadPlayers, { rows: [FISCHER, TAL] })).toEqual({
      written: 2,
      kept: 0,
      same: 0,
    });
    for (const text of ["robert james fischer", "bobby fischer", "Fischer"]) {
      const found = await t.query(api.world.search, { text });
      expect(found.competitors[0]).toEqual({
        kind: "player",
        id: "wd-Q41314",
        discipline: "chess",
        handle: "Fischer",
        name: "Bobby Fischer",
        country: "US",
        title: "GM",
        image: FISCHER.person.image,
        imageCredit: FISCHER.person.credit,
      });
      expect(found.people).toEqual([
        { id: "wd-Q41314", aka: FISCHER.person.aka, fame: 120, born: 1943, died: 2008 },
      ]);
    }
    for (const text of ["Michail Tal", "mikhail tal", "misha"])
      expect((await t.query(api.world.search, { text })).competitors[0]?.id).toBe("wd-Q182565");
    expect(await t.mutation(internal.history.loadPlayers, { rows: [FISCHER, TAL] })).toEqual({
      written: 0,
      kept: 0,
      same: 2,
    });
  });

  test("a competitor of note keeps their own record and gains their other names and picture", async () => {
    const t = await live();
    const nakamura = {
      kind: "player" as const,
      id: "fide-2016192",
      discipline: "chess" as const,
      handle: "Nakamura",
      name: "Hikaru Nakamura",
      country: "US",
    };
    await t.mutation(internal.ingest.put, { competitors: [nakamura] });
    const person = {
      q: "Q311555",
      aka: ["Hikaru Nakamura", "GMHikaru"],
      fame: 50,
      image: "https://upload.wikimedia.org/x/250px-H.jpg",
      credit: "A, CC BY-SA 2.0, Wikimedia Commons",
      born: 1987,
    };
    const row = {
      key: "fide-2016192",
      name: "Hikaru Nakamura",
      handle: "Nakamura",
      games: 500,
      person,
    };
    expect(await t.mutation(internal.history.loadPlayers, { rows: [row] })).toEqual({
      written: 1,
      kept: 1,
      same: 0,
      pictured: 1,
    });
    const found = await t.query(api.world.search, { text: "gmhikaru" });
    expect(found.competitors[0]).toEqual({
      ...nakamura,
      image: person.image,
      imageCredit: person.credit,
    });
    // The competitor itself has the picture now, as every page shows it.
    const stored = await t.run((ctx) =>
      ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", "fide-2016192"))
        .first(),
    );
    expect(stored?.doc).toMatchObject({ image: person.image, imageCredit: person.credit });
    // A new write of the competitor keeps the other names among their words.
    await t.mutation(internal.ingest.put, { competitors: [{ ...nakamura, title: "GM" }] });
    expect((await t.query(api.world.search, { text: "gmhikaru" })).competitors[0]?.id).toBe(
      "fide-2016192",
    );
    expect(await t.mutation(internal.history.loadPlayers, { rows: [row] })).toEqual({
      written: 0,
      kept: 1,
      same: 1,
    });
  });
});
