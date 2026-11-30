/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test, vi } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import { windowOf } from "./calendars";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

const ada = { subject: "ada", issuer: "https://clerk.test" };
const ben = { subject: "ben", issuer: "https://clerk.test" };

/** The content lines of a calendar file, with folded lines put back together. */
function lines(text: string): string[] {
  return text.replace(/\r\n /g, "").split("\r\n");
}

/** A store with the sample in it, played forward until it rests. */
async function sampleStore() {
  const t = convexTest(schema, modules);
  await t.mutation(internal.sample.reset, {});
  await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(2400));
  return t;
}

describe("an account's calendar", () => {
  test("nobody signed in has none and cannot make one", async () => {
    const t = convexTest(schema, modules);
    expect(await t.query(api.calendars.mine, {})).toBeNull();
    await expect(t.mutation(api.calendars.open, {})).rejects.toThrow();
    await expect(t.mutation(api.calendars.rotate, {})).rejects.toThrow();
  });

  test("is made once, kept, and is the account's own", async () => {
    const t = convexTest(schema, modules);
    const a = t.withIdentity(ada);
    expect(await a.query(api.calendars.mine, {})).toBeNull();
    const token = await a.mutation(api.calendars.open, {});
    expect(token).toMatch(/^[0-9a-f]{48}$/);
    expect(await a.mutation(api.calendars.open, {})).toBe(token);
    expect(await a.query(api.calendars.mine, {})).toBe(token);
    const other = await t.withIdentity(ben).mutation(api.calendars.open, {});
    expect(other).not.toBe(token);
    expect(await a.query(api.calendars.mine, {})).toBe(token);
  });

  test("its secret is not made from who the account is", async () => {
    // The same account in two stores gets two unrelated secrets.
    const one = await convexTest(schema, modules)
      .withIdentity(ada)
      .mutation(api.calendars.open, {});
    const two = await convexTest(schema, modules)
      .withIdentity(ada)
      .mutation(api.calendars.open, {});
    expect(one).not.toBe(two);
    // Not the account's own id, nor anything the sign-in says about it. (A shorter piece, such
    // as "ada", turns up in a random hex secret now and then by chance.)
    expect(one).not.toContain(`${ada.issuer}|${ada.subject}`);
    expect(one).toMatch(/^[0-9a-f]{32,}$/);
  });

  test("a new secret replaces the old one, which stops working at once", async () => {
    vi.useFakeTimers();
    const t = await sampleStore();
    const a = t.withIdentity(ada);
    const old = await a.mutation(api.calendars.open, {});
    expect((await t.fetch(`/ics/me/${old}.ics`)).status).toBe(200);
    const fresh = await a.mutation(api.calendars.rotate, {});
    expect(fresh).not.toBe(old);
    expect(await a.query(api.calendars.mine, {})).toBe(fresh);
    expect((await t.fetch(`/ics/me/${old}.ics`)).status).toBe(404);
    expect((await t.fetch(`/ics/me/${fresh}.ics`)).status).toBe(200);
    // Clearing the account takes the calendar with it.
    await a.mutation(api.follows.clear, {});
    expect((await t.fetch(`/ics/me/${fresh}.ics`)).status).toBe(404);
    vi.useRealTimers();
  });
});

describe("calendar files", () => {
  test("a team's holds its matches, as a calendar app reads them, and no results", async () => {
    vi.useFakeTimers();
    const t = await sampleStore();
    const team = await t.run((ctx) =>
      ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", "cs2-vitality"))
        .first(),
    );
    const name = team?.doc.kind === "team" ? team.doc.name : "";
    expect(name).not.toBe("");

    const response = await t.fetch("/ics/team/cs2-vitality.ics");
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/calendar; charset=utf-8");
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=900");
    const text = await response.text();
    expect(text.endsWith("\r\n")).toBe(true);
    const all = lines(text);
    expect(all).toContain(`X-WR-CALNAME:${name} · Kiming`);
    const summaries = all.filter((l) => l.startsWith("SUMMARY:"));
    expect(summaries.length).toBeGreaterThan(0);
    // Every entry is one of the team's, and none of them says how it went.
    for (const s of summaries) {
      expect(s).toContain(name);
      expect(s).toMatch(/ vs /);
      expect(s).not.toMatch(/\d+\s*[–:-]\s*\d+/);
    }
    // One entry per match: no UID twice.
    const uids = all.filter((l) => l.startsWith("UID:"));
    expect(new Set(uids).size).toBe(uids.length);
    vi.useRealTimers();
  });

  test("an account's holds its teams' matches and its events over their days", async () => {
    vi.useFakeTimers();
    const t = await sampleStore();
    const a = t.withIdentity(ada);
    await a.mutation(api.follows.merge, {
      follows: [
        { kind: "team", id: "cs2-vitality" },
        { kind: "tournament", id: "cs2-world-final-2026" },
      ],
    });
    const token = await a.mutation(api.calendars.open, {});
    const response = await t.fetch(`/ics/me/${token}.ics`);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, max-age=900");
    const all = lines(await response.text());
    expect(all).toContain("UID:event-cs2-world-final-2026@kiming.vincentmay.com");
    expect(all.filter((l) => l.startsWith("DTSTART;VALUE=DATE:"))).toHaveLength(1);
    expect(all.filter((l) => l.startsWith("UID:match-")).length).toBeGreaterThan(0);
    vi.useRealTimers();
  });

  test("an address that is no calendar is not found", async () => {
    const t = convexTest(schema, modules);
    expect((await t.fetch("/ics/me/not-a-secret.ics")).status).toBe(404);
    expect((await t.fetch("/ics/somewhere/cs2-vitality.ics")).status).toBe(404);
    expect((await t.fetch("/ics/team/cs2-vitality")).status).toBe(404);
  });
});

describe("the matches a calendar is made from", () => {
  test("what is still to come is never crowded out by what is over", async () => {
    const t = convexTest(schema, modules);
    const DAY = 24 * 60 * 60 * 1000;
    const day = Math.floor(Date.now() / DAY) * DAY;
    await t.run(async (ctx) => {
      const put = (key: string, at: number) =>
        ctx.db.insert("matches", {
          key,
          live: false,
          at,
          doc: {
            id: key,
            tournamentId: "event",
            stageId: "stage",
            roundId: "round",
            scheduledAt: new Date(at).toISOString(),
            bestOf: 1,
            status: at < day ? "finished" : "scheduled",
            sides: [{ competitorId: "a" }, { competitorId: "b" }],
            games: [],
          },
        });
      // Far more behind today than there is room for, and a few ahead.
      for (let i = 0; i < 40; i++) await put(`past-${i}`, day - 13 * DAY + i * 60_000);
      for (let i = 0; i < 5; i++) await put(`next-${i}`, day + DAY + i * 60_000);
    });
    const got = await t.run((ctx) => windowOf(ctx, day, 12));
    const ids = got.map((m) => m.id);
    expect(ids.filter((id) => id.startsWith("next-")).sort()).toEqual([
      "next-0",
      "next-1",
      "next-2",
      "next-3",
      "next-4",
    ]);
    // The room left goes to the latest of what is over, and the whole is in order of time.
    expect(got).toHaveLength(12);
    expect(ids).toContain("past-39");
    expect(ids).not.toContain("past-0");
    expect(got.map((m) => m.scheduledAt)).toEqual(got.map((m) => m.scheduledAt).sort());
  });
});
