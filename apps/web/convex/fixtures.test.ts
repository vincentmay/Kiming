/// <reference types="vite/client" />
import { DAY } from "@bearing/domain/freshness";
import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { internal } from "./_generated/api";
import { deleteShown } from "./changes";
import { KEPT } from "./fixtures";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const NOW = Date.UTC(2026, 10, 28, 12);

afterEach(() => {
  vi.useRealTimers();
});

const match = (
  id: string,
  at: number,
  status: "scheduled" | "live" | "finished",
  moves: string[] = [],
) => ({
  id,
  tournamentId: "e0",
  stageId: "s",
  roundId: "",
  scheduledAt: new Date(at).toISOString(),
  bestOf: 1,
  status,
  sides: [{ competitorId: "t0" }, { competitorId: "t1" }],
  games: [{ status, label: "Board 1", moves, ...(status === "finished" && { winner: 1 }) }],
});

async function store() {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: 0, generation: 1, loading: false });
  });
  const rows = () => t.run((ctx) => ctx.db.query("fixtures").collect());
  const says = async () =>
    (await rows()).map((r) => `${r.key} ${r.status} ${r.score?.join() ?? "-"}`);
  return { t, rows, says };
}

test("a match's short row follows it, and is left alone while only its games change", async () => {
  const { t, rows, says } = await store();
  const put = (...matches: ReturnType<typeof match>[]) =>
    t.mutation(internal.ingest.put, { matches });
  await put(match("a", NOW, "scheduled"), match("old", NOW - KEPT - DAY, "finished"));
  expect(await says()).toEqual(["a scheduled -"]);

  await put(match("a", NOW, "live"));
  await t.run(async (ctx) => {
    // Marked, so that a row written again for nothing is found out.
    const row = await ctx.db.query("fixtures").first();
    await ctx.db.patch("fixtures", row!._id, { stageId: "marked" });
  });
  await put(match("a", NOW, "live", ["e4", "e5"]));
  expect((await rows())[0]!.stageId).toBe("marked");

  await put(match("a", NOW, "finished", ["e4", "e5"]));
  expect(await says()).toEqual(["a finished 0,1"]);
  await t.run(async (ctx) => deleteShown(ctx, "matches", (await ctx.db.query("matches").first())!));
  expect(await says()).toEqual([]);
});

test("rows are let go once their match is long over, and filled in from the matches", async () => {
  const { t, rows, says } = await store();
  const matches = Array.from({ length: 260 }, (_, i) =>
    match(`m${i}`, NOW - (i % 30) * DAY + DAY / 2, i % 30 === 29 ? "live" : "finished"),
  );
  for (let i = 0; i < matches.length; i += 50)
    await t.mutation(internal.ingest.put, {
      matches: matches.slice(i, i + 50),
      minor: i % 100 === 0,
    });
  const kept = (await says()).sort();
  await t.run(async (ctx) => {
    for (const row of (await ctx.db.query("fixtures").collect()).slice(10))
      await ctx.db.delete("fixtures", row._id);
  });
  await t.mutation(internal.fixtures.fill, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect((await says()).sort()).toEqual(kept);

  vi.setSystemTime(NOW + 10 * DAY);
  await t.mutation(internal.fixtures.forget, {});
  const left = await rows();
  expect(left.length).toBeGreaterThan(0);
  expect(left.every((r) => r.status === "live" || r.at >= Date.now() - KEPT)).toBe(true);
});
