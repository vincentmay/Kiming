/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import fixture from "../../../packages/domain/tests/fixtures/nadeo-cup.json" with { type: "json" };
import { internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
/** Some hours after the fixture's Cup of the Day ended. */
const NOW = Date.UTC(2026, 10, 28, 23);
const AGENT = "Kiming esports schedule / https://kiming.vincentmay.com";

/** A store on real data, as the jobs that read the sources need. */
async function live() {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: NOW, generation: 1, loading: false });
  });
  return t;
}

/** Run an action whose requests wait a second apart, with the clock moved on for it. */
async function settle<T>(run: Promise<T>): Promise<T> {
  let done = false;
  void run.finally(() => (done = true)).catch(() => undefined);
  while (!done) await vi.advanceTimersByTimeAsync(1000);
  return run;
}

/** A token as Nadeo hands one out: a JWT whose payload says when it expires. */
function jwt(exp: number): string {
  const part = btoa(JSON.stringify({ exp: Math.floor(exp / 1000), aud: "NadeoLiveServices" }));
  return `e30.${part.replace(/=+$/, "")}.sig`;
}

interface Asked {
  url: string;
  agent: string | null;
  auth: string | null;
}

/** Nadeo's services as the fixture (hand-made, in the documented shapes) has them. */
function nadeo(asked: Asked[], results: () => unknown = () => fixture.results) {
  return vi.fn(async (input: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    asked.push({
      url: input,
      agent: headers.get("User-Agent"),
      auth: headers.get("Authorization"),
    });
    const url = new URL(input);
    const path = url.pathname;
    const now = Date.now();
    if (path.startsWith("/v2/authentication/token/"))
      return Response.json({
        accessToken: jwt(now + 3_600_000),
        refreshToken: jwt(now + 86_400_000),
      });
    if (path === "/api/cups-of-the-day")
      return Response.json(url.searchParams.get("type") === "cotd" ? fixture.cups : { COTDs: [] });
    if (path === "/api/competitions/41890/rounds") return Response.json(fixture.rounds);
    if (path === "/api/rounds/90781/matches") return Response.json(fixture.matches);
    if (path === "/api/matches/LID-MTCH-x1accvkawhlput1")
      return Response.json({ id: 1, publicConfig: { maps: ["Ab12Cd34"] } });
    if (path === "/api/token/map/Ab12Cd34") return Response.json({ name: "$o$f80Lunar Spillway" });
    if (path === "/api/matches/384490/results") return Response.json(results());
    if (path === "/api/challenges/19095/leaderboard") return Response.json(fixture.qualifier);
    return new Response("", { status: 404 });
  });
}

const cupRequests = (asked: Asked[]) =>
  asked.filter(
    (a) =>
      !a.url.includes("/cups-of-the-day") &&
      !a.url.includes("/authentication/") &&
      !a.url.startsWith("https://trackmania.io/"),
  );

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function account() {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubEnv("NADEO_LOGIN", "kiming-test");
  vi.stubEnv("NADEO_PASSWORD", "not-a-real-password");
}

describe("Trackmania's cups from Nadeo", () => {
  test("without the account nothing is asked", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const asked: Asked[] = [];
    vi.stubGlobal("fetch", nadeo(asked));
    const t = await live();
    await settle(t.action(internal.nadeo.sync, {}));
    expect(asked).toEqual([]);
  });

  test("a cup that is over is read once, one request at a time, with Kiming's name on each", async () => {
    account();
    const asked: Asked[] = [];
    vi.stubGlobal("fetch", nadeo(asked));
    const t = await live();
    await settle(t.action(internal.nadeo.sync, {}));
    expect(asked.every((a) => a.agent === AGENT)).toBe(true);
    expect(
      asked.filter((a) => a.url.includes("meet.")).every((a) => a.auth?.startsWith("nadeo_v1 t=")),
    ).toBe(true);
    // The round, Division 1, the track (two), its results and the qualifier.
    expect(cupRequests(asked)).toHaveLength(6);

    const [events, matches, players, note] = await t.run(async (ctx) => [
      await ctx.db.query("tournaments").collect(),
      await ctx.db.query("matches").collect(),
      await ctx.db.query("competitors").collect(),
      await ctx.db
        .query("digests")
        .withIndex("by_key", (q) => q.eq("key", "nadeo:cup:41890"))
        .unique(),
    ]);
    expect(events.map((e) => [e.key, e.minor])).toEqual([["nadeo-41890", undefined]]);
    expect(
      matches
        .map((m) => [m.key, m.doc.status, m.doc.games[0]!.label])
        .sort((a, b) => a[0]!.localeCompare(b[0]!)),
    ).toEqual([
      ["nadeo-41890-d1", "finished", "Lunar Spillway"],
      ["nadeo-41890-q", "finished", "Lunar Spillway"],
    ]);
    expect(players).toHaveLength(6);
    expect(JSON.parse(note!.hash)).toMatchObject({ div1: 384490, done: true });
    // The session is kept apart from the cups' notes.
    const session = await t.query(internal.nadeo.session, {});
    expect(session).toContain('"refresh"');

    // An hour on, the cup is done: only the lists are asked for.
    asked.length = 0;
    vi.setSystemTime(NOW + 3_600_000);
    await settle(t.action(internal.nadeo.sync, {}));
    expect(cupRequests(asked)).toEqual([]);
    expect(asked.filter((a) => a.url.includes("/cups-of-the-day"))).toHaveLength(2);
  });

  test("thousands of drivers' country notes do not stop the cups being read", async () => {
    account();
    const asked: Asked[] = [];
    vi.stubGlobal("fetch", nadeo(asked));
    const t = await live();
    await t.run(async (ctx) => {
      for (let i = 0; i < 1100; i++)
        await ctx.db.insert("digests", { key: `nadeo:tmio:nadeo-driver-${i}`, hash: "-" });
    });
    await settle(t.action(internal.nadeo.sync, {}));
    expect(cupRequests(asked)).toHaveLength(6);
    const note = await t.run(
      async (ctx) =>
        await ctx.db
          .query("digests")
          .withIndex("by_key", (q) => q.eq("key", "nadeo:cup:41890"))
          .unique(),
    );
    expect(JSON.parse(note!.hash)).toMatchObject({ done: true });
  });

  test("a cup read again with nothing new writes nothing", async () => {
    account();
    const asked: Asked[] = [];
    vi.stubGlobal("fetch", nadeo(asked));
    const t = await live();
    await settle(t.action(internal.nadeo.sync, {}));
    // Change the stored copy behind the job's back: a write would put it right again.
    const marked = await t.run(async (ctx) => {
      const row = await ctx.db
        .query("matches")
        .withIndex("by_key", (q) => q.eq("key", "nadeo-41890-d1"))
        .unique();
      await ctx.db.patch("matches", row!._id, {
        doc: { ...row!.doc, games: [{ ...row!.doc.games[0]!, label: "marked" }] },
      });
      const event = await ctx.db
        .query("tournaments")
        .withIndex("by_key", (q) => q.eq("key", "nadeo-41890"))
        .unique();
      return event!._creationTime;
    });
    await t.mutation(internal.nadeo.forget, { competition: 41890 });
    asked.length = 0;
    await settle(t.action(internal.nadeo.sync, {}));
    // Read whole again, as its note was forgotten.
    expect(cupRequests(asked).map((a) => new URL(a.url).pathname)).toEqual([
      "/api/competitions/41890/rounds",
      "/api/rounds/90781/matches",
      "/api/matches/LID-MTCH-x1accvkawhlput1",
      "/api/token/map/Ab12Cd34",
      "/api/matches/384490/results",
      "/api/challenges/19095/leaderboard",
    ]);
    const [match, event] = await t.run(async (ctx) => [
      await ctx.db
        .query("matches")
        .withIndex("by_key", (q) => q.eq("key", "nadeo-41890-d1"))
        .unique(),
      await ctx.db
        .query("tournaments")
        .withIndex("by_key", (q) => q.eq("key", "nadeo-41890"))
        .unique(),
    ]);
    // The same answers, the same fingerprints: nothing was handed to the store.
    expect(match!.doc.games[0]!.label).toBe("marked");
    expect(event!._creationTime).toBe(marked);
  });

  test("while Division 1 is raced it is looked at every five minutes, one request each", async () => {
    account();
    // Twenty minutes into the knockout: two are out.
    vi.setSystemTime(Date.UTC(2026, 10, 28, 18, 40));
    let results: unknown = {
      ...fixture.results,
      results: fixture.results.results.map((r) => ({ ...r, rank: r.rank >= 5 ? r.rank : null })),
    };
    const asked: Asked[] = [];
    vi.stubGlobal(
      "fetch",
      nadeo(asked, () => results),
    );
    const t = await live();
    await settle(t.action(internal.nadeo.sync, {}));
    const d1 = () =>
      t.run(async (ctx) => {
        const row = await ctx.db
          .query("matches")
          .withIndex("by_key", (q) => q.eq("key", "nadeo-41890-d1"))
          .unique();
        return row!;
      });
    expect((await d1()).live).toBe(true);
    expect((await d1()).doc.ranking).toEqual([5, 3]);

    // The minute's tick asks for a look on the fifth minute only.
    const looks = () =>
      t.run(async (ctx) =>
        (await ctx.db.system.query("_scheduled_functions").collect()).filter(
          (f) => f.name.includes("nadeo") && f.name.includes("refresh"),
        ),
      );
    vi.setSystemTime(Date.UTC(2026, 10, 28, 18, 41));
    await t.mutation(internal.ingest.tick, {});
    expect(await looks()).toHaveLength(0);
    vi.setSystemTime(Date.UTC(2026, 10, 28, 18, 45));
    await t.mutation(internal.ingest.tick, {});
    expect(await looks()).toHaveLength(1);
    // Run here by hand instead, so that its requests can be counted.
    const booked = await looks();
    await t.run(async (ctx) => {
      for (const f of booked) await ctx.scheduler.cancel(f._id);
    });

    // The look: one request, and the knockout is over.
    results = fixture.results;
    asked.length = 0;
    await settle(t.action(internal.nadeo.refresh, { live: ["nadeo-41890-d1"] }));
    // (Once it is over the whole cup is read again, by the sync the look books: its requests
    // may follow.)
    expect(new URL(cupRequests(asked)[0]!.url).pathname).toBe("/api/matches/384490/results");
    const done = await d1();
    expect(done.live).toBe(false);
    expect(done.doc.status).toBe("finished");
    expect(done.doc.ranking).toEqual([2, 0, 4, 1, 5, 3]);
  });

  test("a division read before everyone was placed is read again until they are", async () => {
    account();
    // Hours after the end, Nadeo's results still leave the two best without a place.
    let results: unknown = {
      ...fixture.results,
      results: fixture.results.results.map((r) => ({ ...r, rank: r.rank > 2 ? r.rank : null })),
    };
    const asked: Asked[] = [];
    vi.stubGlobal(
      "fetch",
      nadeo(asked, () => results),
    );
    const t = await live();
    const state = () =>
      t.run(async (ctx) => {
        const row = await ctx.db
          .query("matches")
          .withIndex("by_key", (q) => q.eq("key", "nadeo-41890-d1"))
          .unique();
        const note = await ctx.db
          .query("digests")
          .withIndex("by_key", (q) => q.eq("key", "nadeo:cup:41890"))
          .unique();
        return { doc: row!.doc, done: JSON.parse(note!.hash).done as boolean | undefined };
      });
    await settle(t.action(internal.nadeo.sync, {}));
    const first = await state();
    // Over by now, but with only the places known: no winner, and not done with.
    expect(first.doc.status).toBe("finished");
    expect(first.doc.ranking).toHaveLength(first.doc.sides.length - 2);
    expect(first.done).toBeFalsy();

    // The next hour, the last two are placed.
    vi.setSystemTime(NOW + 3_600_000);
    results = fixture.results;
    asked.length = 0;
    await settle(t.action(internal.nadeo.sync, {}));
    expect(cupRequests(asked).map((a) => new URL(a.url).pathname)).toContain(
      "/api/matches/384490/results",
    );
    const second = await state();
    expect(second.doc.ranking).toEqual([2, 0, 4, 1, 5, 3]);
    expect(second.done).toBe(true);

    // Done with: not asked about again.
    vi.setSystemTime(NOW + 2 * 3_600_000);
    asked.length = 0;
    await settle(t.action(internal.nadeo.sync, {}));
    expect(cupRequests(asked).filter((a) => a.url.includes("384490"))).toEqual([]);
  });

  test("the probe asks three times at most and writes nothing", async () => {
    account();
    const asked: Asked[] = [];
    vi.stubGlobal("fetch", nadeo(asked));
    const t = await live();
    const before = await t.run(async (ctx) => (await ctx.db.query("digests").collect()).length);
    const seen = await settle(t.action(internal.nadeo.probe, {}));
    expect(seen).toMatchObject({ ok: true, cup: { id: 41890, edition: 1 } });
    expect(asked.length).toBeLessThanOrEqual(3);
    const after = await t.run(async (ctx) => (await ctx.db.query("digests").collect()).length);
    expect(after).toBe(before);
  });
});
