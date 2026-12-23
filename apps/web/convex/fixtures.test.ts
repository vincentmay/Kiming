/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, expect, test, vi } from "vite-plus/test";
import { internal } from "./_generated/api";
import { deleteShown } from "./lib/store/changes";
import { KEPT } from "./lib/store/fixtures";
import schema from "./schema";
import { DAY } from "@bearing/domain/days";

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
  second: string | null = "t1",
) => ({
  id,
  tournamentId: "e0",
  stageId: "s",
  roundId: "",
  scheduledAt: new Date(at).toISOString(),
  bestOf: 1,
  status,
  sides: [{ competitorId: "t0" }, { competitorId: second }],
  games: [{ status, label: "Board 1", moves, ...(status === "finished" && { winner: 1 }) }],
});

const event = (id: string, end: string, name = id) => ({
  id,
  discipline: "chess" as const,
  name,
  short: id,
  tier: "S" as const,
  organizer: "",
  location: null,
  start: end,
  end,
  participantIds: [],
  stages: [],
  provenance: { source: "test", checkedAt: "2026-11-28T00:00:00Z" },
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
  /** Who is said to be in which match, and what the short rows of the matches say of it. */
  const seats = async () =>
    (await t.run((ctx) => ctx.db.query("fixtureSides").collect()))
      .map((r) => `${r.key} ${r.at} ${r.competitorId}`)
      .sort();
  const due = async () =>
    (await rows())
      .flatMap((r) => r.sides.map((s) => s.competitorId && `${r.key} ${r.at} ${s.competitorId}`))
      .filter((s) => s !== null)
      .sort();
  return { t, rows, says, seats, due };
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

test("who is in a match follows its sides and its time", async () => {
  const { t, seats } = await store();
  const put = (m: ReturnType<typeof match>) => t.mutation(internal.ingest.put, { matches: [m] });
  await put(match("a", NOW, "scheduled", [], null));
  expect(await seats()).toEqual([`a ${NOW} t0`]);
  await put(match("a", NOW, "scheduled", [], "t2"));
  expect(await seats()).toEqual([`a ${NOW} t0`, `a ${NOW} t2`]);
  await put(match("a", NOW + DAY, "scheduled", [], "t3"));
  expect(await seats()).toEqual([`a ${NOW + DAY} t0`, `a ${NOW + DAY} t3`]);
  await t.run(async (ctx) => deleteShown(ctx, "matches", (await ctx.db.query("matches").first())!));
  expect(await seats()).toEqual([]);
});

test("an event's short row follows it until it is long over", async () => {
  const { t } = await store();
  const says = () =>
    t.run(async (ctx) =>
      (await ctx.db.query("eventFacts").collect()).map((r) => `${r.end} ${r.facts.name}`),
    );
  const put = (tournament: ReturnType<typeof event>) =>
    t.mutation(internal.ingest.put, { tournament });
  await put(event("now", "2026-11-30"));
  await put(event("old", "2026-10-30"));
  expect(await says()).toEqual(["2026-11-30 now"]);
  await put(event("now", "2026-12-01", "Later"));
  expect(await says()).toEqual(["2026-12-01 Later"]);
  vi.setSystemTime(NOW + 30 * DAY);
  await t.mutation(internal.fixtures.forget, {});
  expect(await says()).toEqual([]);
});

test("rows are let go once their match is long over, and filled in where they are missing", async () => {
  const { t, rows, seats, due } = await store();
  const matches = Array.from({ length: 260 }, (_, i) =>
    match(`m${i}`, NOW - (i % 30) * DAY + DAY / 2, i % 30 === 29 ? "live" : "finished"),
  );
  for (let i = 0; i < matches.length; i += 50)
    await t.mutation(internal.ingest.put, {
      matches: matches.slice(i, i + 50),
      minor: i % 100 === 0,
    });
  const kept = await seats();
  expect(kept).toEqual(await due());
  await t.run(async (ctx) => {
    for (const row of (await ctx.db.query("fixtureSides").collect()).slice(10))
      await ctx.db.delete("fixtureSides", row._id);
  });
  await t.mutation(internal.fixtures.fill, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await seats()).toEqual(kept);

  vi.setSystemTime(NOW + 10 * DAY);
  await t.mutation(internal.fixtures.forget, {});
  const left = await rows();
  expect(left.length).toBeGreaterThan(0);
  expect(left.every((r) => r.status === "live" || r.at >= Date.now() - KEPT)).toBe(true);
  expect(await seats()).toEqual(await due());
});
