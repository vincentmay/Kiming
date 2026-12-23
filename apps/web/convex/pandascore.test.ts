/// <reference types="vite/client" />
import { GAMES } from "@bearing/domain";
import { PANDA_GAMES } from "@bearing/domain/pandascore";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { internal } from "./_generated/api";
import { FOLLOW, startsOf } from "./lib/pandascore/editions";
import { HISTORY_BUDGET } from "./pandascore";
import schema from "./schema";

/**
 * How Valorant, Dota 2 and Rainbow Six Siege share PandaScore's hour with the first three games
 * (`pandascore.ts`): five editions of tiers S to B each, nothing below, a second apart, and
 * after the first three, which keep the moments they had.
 */

const modules = import.meta.glob("./**/*.ts");
const NOW = Date.UTC(2026, 10, 30, 12);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function settle<T>(run: Promise<T>): Promise<T> {
  let done = false;
  void run.finally(() => (done = true)).catch(() => undefined);
  while (!done) await vi.advanceTimersByTimeAsync(500);
  return run;
}

async function live() {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubEnv("PANDASCORE_TOKEN", "test");
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: NOW, generation: 1, loading: false });
  });
  return t;
}

/** A listed match of an edition of the given tier, as PandaScore's lists give it. */
const listed = (id: number, serie: number, tier: string) => ({
  id,
  name: "Upper bracket: A vs B",
  status: "not_started",
  scheduled_at: "2026-11-30T18:00:00Z",
  number_of_games: 3,
  tournament_id: serie * 10,
  serie_id: serie,
  tournament: { tier },
  videogame: { slug: "valorant" },
});

describe("the hour's share", () => {
  test("the first three games start as they did; the new ones a minute apart, after them", () => {
    const slugs = PANDA_GAMES.map((g) => g.slug);
    expect(slugs).toEqual(["csgo", "lol", "rl", "valorant", "dota2", "r6siege"]);
    expect(startsOf(slugs)).toEqual([0, 20_000, 40_000, 120_000, 180_000, 240_000]);
  });

  test("the planned requests of an hour stay under the free plan's thousand", () => {
    // The sums written at the top of `pandascore.ts`.
    const newGames = Object.values(FOLLOW).reduce((sum, f) => sum + (f.budget ?? 0), 0);
    expect(newGames).toBeLessThanOrEqual(150);
    const planned = 250 + 90 + 130 + 140 + 120 + 10 + HISTORY_BUDGET;
    expect(planned).toBeLessThanOrEqual(950);
    // Nothing the first three games follow changed.
    for (const slug of ["csgo", "lol", "rl"]) expect(FOLLOW[slug]).toBeUndefined();
  });

  test("a new game reads its top editions a second apart, and nothing of tiers C and D", async () => {
    const t = await live();
    const asked: { path: string; at: number }[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      const path = url.replace("https://api.pandascore.co", "");
      asked.push({ path, at: Date.now() });
      const json = (body: unknown) =>
        new Response(JSON.stringify(body), {
          headers: { "X-Rate-Limit-Remaining": "700", "Content-Type": "application/json" },
        });
      if (path.startsWith("/valorant/matches/"))
        return json(
          // Seven editions of tiers S to B, and one of tier C.
          [1, 2, 3, 4, 5, 6, 7].map((s) => listed(s, s, "a")).concat(listed(99, 99, "c")),
        );
      // Each edition: no stages, so it is not read further.
      return json([]);
    });
    await settle(t.action(internal.pandascore.sync, { game: "valorant" }));
    const editions = new Set(
      asked.flatMap((a) => /^\/series\/(\d+)\//.exec(a.path)?.[1] ?? []).map(Number),
    );
    expect(editions.size).toBe(5);
    expect(editions.has(99)).toBe(false);
    // The lists one after the other, then each request at least a second after the one before.
    expect(asked.slice(0, 3).map((a) => a.path)).toEqual([
      "/valorant/matches/running?per_page=100",
      "/valorant/matches/upcoming?per_page=100",
      "/valorant/matches/past?per_page=100",
    ]);
    for (let i = 1; i < asked.length; i++)
      expect(asked[i]!.at - asked[i - 1]!.at).toBeGreaterThanOrEqual(1000);
    expect(asked.length).toBeLessThanOrEqual(FOLLOW.valorant!.budget!);
  });

  test("a game added since the store was loaded is offered once, and never written twice", async () => {
    const t = await live();
    await t.run(async (ctx) => {
      for (const doc of GAMES.slice(0, 5)) await ctx.db.insert("disciplines", { doc });
    });
    await t.mutation(internal.ingest.games, {});
    const rows = await t.run((ctx) => ctx.db.query("disciplines").take(50));
    expect(rows.map((r) => r.doc.id).sort()).toEqual(GAMES.map((g) => g.id).sort());
    expect(rows.map((r) => r.doc.id)).toContain("dota2");
    await t.mutation(internal.ingest.games, {});
    const again = await t.run((ctx) => ctx.db.query("disciplines").take(50));
    expect(again.map((r) => r._id)).toEqual(rows.map((r) => r._id));
    expect(again.map((r) => r._creationTime)).toEqual(rows.map((r) => r._creationTime));
  });
});
