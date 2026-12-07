/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vite-plus/test";
import { internal } from "./_generated/api";
import { rankedTeam } from "./valve";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

describe("Valve's lineups", () => {
  test("a player gets the day they started playing in their team, and nothing else changes", async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      for (const [id, handle] of [
        ["ps-player-1", "r1nkle"],
        ["ps-player-2", "HeavyGod"],
      ] as const)
        await ctx.db.insert("competitors", {
          key: id,
          doc: { kind: "player", id, discipline: "cs2", handle, country: "" },
        });
      for (const [id, from] of [
        ["s1", undefined],
        ["s2", undefined],
        ["s3", "2024-01-01"],
      ] as const)
        await ctx.db.insert("stints", {
          key: id,
          doc: {
            id,
            playerId: id === "s2" ? "ps-player-2" : "ps-player-1",
            teamId: id === "s3" ? "ps-team-other" : "ps-team-g2",
            role: "",
            ...(from && { from }),
          },
        });
    });
    await t.mutation(internal.valve.setSince, {
      teams: [{ teamId: "ps-team-g2", since: { r1nkle: "2026-07-22" } }],
    });
    const stints = await t.run((ctx) => ctx.db.query("stints").collect());
    const from = Object.fromEntries(stints.map((s) => [s.key, s.doc.from]));
    // HeavyGod played in every match the file lists: it cannot say since when.
    expect(from).toEqual({ s1: "2026-07-22", s2: undefined, s3: "2024-01-01" });
  });
});

describe("forgetting Valve's days", () => {
  test("every team's days and the rankings read are forgotten, nothing else", async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      await ctx.db.insert("lineups", {
        key: "valve|ff",
        team: "ff",
        game: "cs2",
        src: "valve",
        played: [{ from: "2024-03-04", to: "2024-03-04", who: ["@NiKo"] }],
        at: 1,
      });
      await ctx.db.insert("lineups", {
        key: "e|ev|ff",
        team: "ff",
        game: "cs2",
        src: "events",
        at: 1,
      });
      for (const key of ["valve:files", "valve:past:2024-08-06", "valve:other"])
        await ctx.db.insert("digests", { key, hash: "read" });
    });
    expect(await t.mutation(internal.valve.resetLineups, {})).toEqual({ lineups: 1, digests: 2 });
    const left = await t.run(async (ctx) => ({
      lineups: (await ctx.db.query("lineups").collect()).map((r) => r.key),
      digests: (await ctx.db.query("digests").collect()).map((r) => r.key),
    }));
    expect(left).toEqual({ lineups: ["e|ev|ff"], digests: ["valve:other"] });
  });
});

describe("the team a ranked name means", () => {
  test("one that plays now, not an old id of the same name", async () => {
    const t = convexTest(schema, modules);
    const now = Date.now();
    await t.run(async (ctx) => {
      const teams = [
        ["ps-team-old-aurora", "AURORA", "AUR"],
        ["ps-team-aurora", "Aurora Gaming", "AUR"],
        ["ps-team-old-mongolz", "MongolZ", "MNGLZ"],
        ["ps-team-mongolz", "TheMongolz", "MGLZ"],
        ["ps-team-nip-impact", "Ninjas in Pyjamas Impact", "NIP.I"],
        ["ps-team-nip", "NIP", "NIP"],
      ] as const;
      for (const [id, name, short] of teams)
        await ctx.db.insert("competitors", {
          key: id,
          doc: { kind: "team", id, discipline: "cs2", name, short, region: "" },
        });
      let listed = 1;
      for (const id of ["ps-team-aurora", "ps-team-mongolz", "ps-team-nip"])
        await ctx.db.insert("ratings", {
          team: id,
          game: "cs2",
          name: id,
          rating: 1500,
          deviation: 60,
          volatility: 0.06,
          series: 20,
          lastPlayed: now - 7 * 24 * 60 * 60 * 1000,
          listed: listed++,
        });
    });
    const names = ["Aurora", "The MongolZ", "Ninjas in Pyjamas"];
    const { teams } = await t.query(internal.valve.state, { names });
    expect(names.map((name) => rankedTeam(name, teams)?.id)).toEqual([
      "ps-team-aurora",
      "ps-team-mongolz",
      "ps-team-nip",
    ]);
  });
});
