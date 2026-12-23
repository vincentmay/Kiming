/// <reference types="vite/client" />
import type { Match } from "@bearing/domain";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { internal } from "./_generated/api";
import { insertShown } from "./lib/store/changes";
import schema from "./schema";

/**
 * The live sources are asked every half minute only while someone is looking, or an alert waits
 * on a match; otherwise every fifth minute. Asked every half minute around the clock, a day with
 * nobody looking read more than Convex's free plan allows in a month (8 December 2026).
 */

const modules = import.meta.glob("./**/*.ts");
/** A fifth minute, and the minute before it. The store's clock only goes forward. */
const FIFTH = Date.parse("2026-12-08T20:05:00Z");
const OTHER = FIFTH - 60_000;
const BEGIN = FIFTH - 10 * 60_000;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const series: Match = {
  id: "ps-match-1",
  tournamentId: "ps-tour",
  stageId: "groups",
  roundId: "ps-round",
  scheduledAt: "2026-12-08T19:30:00Z",
  bestOf: 3,
  status: "live",
  sides: [{ competitorId: "ps-team-1" }, { competitorId: "ps-team-2" }],
  games: [{ label: "Map 1", status: "live", firstSide: 0 }],
};

/** A store on real data with a series under way. */
async function underWay() {
  // Before the store is made: it reads the clock it is made with.
  vi.useFakeTimers();
  vi.setSystemTime(BEGIN);
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: 0, generation: 1, loading: false });
    await insertShown(ctx, "matches", {
      key: series.id,
      live: true,
      at: Date.parse(series.scheduledAt),
      doc: series,
    });
  });
  return t;
}

/** When the minute's job asked PandaScore to look, in milliseconds from now. */
async function looks(t: Awaited<ReturnType<typeof underWay>>, at: number) {
  vi.setSystemTime(at);
  await t.mutation(internal.ingest.tick, {});
  const booked = await t.run(async (ctx) => ctx.db.system.query("_scheduled_functions").collect());
  await t.run(async (ctx) => {
    for (const f of booked) await ctx.scheduler.cancel(f._id);
  });
  return booked
    .filter((f) => f.state.kind === "pending")
    .filter((f) => f.name.includes("pandascore") && f.name.includes("refresh"))
    .map((f) => f.scheduledTime - at)
    .sort((a, b) => a - b);
}

describe("the live sources' pace", () => {
  test("with nobody looking, every fifth minute, once", async () => {
    const t = await underWay();
    expect(await looks(t, OTHER)).toEqual([]);
    expect(await looks(t, FIFTH)).toEqual([0]);
  });

  test("while someone has looked lately, every half minute", async () => {
    const t = await underWay();
    vi.setSystemTime(FIFTH - 9 * 60_000);
    await t.mutation(internal.viewers.seen, {});
    expect(await looks(t, OTHER)).toEqual([0, 30_000]);
    // Ten minutes after the last sign the pace rests again.
    expect(await looks(t, FIFTH + 60_000)).toEqual([]);
  });

  /** A match an alert waits on, as `alerts.check` marks it, and whether a phone can be told. */
  async function awaited(t: Awaited<ReturnType<typeof underWay>>, next: number, phone: boolean) {
    vi.stubEnv("KIMING_VAPID_PUBLIC_KEY", "public");
    vi.stubEnv("KIMING_VAPID_PRIVATE_KEY", "private");
    await t.run(async (ctx) => {
      await ctx.db.insert("alertMatches", {
        key: series.id,
        at: Date.parse(series.scheduledAt),
        soon: true,
        live: true,
        result: false,
        next,
      });
      if (phone)
        await ctx.db.insert("devices", {
          user: "ada",
          endpoint: "https://push.example/ada",
          p256dh: "key",
          auth: "auth",
          createdAt: 0,
        });
    });
  }

  test("while an alert waits on a match, every half minute", async () => {
    const t = await underWay();
    await awaited(t, BEGIN, true);
    expect(await looks(t, OTHER)).toEqual([0, 30_000]);
  });

  test("not for a mark nothing tends any more", async () => {
    // No phone to tell: alerts.check leaves the mark as it is.
    const t = await underWay();
    await awaited(t, BEGIN, false);
    expect(await looks(t, OTHER)).toEqual([]);
    // A phone, but a mark long past the time any alert would still be sent.
    const old = await underWay();
    await awaited(old, BEGIN - 13 * 60 * 60_000, true);
    expect(await looks(old, OTHER)).toEqual([]);
  });
});

describe("a sign that someone is looking", () => {
  test("comes from /here, and is written at most once a minute", async () => {
    const t = await underWay();
    vi.setSystemTime(FIFTH);
    const response = await t.fetch("/here", { method: "POST" });
    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    const at = () =>
      t.run(async (ctx) => (await ctx.db.query("viewers").collect()).map((r) => r.at));
    expect(await at()).toEqual([FIFTH]);
    vi.setSystemTime(FIFTH + 30_000);
    await t.mutation(internal.viewers.seen, {});
    expect(await at()).toEqual([FIFTH]);
    vi.setSystemTime(FIFTH + 90_000);
    await t.mutation(internal.viewers.seen, {});
    expect(await at()).toEqual([FIFTH + 90_000]);
  });
});
