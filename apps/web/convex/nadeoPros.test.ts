/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
/** A week after the OverDrive Major of 2026-11-21 ended. */
const NOW = Date.UTC(2026, 10, 29, 12);
const AGENT = "Kiming esports schedule / https://kiming.vincentmay.com";

const A = "34c6cbff-c169-4f75-9998-2c73b8ee3673";
const B = "05477e79-25fd-48c2-84c7-e1621aa46517";
const C = "8bca7c81-86b9-4cc6-a99c-8be6bd87e51c";

async function live() {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: NOW, generation: 1, loading: false });
  });
  return t;
}

async function settle<T>(run: Promise<T>): Promise<T> {
  let done = false;
  void run.finally(() => (done = true)).catch(() => undefined);
  while (!done) await vi.advanceTimersByTimeAsync(1000);
  return run;
}

function jwt(exp: number): string {
  const part = btoa(JSON.stringify({ exp: Math.floor(exp / 1000), aud: "NadeoLiveServices" }));
  return `e30.${part.replace(/=+$/, "")}.sig`;
}

/**
 * trackmania.io and Nadeo's services, in the shapes trackmania.io showed for the OverDrive
 * Major on 2026-11-29 (cut down by hand): one round of two matches, one of them read.
 */
function services(asked: string[]) {
  return vi.fn(async (input: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    if (headers.get("User-Agent") !== AGENT) return new Response("", { status: 403 });
    asked.push(input);
    const url = new URL(input);
    const path = url.pathname;
    const now = Date.now();
    if (url.host === "trackmania.io") {
      if (path === "/api/competitions/0")
        return Response.json({
          page: 0,
          page_max: 100,
          competitions: [
            { id: 1209134, competitionid: 46796, clubid: 129512, name: "OverDrive 2026 Major" },
            { id: 1, competitionid: 999, clubid: 110, name: "Baltic Weekly #2" },
          ],
        });
      if (path === `/api/player/${C}`)
        return Response.json({
          accountid: C,
          displayname: "Walegen.F",
          trophies: {
            zone: {
              name: "Nord",
              parent: {
                name: "France",
                flag: "FRA",
                parent: { name: "Europe", parent: { name: "World" } },
              },
            },
          },
        });
      return new Response("", { status: 404 });
    }
    if (path.startsWith("/v2/authentication/token/"))
      return Response.json({
        accessToken: jwt(now + 3_600_000),
        refreshToken: jwt(now + 86_400_000),
      });
    if (path === "/api/cups-of-the-day") return Response.json({ COTDs: [] });
    if (path === "/api/competitions/46796")
      return Response.json({
        id: 46796,
        liveId: "LID-COMP-p5pmspt4ypembpy",
        name: "OverDrive 2026 Major",
        description: "OverDrive League 2026 Major",
        participantType: "TEAM",
        startDate: 1795269600,
        endDate: 1795373400,
        logoUrl: "https://trackmania-prod-club-public.s3.eu-west-1.amazonaws.com/c/logo.png",
        partition: "crossplay",
      });
    if (path === "/api/competitions/46796/rounds")
      return Response.json([
        { id: 102378, position: 0, name: "Round 1", startDate: 1795269600, endDate: 1795272600 },
      ]);
    if (path === "/api/rounds/102378/matches")
      return Response.json({
        matches: [
          { id: 147272, name: "Round 1 - 1", clubMatchLiveId: "x", position: 0, isCompleted: true },
          { id: 147273, name: "Round 1 - 2", clubMatchLiveId: "y", position: 1, isCompleted: true },
        ],
      });
    if (path === "/api/matches/147272/results")
      return Response.json({
        matchLiveId: "x",
        results: [
          { participant: A, rank: 2, score: 0, zone: "World|Europe|France|Hauts-de-France" },
          { participant: B, rank: 1, score: 3, zone: "World|Europe|Germany|Sachsen" },
          { participant: C, rank: 3, score: 0 },
        ],
      });
    if (path === "/api/matches/147273/results")
      return Response.json({ matchLiveId: "y", results: [] });
    return new Response("", { status: 404 });
  });
}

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

describe("Trackmania's professional online events", () => {
  test("an event of the list is read from Nadeo once, with its drivers and their countries", async () => {
    account();
    const asked: string[] = [];
    vi.stubGlobal("fetch", services(asked));
    const t = await live();
    await settle(t.action(internal.nadeo.sync, {}));

    // The community's own competition is not asked about.
    expect(asked.some((u) => u.includes("/api/competitions/999"))).toBe(false);
    const [event, matches, drivers] = await t.run(async (ctx) => [
      await ctx.db
        .query("tournaments")
        .withIndex("by_key", (q) => q.eq("key", "nadeo-46796"))
        .unique(),
      await ctx.db.query("matches").collect(),
      await ctx.db.query("competitors").collect(),
    ]);
    expect(event?.doc).toMatchObject({ name: "OverDrive 2026 Major", tier: "A" });
    expect(event?.doc.image).toContain("trackmania-prod-club-public");
    expect(matches.map((m) => m.key)).toEqual(["nadeo-46796-m147272"]);
    const countries = Object.fromEntries(
      drivers.map((d) => [d.key, d.doc.kind === "player" ? d.doc.country : ""]),
    );
    expect(countries).toEqual({
      [`nadeo-${A}`]: "FR",
      [`nadeo-${B}`]: "DE",
      // No zone from Nadeo: trackmania.io's.
      [`nadeo-${C}`]: "FR",
    });

    // An hour on, the event is read: only trackmania.io's list is asked for again.
    asked.length = 0;
    vi.setSystemTime(NOW + 3_600_000);
    await settle(t.action(internal.nadeo.sync, {}));
    expect(asked.filter((u) => u.includes("/api/competitions/46796"))).toEqual([]);
    expect(asked.filter((u) => u.includes("trackmania.io/api/competitions/0"))).toHaveLength(1);
    expect(asked.some((u) => u.includes("/api/player/"))).toBe(false);
  });

  test("a driver's country found elsewhere outlasts the next write without one", async () => {
    account();
    const asked: string[] = [];
    vi.stubGlobal("fetch", services(asked));
    const t = await live();
    await settle(t.action(internal.nadeo.sync, {}));
    await t.mutation(internal.ingest.put, {
      competitors: [
        {
          kind: "player",
          id: `nadeo-${C}`,
          discipline: "trackmania",
          handle: "Walegen.F",
          country: "",
        },
      ],
    });
    const row = await t.run(async (ctx) =>
      ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", `nadeo-${C}`))
        .unique(),
    );
    expect(row?.doc).toMatchObject({ country: "FR", handle: "Walegen.F" });
  });
});
