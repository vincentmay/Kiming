/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vite-plus/test";
import { internal } from "./_generated/api";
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
