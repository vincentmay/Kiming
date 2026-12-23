/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import { KEEP_DAYS, LIMITS, NEW_PER_HOUR, REPORTS_PER_HOUR, hashOf, scrub } from "./clientErrors";
import schema from "./schema";
import { DAY } from "@bearing/domain/days";

const modules = import.meta.glob("./**/*.ts");

const crash = {
  kind: "error",
  message: "Cannot read properties of undefined (reading 'tournamentId')",
  frame: "/static/index-abc.js:1:2345",
  release: "2026-11-30T10:00:00.000Z",
  path: "/team/cs2-vitality",
  agent: "Safari 18 iOS",
} as const;

const AT = Date.parse("2026-11-30T12:00:00Z");

afterEach(() => {
  vi.useRealTimers();
});

async function rows(t: ReturnType<typeof convexTest>) {
  return t.run((ctx) => ctx.db.query("clientErrors").collect());
}

describe("the app's errors", () => {
  test("the same error, in the same build, is one row counted", async () => {
    vi.useFakeTimers({ now: AT });
    const t = convexTest(schema, modules);
    await t.mutation(api.clientErrors.report, crash);
    vi.setSystemTime(AT + 60_000);
    await t.mutation(api.clientErrors.report, { ...crash, path: "/", agent: "Chrome 131 Android" });
    const [row, ...more] = await rows(t);
    expect(more).toEqual([]);
    expect(row).toMatchObject({
      count: 2,
      firstSeen: AT,
      lastSeen: AT + 60_000,
      path: "/",
      agent: "Chrome 131 Android",
    });
  });

  test("another message, another place or another build is another error", async () => {
    vi.useFakeTimers({ now: AT });
    const t = convexTest(schema, modules);
    await t.mutation(api.clientErrors.report, crash);
    await t.mutation(api.clientErrors.report, { ...crash, message: "Something else" });
    await t.mutation(api.clientErrors.report, { ...crash, frame: "/static/index-abc.js:9:1" });
    await t.mutation(api.clientErrors.report, { ...crash, release: "2026-12-01T09:00:00.000Z" });
    expect((await rows(t)).map((r) => r.count)).toEqual([1, 1, 1, 1]);
    expect(new Set((await rows(t)).map((r) => r.key)).size).toBe(4);
  });

  test("the key is the hash of message, frame and release, the same on every run", () => {
    expect(hashOf("a\nb\nc")).toBe(hashOf("a\nb\nc"));
    expect(hashOf("a\nb\nc")).not.toBe(hashOf("a\nb\nd"));
    expect(hashOf("")).toMatch(/^[0-9a-f]{14}$/);
  });

  test("an hour takes only so many new errors, and the known ones are still counted", async () => {
    vi.useFakeTimers({ now: AT });
    const t = convexTest(schema, modules);
    for (let i = 0; i < NEW_PER_HOUR + 5; i++)
      await t.mutation(api.clientErrors.report, { ...crash, message: `Error number ${i}` });
    expect(await rows(t)).toHaveLength(NEW_PER_HOUR);
    await t.mutation(api.clientErrors.report, { ...crash, message: "Error number 0" });
    const first = (await rows(t)).find((r) => r.message === "Error number 0");
    expect(first?.count).toBe(2);
    // The next hour takes new ones again.
    vi.setSystemTime(AT + 3_600_000);
    await t.mutation(api.clientErrors.report, { ...crash, message: "A new hour" });
    expect(await rows(t)).toHaveLength(NEW_PER_HOUR + 1);
  });

  test("past the reports an hour takes, nothing is written at all", async () => {
    vi.useFakeTimers({ now: AT });
    const t = convexTest(schema, modules);
    for (let i = 0; i < REPORTS_PER_HOUR + 10; i++)
      await t.mutation(api.clientErrors.report, crash);
    const [row] = await rows(t);
    expect(row?.count).toBe(REPORTS_PER_HOUR);
    const hours = await t.run((ctx) => ctx.db.query("clientErrorHours").collect());
    expect(hours).toMatchObject([{ reports: REPORTS_PER_HOUR, added: 1 }]);
  });

  test("what is kept is cut to length and says nothing about anyone", async () => {
    vi.useFakeTimers({ now: AT });
    const t = convexTest(schema, modules);
    await t.mutation(api.clientErrors.report, {
      ...crash,
      message: `Failed for ada@example.com at https://kiming.test/x?token=secret ${"x".repeat(900)}`,
      path: "/compare?a=one&b=two",
      agent: "y".repeat(500),
    });
    const [row] = await rows(t);
    expect(row?.message).not.toContain("ada@example.com");
    expect(row?.message).not.toContain("secret");
    expect(row?.message.length).toBe(LIMITS.message);
    expect(row?.path).toBe("/compare");
    expect(row?.agent.length).toBe(LIMITS.agent);
    expect(scrub("order 12345678 failed", 100)).toBe("order <number> failed");
  });

  test("errors not seen for thirty days are let go, and the hours past with them", async () => {
    vi.useFakeTimers({ now: AT });
    const t = convexTest(schema, modules);
    await t.mutation(api.clientErrors.report, crash);
    vi.setSystemTime(AT + 10 * DAY);
    await t.mutation(api.clientErrors.report, { ...crash, message: "Seen later" });
    vi.setSystemTime(AT + (KEEP_DAYS + 1) * DAY);
    await t.mutation(internal.clientErrors.prune, {});
    expect((await rows(t)).map((r) => r.message)).toEqual(["Seen later"]);
    expect(await t.run((ctx) => ctx.db.query("clientErrorHours").collect())).toEqual([]);
  });

  test("they are read newest first", async () => {
    vi.useFakeTimers({ now: AT });
    const t = convexTest(schema, modules);
    await t.mutation(api.clientErrors.report, crash);
    vi.setSystemTime(AT + 1000);
    await t.mutation(api.clientErrors.report, { ...crash, message: "Newer" });
    const read = await t.query(internal.clientErrors.recent, {});
    expect(read.map((r) => r.message)).toEqual(["Newer", crash.message]);
    expect(read[0]?.lastSeen).toBe(new Date(AT + 1000).toISOString());
  });
});
