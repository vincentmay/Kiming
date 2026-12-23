/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test, vi } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import { insertShown } from "./lib/store/changes";
import { followEvent } from "./lib/store/fixtures";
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

describe("an account's calendar, as it chose", () => {
  test("starts with what most want, and its choices change what the same address returns", async () => {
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
    expect(await a.query(api.calendars.settings, {})).toEqual({
      token,
      options: { competitors: true, events: true, games: "off", results: false, reminder: 15 },
      added: false,
    });
    const read = async () => lines(await (await t.fetch(`/ics/me/${token}.ics`)).text());

    // A reminder a quarter of an hour before each match; who played, never who won.
    let all = await read();
    const matches = all.filter((l) => l.startsWith("UID:match-")).length;
    expect(matches).toBeGreaterThan(0);
    expect(all.filter((l) => l === "TRIGGER:-PT15M")).toHaveLength(matches);
    for (const s of all.filter((l) => l.startsWith("SUMMARY:")))
      expect(s).not.toMatch(/\d+\s*[–:-]\s*\d+/);

    // Results, and a reminder an hour before: the same address, the same entries.
    const options = {
      competitors: true,
      events: true,
      games: "big",
      results: true,
      reminder: 60,
    } as const;
    await a.mutation(api.calendars.configure, { options });
    all = await read();
    expect(all.filter((l) => l.startsWith("UID:match-"))).toHaveLength(matches);
    expect(all.filter((l) => l === "TRIGGER:-PT60M")).toHaveLength(matches);
    expect(all.some((l) => /^SUMMARY:.+ \d+½?–\d+½? .+/.test(l))).toBe(true);

    // No reminders, and without the event the account follows.
    await a.mutation(api.calendars.configure, {
      options: { ...options, reminder: 0, events: false },
    });
    all = await read();
    expect(all.some((l) => l.startsWith("TRIGGER:"))).toBe(false);
    expect(all).not.toContain("UID:event-cs2-world-final-2026@kiming.vincentmay.com");

    // Nothing of what it follows: an empty calendar, still at its address.
    await a.mutation(api.calendars.configure, {
      options: { ...options, events: false, competitors: false },
    });
    expect((await read()).some((l) => l.startsWith("UID:"))).toBe(false);
    vi.useRealTimers();
  });

  test("a result kept to watch later stays out, results or not", async () => {
    vi.useFakeTimers();
    const t = await sampleStore();
    const a = t.withIdentity(ada);
    await a.mutation(api.follows.merge, { follows: [{ kind: "team", id: "cs2-vitality" }] });
    const token = await a.mutation(api.calendars.open, {});
    await a.mutation(api.calendars.configure, {
      options: { competitors: true, events: true, games: "big", results: true, reminder: 0 },
    });
    await a.mutation(api.watchLater.set, {
      mark: { kind: "team", id: "cs2-vitality", since: "2020-01-01T00:00:00Z" },
    });
    const all = lines(await (await t.fetch(`/ics/me/${token}.ics`)).text());
    expect(all.filter((l) => l.startsWith("UID:match-")).length).toBeGreaterThan(0);
    for (const s of all.filter((l) => l.startsWith("SUMMARY:")))
      expect(s).not.toMatch(/\d+½?–\d+½?/);
    vi.useRealTimers();
  });

  test("says no result while the account hides scores, and its results once it shows them", async () => {
    vi.useFakeTimers();
    const t = await sampleStore();
    const a = t.withIdentity(ada);
    await a.mutation(api.follows.merge, { follows: [{ kind: "team", id: "cs2-vitality" }] });
    const token = await a.mutation(api.calendars.open, {});
    await a.mutation(api.calendars.configure, {
      options: { competitors: true, events: true, games: "off", results: true, reminder: 0 },
    });
    const scored = async () =>
      lines(await (await t.fetch(`/ics/me/${token}.ics`)).text()).some((l) =>
        /^SUMMARY:.+ \d+½?–\d+½? .+/.test(l),
      );
    expect(await scored()).toBe(true);
    await a.mutation(api.alerts.setHide, { hide: true });
    expect(await scored()).toBe(false);
    await a.mutation(api.alerts.setHide, { hide: false });
    expect(await scored()).toBe(true);
    vi.useRealTimers();
  });

  test("is the account's own: the button reads Your calendar once it is added", async () => {
    const t = convexTest(schema, modules);
    const a = t.withIdentity(ada);
    await expect(
      t.mutation(api.calendars.configure, {
        options: { competitors: true, events: true, games: "big", results: false, reminder: 15 },
      }),
    ).rejects.toThrow();
    await expect(t.mutation(api.calendars.added, {})).rejects.toThrow();
    await a.mutation(api.calendars.open, {});
    await a.mutation(api.calendars.added, {});
    expect((await a.query(api.calendars.settings, {}))?.added).toBe(true);
    expect(await t.withIdentity(ben).query(api.calendars.settings, {})).toBeNull();
  });

  test("a calendar made before there were choices keeps what it held, without reminders", async () => {
    vi.useFakeTimers();
    const t = await sampleStore();
    const a = t.withIdentity(ada);
    await a.mutation(api.follows.merge, { follows: [{ kind: "team", id: "cs2-vitality" }] });
    const user = await a.run(async (ctx) => (await ctx.auth.getUserIdentity())!.tokenIdentifier);
    await t.run((ctx) => ctx.db.insert("calendars", { user, token: "f".repeat(48) }));
    expect(await a.query(api.calendars.settings, {})).toEqual({
      token: "f".repeat(48),
      options: { competitors: true, events: true, games: "big", results: false, reminder: 0 },
      added: true,
    });
    const all = lines(await (await t.fetch(`/ics/me/${"f".repeat(48)}.ics`)).text());
    expect(all.filter((l) => l.startsWith("UID:match-")).length).toBeGreaterThan(0);
    expect(all.some((l) => l.startsWith("BEGIN:VALARM"))).toBe(false);
    vi.useRealTimers();
  });

  test("a game in My games: nothing until asked, then its big events or every tier", async () => {
    const t = convexTest(schema, modules);
    const a = t.withIdentity(ada);
    const event = (id: string, tier: "S" | "B" | "C" | "D") => ({
      id,
      discipline: "cs2" as const,
      name: id,
      short: id,
      tier,
      organizer: "Test",
      location: null,
      start: "2026-11-27",
      end: "2026-11-30",
      participantIds: [],
      stages: [],
      provenance: { source: "test", checkedAt: "2026-11-28T00:00:00Z" },
    });
    await t.run(async (ctx) => {
      for (const [id, tier] of [
        ["major", "S"],
        ["league", "B"],
        ["cup", "C"],
        ["qualifier", "D"],
        // Over since before the calendar's two weeks: no match of it can be in there.
        ["over", "S"],
      ] as const) {
        const row = {
          key: id,
          end: id === "over" ? "2026-11-12" : "2026-11-30",
          ...(tier === "C" || tier === "D" ? { minor: true } : {}),
          doc: event(id, tier),
        };
        await ctx.db.insert("tournaments", row);
        await followEvent(ctx, null, row, "");
      }
    });
    await a.mutation(api.follows.toggle, { follow: { kind: "discipline", id: "cs2" } });
    const token = await a.mutation(api.calendars.open, {});
    const reach = async () =>
      (await t.query(internal.calendars.scope, {
        feed: { kind: "me", token },
        today: Date.parse("2026-11-28T00:00:00Z"),
      }))!.tournaments.sort();
    const options = { competitors: true, events: true, results: false, reminder: 15 } as const;

    // A game is interest, not news: a new calendar leaves it out.
    expect(await reach()).toEqual([]);
    await a.mutation(api.calendars.configure, { options: { ...options, games: "big" } });
    expect(await reach()).toEqual(["league", "major"]);
    // A game's own "every tier", saved before it stopped being offered, is not read.
    await t.run(async (ctx) => {
      const row = await ctx.db.query("follows").first();
      await ctx.db.patch("follows", row!._id, { minor: true });
    });
    expect(await reach()).toEqual(["league", "major"]);
    // All matches of every game followed, for the calendar alone.
    await a.mutation(api.calendars.configure, { options: { ...options, games: "all" } });
    expect(await reach()).toEqual(["cup", "league", "major", "qualifier"]);
    await a.mutation(api.calendars.configure, { options: { ...options, games: "off" } });
    expect(await reach()).toEqual([]);
  });
});

describe("one match, added once", () => {
  test("is a file with the match and a reminder, never its result, and no account", async () => {
    vi.useFakeTimers();
    const t = await sampleStore();
    const row = await t.run((ctx) =>
      ctx.db
        .query("fixtures")
        .withIndex("by_status_and_at", (q) => q.eq("status", "finished"))
        .first(),
    );
    const id = row!.key;
    const response = await t.fetch(`/ics/match/${encodeURIComponent(id)}.ics`);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/calendar; charset=utf-8");
    expect(response.headers.get("Content-Disposition")).toMatch(
      /^attachment; filename="[a-z0-9-]+\.ics"$/,
    );
    const all = lines(await response.text());
    expect(all.filter((l) => l === "BEGIN:VEVENT")).toHaveLength(1);
    expect(all).toContain(`UID:match-${id}@kiming.vincentmay.com`);
    expect(all).toContain("TRIGGER:-PT15M");
    expect(all.some((l) => l.startsWith("REFRESH-INTERVAL"))).toBe(false);
    // A match that is over is still told by who played.
    expect(all.find((l) => l.startsWith("SUMMARY:"))).not.toMatch(/\d+½?–\d+½?/);
    expect((await t.fetch("/ics/match/no-such-match.ics")).status).toBe(404);
    vi.useRealTimers();
  });
});

describe("the matches a calendar is made from", () => {
  test("what is still to come is never crowded out by what is over", async () => {
    const t = convexTest(schema, modules);
    const DAY = 24 * 60 * 60 * 1000;
    const day = Math.floor(Date.now() / DAY) * DAY;
    await t.run(async (ctx) => {
      const put = (key: string, at: number) =>
        insertShown(ctx, "matches", {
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
      // More behind today than there is room for, and a few ahead.
      for (let i = 0; i < 620; i++) await put(`past-${i}`, day - 13 * DAY + i * 60_000);
      for (let i = 0; i < 5; i++) await put(`next-${i}`, day + DAY + i * 60_000);
      await ctx.db.insert("source", { kind: "live", loadedAt: 0, generation: 1, loading: false });
    });
    const of = async (who: { competitors?: string[]; tournaments?: string[] }) =>
      (await t.query(internal.calendars.matches, {
        competitors: [],
        tournaments: [],
        ...who,
        today: day,
      }))!;
    const got = await of({ tournaments: ["event"] });
    const ids = got.map((m) => m.id);
    expect(ids.slice(-5)).toEqual(["next-0", "next-1", "next-2", "next-3", "next-4"]);
    // The room left goes to the latest of what is over, and the whole is in order of time.
    expect(got).toHaveLength(600);
    expect(ids[0]).toBe("past-25");
    // Asked for by who is in them they are the same matches, and each is there once.
    expect(await of({ competitors: ["a", "b"] })).toEqual(got);
    expect(await of({ competitors: ["b", "nobody"], tournaments: ["event"] })).toEqual(got);
    expect(await of({ competitors: ["nobody"], tournaments: ["none"] })).toEqual([]);
    expect(got.map((m) => m.scheduledAt)).toEqual(got.map((m) => m.scheduledAt).sort());
  });
});
