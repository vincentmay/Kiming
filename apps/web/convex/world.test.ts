/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test, vi } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { DAY } from "@bearing/domain/days";

const modules = import.meta.glob("./**/*.ts");

describe("the world in the store", () => {
  test("an empty store is not ready and reads as an empty world", async () => {
    const t = convexTest(schema, modules);
    expect(await t.query(api.world.ready, {})).toBe(false);
    expect(await t.query(api.world.live, {})).toEqual([]);
    expect((await t.query(api.world.frame, {})).tournaments).toEqual([]);
  });

  // Eight games of sample load in a few seconds, and more on a busy machine.
  test("asking for it loads the sample, with a live match in every game", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    await t.mutation(api.sample.wake, {});
    // The load runs as a scheduled action; the first beats follow it.
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1000));
    expect(await t.query(api.world.ready, {})).toBe(true);
    const frame = await t.query(api.world.frame, {});
    expect(frame.clock).not.toBeNull();
    expect(frame.disciplines).toHaveLength(8);
    expect(frame.tournaments.length).toBeGreaterThan(5);
    const settled = await t.query(api.world.settled, { since: 0 });
    expect(settled.length).toBeGreaterThan(50);
    expect(settled.every((m) => m.status !== "live")).toBe(true);
    vi.useRealTimers();
  }, 20_000);

  test("it is played forward only while someone is looking, then rests", async () => {
    vi.useFakeTimers();
    // The sample plays each beat from a new random seed: the same seeds every run, so that how
    // many matches are still live at the end is the same every run too.
    let seed = 1;
    const random = vi.spyOn(Math, "random").mockImplementation(() => {
      seed = (seed * 48271) % 2147483647;
      return seed / 2147483647;
    });
    const t = convexTest(schema, modules);
    await t.mutation(api.sample.wake, {});
    // Nobody asks again: after a minute and a half the loop stops by itself, which is why
    // waiting for every scheduled function comes to an end at all.
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(2400));
    const watch = await t.run((ctx) => ctx.db.query("watch").first());
    expect(watch?.running).toBe(false);
    // In that time matches moved on: some that were live are over.
    const settled = await t.query(api.world.settled, { since: 0 });
    const live = await t.query(api.world.live, {});
    expect(settled.length + live.length).toBeGreaterThan(80);
    // Valorant, Dota 2 and Siege tell only who won a map, and a map takes a while.
    expect(live.length).toBeLessThan(10);
    random.mockRestore();
    vi.useRealTimers();
  });

  test("settled matches are read as a window of time", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    await t.mutation(internal.sample.reset, {});
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(2400));
    const all = await t.query(api.world.settled, { since: 0 });
    const from = Date.UTC(2026, 10, 15);
    const recent = await t.query(api.world.settled, { since: from });
    expect(recent.length).toBeGreaterThan(0);
    expect(recent.length).toBeLessThan(all.length);
    expect(recent.every((m) => Date.parse(m.scheduledAt) >= from)).toBe(true);
    expect(await t.query(api.world.settled, { since: from + 400 * DAY })).toEqual([]);
    vi.useRealTimers();
  });

  test("on real data the screens read recent events at once, and an older one when asked", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    await t.mutation(internal.sample.reset, {});
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(2400));
    // The sample's events, as if real: one chess event is long over, and nothing is removed.
    const old = await t.run(async (ctx) => {
      const source = await ctx.db.query("source").first();
      await ctx.db.patch("source", source!._id, { kind: "live" });
      const rows = await ctx.db.query("tournaments").take(200);
      const chess = rows.find((row) => row.doc.discipline === "chess")!;
      const doc = { ...chess.doc, start: "2025-01-01", end: "2025-01-09" };
      await ctx.db.patch("tournaments", chess._id, { end: doc.end, doc });
      return doc;
    });
    const whole = await t.query(api.world.frame, {});
    const recent = await t.query(api.world.frame, { since: "2026-01-01" });
    expect(whole.tournaments.some((x) => x.id === old.id)).toBe(true);
    expect(recent.tournaments.some((x) => x.id === old.id)).toBe(false);
    expect(recent.tournaments.length).toBe(whole.tournaments.length - 1);
    // A team or a chess player through a recent event it plays in; a player through their team.
    const sides = new Set(recent.tournaments.flatMap((x) => x.participantIds));
    const rostered = new Set(recent.stints.map((s) => s.playerId));
    expect(recent.competitors.every((c) => sides.has(c.id) || rostered.has(c.id))).toBe(true);
    expect(recent.stints.every((s) => sides.has(s.teamId) && !s.to)).toBe(true);
    const events = recent.tournaments.filter((x) => x.discipline === "chess");
    const playing = new Set(events.flatMap((x) => x.participantIds));
    expect(
      recent.competitors.filter((c) => c.discipline === "chess").every((c) => playing.has(c.id)),
    ).toBe(true);
    // The old event is read whole when a page asks for it, with everyone who played in it.
    const asked = await t.query(api.world.archive, { tournaments: [old.id], competitors: [] });
    expect(asked.tournaments.map((x) => x.id)).toEqual([old.id]);
    expect(asked.competitors.map((c) => c.id).sort()).toEqual([...old.participantIds].sort());
    vi.useRealTimers();
  });
});
