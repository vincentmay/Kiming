/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import { faceDue } from "./lib/chess/faces";
import { timeControlKept } from "./lib/chess/store";
import schema from "./schema";
import { orgMark, orgSearchText, teamOfOrg } from "./lib/seasons/orgs";
import { DAY } from "@bearing/domain/days";

const modules = import.meta.glob("./**/*.ts");
const NOW = Date.UTC(2026, 10, 29, 12);

async function live() {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: NOW, generation: 1, loading: false });
  });
  return t;
}

const driver = (id: string, handle: string) => ({
  kind: "player" as const,
  id,
  discipline: "trackmania" as const,
  handle,
  country: "",
});

const team = (id: string, name: string, image?: string) => ({
  kind: "team" as const,
  id,
  discipline: "cs2" as const,
  name,
  short: name.slice(0, 4).toUpperCase(),
  region: "EU",
  ...(image && { image }),
});

afterEach(() => {
  vi.useRealTimers();
});

describe("finding teams and players", () => {
  test("by the middle of a handle, by its letters, without accents", async () => {
    const t = await live();
    await t.mutation(internal.ingest.put, {
      competitors: [
        driver("nadeo-1", "MASSA_"),
        driver("nadeo-2", "EvenOliveTM.exe"),
        { ...driver("fide-12401137", "Le"), discipline: "chess", name: "Lê Quang Liêm" },
      ],
    });
    const handles = async (text: string) =>
      (await t.query(api.world.search, { text })).competitors.map((c) =>
        c.kind === "player" ? c.handle : c.name,
      );
    expect(await handles("massa")).toContain("MASSA_");
    expect(await handles("olive")).toContain("EvenOliveTM.exe");
    expect(await handles("liem")).toContain("Le");
  });

  test("rows older than the words are given theirs once, and none twice", async () => {
    const t = await live();
    await t.run(async (ctx) => {
      await ctx.db.insert("competitors", { key: "nadeo-9", doc: driver("nadeo-9", "Zy.__.") });
    });
    const words = () =>
      t.run(async (ctx) => (await ctx.db.query("finds").collect()).map((f) => f.terms));
    expect(await words()).toEqual([]);
    expect(await t.mutation(internal.world.fillTerms, {})).toEqual({ written: 1, done: true });
    expect((await words())[0]?.split(" ")).toContain("zy");
    expect((await t.query(api.world.search, { text: "zy" })).competitors).toHaveLength(1);
    expect(await t.mutation(internal.world.fillTerms, {})).toEqual({ written: 0, done: true });
  });

  test("a handle that changes changes its words", async () => {
    const t = await live();
    await t.mutation(internal.ingest.put, { competitors: [driver("nadeo-3", "Driver 3fa2c1")] });
    await t.mutation(internal.ingest.put, { competitors: [driver("nadeo-3", "GranaDy.")] });
    const found = await t.query(api.world.search, { text: "granady" });
    expect(found.competitors.map((c) => c.id)).toEqual(["nadeo-3"]);
  });
});

describe("organisations", () => {
  test("a team plays for an organisation by the name it plays under", () => {
    const liquid = { id: "liquid", name: "Team Liquid" };
    expect(teamOfOrg(liquid, "Liquid")).toBe(true);
    expect(teamOfOrg(liquid, "Team Liquid")).toBe(true);
    expect(teamOfOrg(liquid, "Liquid Academy")).toBe(false);
    expect(teamOfOrg({ id: "geng", name: "Gen.G Esports" }, "Gen.G")).toBe(true);
    expect(teamOfOrg({ id: "vp", name: "Virtus.pro" }, "Virtus.pro")).toBe(true);
    expect(orgSearchText("Team Liquid")).toBe("Liquid");
    expect(orgSearchText("Gen.G Esports")).toBe("Gen G");
  });

  test("the mark of the team under the organisation's own name comes first", () => {
    expect(
      orgMark({ name: "Team Liquid" }, [
        { name: "Liquid", image: "a.png" },
        { name: "Team Liquid", image: "b.png", imageDark: "b-dark.png" },
      ]),
    ).toEqual({ image: "b.png", imageDark: "b-dark.png" });
    expect(orgMark({ name: "S8UL Esports" }, [])).toBeUndefined();
  });

  test("teams are linked and the organisation marked, and the link outlasts the next write", async () => {
    const t = await live();
    await t.run(async (ctx) => {
      await ctx.db.insert("organizations", {
        doc: {
          id: "liquid",
          name: "Team Liquid",
          colors: { primary: "#3ea6ff", secondary: "#0b2e5c" },
        },
      });
      await ctx.db.insert("organizations", {
        doc: {
          id: "s8ul",
          name: "S8UL Esports",
          colors: { primary: "#e8352e", secondary: "#140707" },
        },
      });
    });
    await t.mutation(internal.ingest.put, {
      competitors: [
        team("ps-team-1", "Liquid", "https://cdn/liquid.png"),
        { ...team("ps-team-2", "Team Liquid", "https://cdn/tl.png"), discipline: "lol" },
        team("ps-team-3", "Liquid Academy", "https://cdn/la.png"),
      ],
    });
    const result = await t.mutation(internal.seasons.linkOrgs, {});
    expect(result).toEqual({ linked: 2, unmarked: [{ id: "s8ul", name: "S8UL Esports" }] });
    const [teams, orgs] = await t.run(async (ctx) => [
      await ctx.db.query("competitors").collect(),
      await ctx.db.query("organizations").collect(),
    ]);
    const orgOf = Object.fromEntries(
      teams.map((r) => [r.key, r.doc.kind === "team" ? r.doc.orgId : undefined]),
    );
    expect(orgOf).toEqual({ "ps-team-1": "liquid", "ps-team-2": "liquid", "ps-team-3": undefined });
    expect(orgs.find((o) => o.doc.id === "liquid")?.doc.image).toBe("https://cdn/tl.png");

    // PandaScore writes the team again, knowing nothing of organisations: the link stays.
    await t.mutation(internal.ingest.put, {
      competitors: [team("ps-team-1", "Liquid", "https://cdn/liquid-2.png")],
    });
    const again = await t.run(async (ctx) =>
      ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", "ps-team-1"))
        .unique(),
    );
    expect(again?.doc).toMatchObject({ orgId: "liquid", image: "https://cdn/liquid-2.png" });
    // Nothing new: nothing written.
    expect(await t.mutation(internal.seasons.linkOrgs, {})).toMatchObject({ linked: 0 });
  });

  test("a mark found elsewhere is kept, and when it was asked for", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const t = await live();
    await t.run(async (ctx) => {
      await ctx.db.insert("organizations", {
        doc: {
          id: "s8ul",
          name: "S8UL Esports",
          colors: { primary: "#e8352e", secondary: "#140707" },
        },
      });
    });
    await t.mutation(internal.seasons.setOrgMark, { id: "s8ul", image: "https://cdn/s8ul.png" });
    const asked = await t.query(internal.seasons.orgMarksAsked, { ids: ["s8ul", "agal"] });
    expect(Object.keys(asked)).toEqual(["s8ul"]);
    expect(asked.s8ul).toBeGreaterThanOrEqual(NOW);
    const org = await t.run(async (ctx) => ctx.db.query("organizations").first());
    expect(org?.doc.image).toBe("https://cdn/s8ul.png");
  });
});

describe("chess", () => {
  test("a look without the written games keeps the clock read before", () => {
    expect(
      timeControlKept({ text: "90 min + 30 sec", speed: "standard" }, { clock: "5400+30" }),
    ).toEqual({ timeControl: { text: "90 min + 30 sec", speed: "standard", clock: "5400+30" } });
    expect(timeControlKept(undefined, undefined)).toEqual({});
  });

  test("a player Lichess had no picture of is asked again after two months", () => {
    expect(faceDue(null, NOW)).toBe(true);
    expect(faceDue({ hash: "found", _creationTime: 0 }, NOW)).toBe(false);
    expect(faceDue({ hash: `none:${NOW - DAY}`, _creationTime: 0 }, NOW)).toBe(false);
    expect(faceDue({ hash: `none:${NOW - 61 * DAY}`, _creationTime: 0 }, NOW)).toBe(true);
    // The first notes said only "none": they count from when they were written.
    expect(faceDue({ hash: "none", _creationTime: NOW - 90 * DAY }, NOW)).toBe(true);
  });
});
