/// <reference types="vite/client" />
import { unpackField } from "@bearing/domain/nadeo";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { internal } from "./_generated/api";
import schema from "./schema";
// What `step` calls, loaded before the clock is the test's own: loaded on the first call, with the
// clock running on as fast as it can, hours of the test's time would pass meanwhile.
import "./ingest";

const modules = import.meta.glob("./**/*.ts");
const NOW = Date.UTC(2026, 11, 7, 12);
const DAY_S = 86_400;
const A = "2a1dd7a0-a4ce-4a1b-a4c0-a9ce0c79837e";
const B = "d7bc002e-4a75-4296-8837-f701ab755956";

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
 * Nadeo's list of Cups of the Day, the latest first: cup `i` began `i` days before now, each
 * listed once (as before crossplay). Cup 0 is still being raced.
 */
function cupAt(i: number) {
  const start = Math.floor(NOW / 1000) - i * DAY_S + (i === 0 ? -600 : 0);
  return {
    id: i,
    edition: 1,
    startDate: start - 1800,
    endDate: start + 3600,
    competition: {
      id: 50_000 + i,
      liveId: `LID-COMP-${i}`,
      name: `COTD #${i}`,
      startDate: start,
      endDate: start + 3600,
    },
    challenge: { id: 70_000 + i, name: "q", startDate: start - 1800, endDate: start - 900 },
  };
}

function nadeo(cups: number, asked: string[], refuse = false) {
  return vi.fn(async (input: string) => {
    asked.push(input);
    const url = new URL(input);
    const path = url.pathname;
    if (path.startsWith("/v2/authentication/token/"))
      return Response.json({
        accessToken: jwt(Date.now() + 3_600_000),
        refreshToken: jwt(Date.now() + 86_400_000),
      });
    if (refuse) return new Response("", { status: 403 });
    if (path === "/api/cups-of-the-day") {
      if (url.searchParams.get("type") !== "cotd") return Response.json({ COTDs: [] });
      const offset = Number(url.searchParams.get("offset"));
      const length = Number(url.searchParams.get("length"));
      const list = [];
      for (let i = offset; i < Math.min(cups, offset + length); i++) list.push(cupAt(i));
      return Response.json({ COTDs: list });
    }
    let m = /^\/api\/competitions\/(\d+)\/rounds$/.exec(path);
    if (m) {
      const i = Number(m[1]) - 50_000;
      return Response.json([
        {
          id: 10_000 + i,
          position: 0,
          name: "r",
          startDate: 0,
          endDate: 0,
          qualifierChallengeId: 70_000 + i,
        },
      ]);
    }
    m = /^\/api\/rounds\/(\d+)\/matches$/.exec(path);
    if (m) {
      const i = Number(m[1]) - 10_000;
      // Cup 3 had no Division 1.
      if (i === 3) return Response.json({ matches: [] });
      return Response.json({
        matches: [
          { id: 30_000 + i, name: "d1", clubMatchLiveId: "x", position: 0, isCompleted: true },
        ],
      });
    }
    if (/^\/api\/matches\/\d+\/results$/.test(path))
      return Response.json({
        matchLiveId: "x",
        results: [
          { participant: B, rank: 1, score: 9 },
          { participant: A, rank: 2, score: 8 },
        ],
      });
    if (/^\/api\/challenges\/\d+\/leaderboard$/.test(path))
      return Response.json({
        challengeId: 1,
        cardinal: 900,
        results: [
          { player: A, rank: 1, score: 50_000 },
          { player: B, rank: 2, score: 50_100 },
        ],
      });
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

const races = (t: Awaited<ReturnType<typeof live>>) =>
  t.run(async (ctx) => await ctx.db.query("races").collect());

describe("Trackmania's cups since 2020, for the rating", () => {
  test("without the account nothing is asked", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const asked: string[] = [];
    vi.stubGlobal("fetch", nadeo(200, asked));
    const t = await live();
    await settle(t.action(internal.nadeoHistory.step, {}));
    expect(asked).toEqual([]);
  });

  test("every cup that is over is kept once, within the budget of each run, back to the list's end", async () => {
    account();
    const asked: string[] = [];
    vi.stubGlobal("fetch", nadeo(200, asked));
    const t = await live();
    const counts: number[] = [];
    for (let run = 0; run < 6; run++) {
      const before = asked.length;
      await settle(t.action(internal.nadeoHistory.step, {}));
      counts.push(asked.length - before);
    }
    // At most 300 requests a run, the sign-in included; then only the latest pages.
    expect(Math.max(...counts)).toBeLessThanOrEqual(300);
    expect(counts.at(-1)).toBeLessThanOrEqual(3);

    const rows = await races(t);
    const keys = rows.map((r) => r.key).sort();
    // Cups 1 to 199; cup 0 is being raced.
    expect(keys).toHaveLength(199);
    expect(new Set(keys).size).toBe(199);
    expect(keys).not.toContain("nadeo-50000");
    const one = rows.find((r) => r.key === "nadeo-50001")!;
    expect(one).toMatchObject({ type: "cotd", edition: 1, entrants: 900 });
    expect(unpackField(one.field)).toEqual([
      { driver: A, time: 50_000, place: 2 },
      { driver: B, time: 50_100, place: 1 },
    ]);
    // A cup without a Division 1 is kept empty, so it is not asked for again.
    expect(rows.find((r) => r.key === "nadeo-50003")!.field).toBe("");

    const status = await t.query(internal.nadeoHistory.status, {});
    expect(status).toMatchObject({ cotd: "done", cotw: "done", stored: 199 });
    // No cup was read twice.
    const reads = asked.filter((u) => u.includes("/rounds"));
    expect(reads.length).toBe(new Set(reads).size);
  });

  test("a no from Nadeo stops the run and the next ones for six hours", async () => {
    account();
    const asked: string[] = [];
    vi.stubGlobal("fetch", nadeo(80, asked, true));
    const t = await live();
    await settle(t.action(internal.nadeoHistory.step, {}));
    const status = await t.query(internal.nadeoHistory.status, {});
    expect(status.pausedUntil).toBeDefined();
    const before = asked.length;
    await settle(t.action(internal.nadeoHistory.step, {}));
    expect(asked.length).toBe(before);
    expect(await races(t)).toHaveLength(0);
  });

  test("paused by its switch", async () => {
    account();
    vi.stubEnv("KIMING_TM_HISTORY", "off");
    const asked: string[] = [];
    vi.stubGlobal("fetch", nadeo(200, asked));
    const t = await live();
    await settle(t.action(internal.nadeoHistory.step, {}));
    expect(asked).toEqual([]);
  });
});
