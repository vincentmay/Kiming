/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import { readWikidata } from "./lib/seasons/wikidata";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const NOW = Date.UTC(2026, 10, 28, 12);

/** A store on real data, as the daily job needs it. */
async function live() {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: NOW, generation: 1, loading: false });
  });
  return t;
}

function event(id: string, name: string, discipline: "lol" | "cs2", start: string, end: string) {
  return {
    id,
    discipline,
    name,
    short: name,
    series: name.split(" ")[0],
    tier: "S" as const,
    organizer: "",
    location: null,
    start,
    end,
    participantIds: [],
    stages: [],
    provenance: { source: "PandaScore", checkedAt: "2026-11-28T00:00:00Z" },
  };
}

const team = (id: string, name: string, short: string, discipline: "lol" | "cs2") => ({
  kind: "team" as const,
  id,
  discipline,
  name,
  short,
  region: "",
});

/** What Leaguepedia answers for the teams at Worlds: two of them, as the wiki writes them. */
const ROSTERS = {
  cargoquery: [
    {
      title: { team: "Gen.G", region: "KR", page: "2026 Season World Championship/Main Event" },
    },
    {
      title: {
        team: "LYON (2024 American Team)",
        region: "na",
        page: "2026 Season World Championship/Main Event",
      },
    },
    {
      title: { team: "Gen.G", region: "KR", page: "2026 Season World Championship/Play-In" },
    },
  ],
};

const standings = (rows: [number, string][]) =>
  [
    "### Regional Standings as of 2026_11_02<br />",
    "| Standing | Points | Team Name | Roster | |",
    "| :- | -: | :- | :- | :- |",
    ...rows.map(([rank, name]) => `| ${rank} | ${2000 - rank} | ${name} | a, b, c, d, e | |`),
  ].join("\n");

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("seasons", () => {
  test("events are marked with their step, and each season lists its events", async () => {
    const t = await live();
    await t.run(async (ctx) => {
      for (const doc of [
        event("ps-serie-1", "LCK Rounds 1-2 2026", "lol", "2026-04-01", "2026-05-31"),
        event("ps-serie-2", "LCK Rounds 1-2 2025", "lol", "2025-04-01", "2025-05-31"),
        event("ps-serie-3", "World Championship 2026", "lol", "2026-10-14", "2026-11-14"),
      ])
        await ctx.db.insert("tournaments", { key: doc.id, end: doc.end, doc });
    });
    expect(await t.mutation(internal.seasons.tag, { game: "lol" })).toBe(2);
    // Nothing has changed since: nothing is written again.
    expect(await t.mutation(internal.seasons.tag, { game: "lol" })).toBe(0);
    const docs = await t.run(async (ctx) =>
      Object.fromEntries(
        (await ctx.db.query("tournaments").take(10)).map((r) => [r.key, r.doc.season]),
      ),
    );
    expect(docs["ps-serie-1"]).toEqual({ id: "lol-lck-2026", step: "rounds-1-2" });
    expect(docs["ps-serie-2"]).toBeUndefined();
    expect(docs["ps-serie-3"]).toEqual({ id: "lol-intl-2026", step: "worlds" });
    const [lck, intl] = await t.query(api.seasons.get, { ids: ["lol-lck-2026", "lol-intl-2026"] });
    expect(lck?.events).toEqual([{ step: "rounds-1-2", tournament: "ps-serie-1" }]);
    expect(intl?.events).toEqual([{ step: "worlds", tournament: "ps-serie-3" }]);
  });

  test("a source rewriting an event keeps its mark", async () => {
    const t = await live();
    const doc = event("ps-serie-1", "LCK Rounds 1-2 2026", "lol", "2026-04-01", "2026-05-31");
    await t.mutation(internal.ingest.put, { tournament: doc });
    const stored = await t.run(async (ctx) => (await ctx.db.query("tournaments").first())?.doc);
    expect(stored?.season).toEqual({ id: "lol-lck-2026", step: "rounds-1-2" });
  });

  test("the daily job lists who is at Worlds and who Valve invited, once", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    const t = await live();
    await t.run(async (ctx) => {
      for (const doc of [
        team("ps-team-1", "Gen.G", "GEN", "lol"),
        team("ps-team-2", "LYON", "LYON", "lol"),
        team("ps-team-3", "MOUZ", "MOUZ", "cs2"),
      ])
        await ctx.db.insert("competitors", { key: doc.id, doc });
    });
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(url);
        if (url.includes("lol.fandom.com")) return new Response(JSON.stringify(ROSTERS));
        if (url.includes("standings_europe"))
          return new Response(
            standings([
              [1, "MOUZ"],
              [2, "Vitality"],
            ]),
          );
        return new Response(standings([[1, "Somebody"]]));
      }),
    );
    await t.action(internal.seasons.sync, {});
    const [intl, singapore] = await t.query(api.seasons.get, {
      ids: ["lol-intl-2026", "cs2-major-singapore-2026"],
    });
    expect(intl?.listed).toEqual([
      {
        step: "lol-intl-2026/worlds",
        name: "Gen.G",
        region: "LCK",
        team: "ps-team-1",
      },
      { step: "lol-intl-2026/worlds", name: "LYON", region: "LCS", team: "ps-team-2" },
    ]);
    expect(singapore?.places).toContainEqual({
      step: "cs2-major-singapore-2026/vrs-europe",
      place: 1,
      team: "ps-team-3",
    });
    expect(singapore?.places).toContainEqual({
      step: "cs2-major-singapore-2026/vrs-europe",
      place: 2,
      team: "Vitality",
    });
    // One question to the wiki, three files from Valve.
    expect(asked.filter((u) => u.includes("lol.fandom.com"))).toHaveLength(1);
    expect(asked.filter((u) => u.includes("githubusercontent"))).toHaveLength(3);

    // The next day the standings are not read again.
    asked.length = 0;
    await t.action(internal.seasons.sync, {});
    expect(asked.filter((u) => u.includes("githubusercontent"))).toHaveLength(0);
  });

  test("chess players get the organisations that signed them, written once", async () => {
    const t = await live();
    await t.run(async (ctx) => {
      await ctx.db.insert("competitors", {
        key: "fide-1503014",
        doc: {
          kind: "player",
          id: "fide-1503014",
          discipline: "chess",
          handle: "Carlsen",
          country: "NO",
        },
      });
    });
    const members = [{ fide: 1503014, orgId: "liquid", from: "2026-08-11" }];
    expect(await t.mutation(internal.seasons.setClubs, { members, hash: "a" })).toBeGreaterThan(1);
    const carlsen = await t.run(async (ctx) =>
      ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", "fide-1503014"))
        .first(),
    );
    expect(carlsen?.doc).toMatchObject({
      orgId: "liquid",
      orgs: [{ orgId: "liquid", from: "2026-08-11" }],
    });
    // The same list again: nothing is read past the fingerprint, nothing written.
    expect(await t.mutation(internal.seasons.setClubs, { members, hash: "a" })).toBe(0);
    const orgs = await t.run(async (ctx) => ctx.db.query("organizations").take(100));
    expect(orgs.map((o) => o.doc.id)).toContain("liquid");
  });

  test("Wikidata's members are kept for the organisations Kiming knows", () => {
    expect(
      readWikidata({
        results: {
          bindings: [
            {
              fide: { value: "2016192" },
              teamLabel: { value: "Team Falcons" },
              start: { value: "2025-06-01T00:00:00Z" },
            },
            { fide: { value: "9209233" }, teamLabel: { value: "Eintracht Frankfurt" } },
          ],
        },
      }),
    ).toEqual([{ fide: 2016192, orgId: "falcons", from: "2025-06-01" }]);
  });

  test("on sample data the job asks for nothing", async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      await ctx.db.insert("source", {
        kind: "sample",
        loadedAt: NOW,
        generation: 1,
        loading: false,
      });
    });
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await t.action(internal.seasons.sync, {});
    expect(fetch).not.toHaveBeenCalled();
  });
});
