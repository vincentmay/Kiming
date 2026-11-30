/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import { internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const origin = "https://example.test";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** A store with the sample in it, played forward until it rests. */
async function sampleStore() {
  const t = convexTest(schema, modules);
  await t.mutation(internal.sample.reset, {});
  await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(2400));
  return t;
}

async function rows(t: Awaited<ReturnType<typeof sampleStore>>) {
  return t.run(async (ctx) => ({
    competitors: await ctx.db.query("competitors").take(5000),
    tournaments: await ctx.db.query("tournaments").take(5000),
    matches: await ctx.db.query("matches").take(5000),
  }));
}

describe("a page written out", () => {
  test("an empty store says nothing about any page", async () => {
    const t = convexTest(schema, modules);
    expect(await t.query(internal.seo.team, { origin, id: "x" })).toEqual({ state: "loading" });
    expect(await t.query(internal.seo.base, {})).toBeNull();
  });

  test("what the store does not have is missing, and a player is not a team", async () => {
    const t = await sampleStore();
    const { competitors } = await rows(t);
    const player = competitors.find((c) => c.doc.kind === "player")!;
    expect(await t.query(internal.seo.team, { origin, id: "nobody" })).toEqual({
      state: "missing",
    });
    expect(await t.query(internal.seo.team, { origin, id: player.key })).toEqual({
      state: "missing",
    });
    expect(await t.query(internal.seo.match, { origin, id: "none" })).toEqual({ state: "missing" });
    expect(await t.query(internal.seo.ranking, { origin, id: "golf" })).toEqual({
      state: "missing",
    });
  });

  test("a team's page names its players and whose matches belong on it", async () => {
    const t = await sampleStore();
    const { competitors } = await rows(t);
    const team = competitors.find((c) => c.doc.kind === "team")!;
    const found = await t.query(internal.seo.team, { origin, id: team.key });
    if (found.state !== "ok") throw new Error(found.state);
    expect(found.page.path).toBe(`/team/${team.key}`);
    expect(found.page.html).toContain("<h1>");
    expect(found.page.html).toContain('href="/player/');
    expect(found.follow).toEqual([team.key]);
    expect(found.share?.hash).toBeTruthy();
  });

  test("a match's page links both sides and its event", async () => {
    const t = await sampleStore();
    const { matches } = await rows(t);
    const match = matches.find(
      (m) => m.doc.status === "finished" && m.doc.sides.every((s) => s.competitorId),
    )!;
    const found = await t.query(internal.seo.match, { origin, id: match.key });
    if (found.state !== "ok") throw new Error(found.state);
    expect(found.page.html).toContain(`href="/tournament/${match.doc.tournamentId}"`);
    for (const side of match.doc.sides.slice(0, 2))
      expect(found.page.html).toContain(`/${side.competitorId}"`);
    // What happened inside the games stays with the app.
    expect(JSON.stringify(found.page)).not.toContain('"rounds"');
  });

  test("every game has a ranking page, and every event a page", async () => {
    const t = await sampleStore();
    const { tournaments } = await rows(t);
    for (const { key } of tournaments.slice(0, 4)) {
      const found = await t.query(internal.seo.event, { origin, id: key });
      expect(found.state, key).toBe("ok");
    }
    const all = await t.query(internal.seo.rankings, { origin });
    expect(all.state).toBe("ok");
  });
});

describe("the sitemaps' lists", () => {
  async function listed(t: Awaited<ReturnType<typeof sampleStore>>) {
    const lists = await t.query(internal.seo.lists, {});
    const out: Record<string, string[]> = {};
    for (const { kind, count } of lists) {
      out[kind] = [];
      for (let n = 0; n < count; n++)
        out[kind].push(...((await t.query(internal.seo.shard, { kind, n })) ?? []));
    }
    return out;
  }

  test("list every team, player and event once, and the matches that are settled", async () => {
    const t = await sampleStore();
    // The sample is played at its own pinned time; by the real clock all of it is long past.
    await t.mutation(internal.seo.index, {});
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(100));
    const { competitors, tournaments, matches } = await rows(t);
    const got = await listed(t);
    const sorted = (ids: string[]) => [...ids].sort();
    expect(sorted(got.team!)).toEqual(
      sorted(competitors.filter((c) => c.doc.kind === "team").map((c) => c.key)),
    );
    expect(sorted(got.player!)).toEqual(
      sorted(competitors.filter((c) => c.doc.kind === "player").map((c) => c.key)),
    );
    expect(sorted(got.tournament!)).toEqual(sorted(tournaments.map((r) => r.key)));
    const settled = matches.filter(
      (m) =>
        !m.live &&
        m.at <= Date.now() - 14 * 24 * 60 * 60 * 1000 &&
        m.doc.status === "finished" &&
        !m.doc.withdrawn &&
        m.doc.sides.length >= 2 &&
        m.doc.sides.every((s) => s.competitorId),
    );
    expect(settled.length).toBeGreaterThan(0);
    expect(sorted(got.match!)).toEqual(sorted(settled.map((m) => m.key)));
    expect(new Set(got.match).size).toBe(got.match!.length);
  });

  test("a second run adds nothing, and a later one only what is new", async () => {
    const t = await sampleStore();
    await t.mutation(internal.seo.index, {});
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(100));
    const first = await listed(t);
    await t.mutation(internal.seo.index, {});
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(100));
    expect(await listed(t)).toEqual(first);

    // History filled in afterwards: a match played long ago that the store is given only now.
    await t.run(async (ctx) => {
      const old = (await ctx.db.query("matches").take(5000)).find((m) =>
        first.match!.includes(m.key),
      )!;
      const { _id, _creationTime, ...row } = old;
      await ctx.db.insert("matches", {
        ...row,
        key: "late-arrival",
        doc: { ...row.doc, id: "late-arrival" },
      });
    });
    await t.mutation(internal.seo.index, {});
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(100));
    const next = await listed(t);
    expect(next.match).toEqual([...first.match!, "late-arrival"]);
    expect(next.team).toEqual(first.team);
  });

  test("a round of many games at one moment is listed whole, each game once", async () => {
    const t = await sampleStore();
    await t.mutation(internal.seo.index, {});
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(100));
    const before = await listed(t);
    // More games at one moment than one step of the job reads, long enough ago to be settled.
    const at = Date.now() - 20 * 24 * 60 * 60 * 1000;
    const round = Array.from({ length: 260 }, (_, i) => `round-${String(i).padStart(3, "0")}`);
    await t.run(async (ctx) => {
      const like = (await ctx.db.query("matches").take(5000)).find((m) =>
        before.match!.includes(m.key),
      )!;
      const { _id, _creationTime, ...row } = like;
      for (const key of round)
        await ctx.db.insert("matches", {
          ...row,
          key,
          at,
          doc: { ...row.doc, id: key, scheduledAt: new Date(at).toISOString() },
        });
    });
    // As if the lists had not reached that time yet: the games are found by their time.
    await t.run(async (ctx) => {
      const state = (await ctx.db.query("digests").take(5000)).find((d) => d.key === "sitemap")!;
      const was = JSON.parse(state.hash) as { at: number; created: { matches: number } };
      await ctx.db.patch("digests", state._id, {
        hash: JSON.stringify({
          ...was,
          at: at - 1000,
          tie: Number.MAX_SAFE_INTEGER,
          created: { ...was.created, matches: Date.now() + 1000 },
        }),
      });
    });
    await t.mutation(internal.seo.index, {});
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(100));
    const after = await listed(t);
    const added = after.match!.filter((id) => id.startsWith("round-"));
    expect([...added].sort()).toEqual(round);
  });
});
