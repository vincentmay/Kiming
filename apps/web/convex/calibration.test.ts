/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test, vi } from "vite-plus/test";
import { strengthOptionsFor, teamModelOf } from "@bearing/domain/predict";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { DAY } from "@bearing/domain/days";

const modules = import.meta.glob("./**/*.ts");

/** The monthly calibration check (`calibration.ts`, RATINGS-V2.md §11.1). */

const NOW = Date.UTC(2026, 11, 2, 5);

describe("the calibration check", () => {
  test("a year of the running model's chances, each game on its own; other models left out", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const t = convexTest(schema, modules);
    const model = teamModelOf(true, strengthOptionsFor("cs2"));
    // A seeded generator, so that the chances are calibrated by construction.
    let seed = 7;
    const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    await t.run(async (ctx) => {
      await ctx.db.insert("source", { kind: "live", loadedAt: NOW, generation: 1, loading: false });
      for (let i = 0; i < 600; i++) {
        const p = 0.2 + 0.6 * rand();
        const old = i % 3 === 0;
        await ctx.db.insert("forecasts", {
          key: `m${i}`,
          game: "cs2",
          tier: "A",
          // Every third kept by another model, and said to be a sure thing the other way.
          model: old ? "glicko2-series" : model,
          keptAt: NOW - (i % 300) * DAY,
          at: NOW - (i % 300) * DAY,
          bestOf: 3,
          sides: ["a", "b"],
          win: old ? 0.01 : p,
          draw: 0,
          loss: old ? 0.99 : 1 - p,
          firm: true,
          inputs: [],
          base: { win: 0.5, draw: 0, loss: 0.5 },
          end: rand() < p ? "win" : "loss",
          settledAt: NOW,
        });
      }
    });
    await t.action(internal.calibration.check, {});
    const cs2 = await t.query(api.calibration.of, { game: "cs2" });
    expect(cs2?.n).toBe(400);
    expect(cs2?.model).toBe(model);
    expect(cs2!.low).toBeLessThan(1);
    expect(cs2!.high).toBeGreaterThan(1);
    // A game without kept chances has no row.
    expect(await t.query(api.calibration.of, { game: "lol" })).toBeNull();
    vi.useRealTimers();
  });
});
