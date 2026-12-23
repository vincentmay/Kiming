/// <reference types="vite/client" />
import { type TestConvex, convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import { ACCOUNT_TABLES } from "./account";
import { TOLERANCE, identitiesOf, sign, verify } from "./clerk";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

const ISSUER = "https://clerk.test";
const ada = { subject: "user_ada", issuer: ISSUER };
const ben = { subject: "user_ben", issuer: ISSUER };
const ADA = `${ISSUER}|user_ada`;
const BEN = `${ISSUER}|user_ben`;

const SWITCHES = { soon: true, live: false, result: true };

type T = TestConvex<typeof schema>;

/** One account with a row in every table an account has, `extra` sent alerts on top. */
async function fill(t: T, user: string, extra = 0) {
  await t.run(async (ctx) => {
    await ctx.db.insert("follows", { user, kind: "team", target: "cs2-vitality" });
    await ctx.db.insert("follows", {
      user,
      kind: "discipline",
      target: "cs2",
      minor: true,
      alerts: SWITCHES,
    });
    await ctx.db.insert("watchLater", {
      user,
      kind: "match",
      target: "cs2-1",
      since: "2026-11-30T12:00:00Z",
    });
    await ctx.db.insert("calendars", {
      user,
      token: `${user.length}${Math.random().toString(16).slice(2)}`,
      options: { competitors: true, events: true, games: "big", results: false, reminder: 15 },
      added: true,
    });
    await ctx.db.insert("devices", {
      user,
      endpoint: `https://push.test/${encodeURIComponent(user)}`,
      p256dh: "key",
      auth: "auth",
      createdAt: 1,
    });
    await ctx.db.insert("alertDefaults", { user, ...SWITCHES });
    for (let i = 0; i < 1 + extra; i++) {
      await ctx.db.insert("alerts", { user, key: `cs2-${i}:live`, at: 1 });
    }
  });
}

/** How many rows each account table holds for an identity. */
async function countOf(t: T, user: string): Promise<Record<string, number>> {
  return t.run(async (ctx) => {
    const out: Record<string, number> = {};
    for (const table of ACCOUNT_TABLES) {
      const rows = await ctx.db.query(table).collect();
      out[table] = rows.filter((r) => r.user === user).length;
    }
    return out;
  });
}

const NONE = Object.fromEntries(ACCOUNT_TABLES.map((table) => [table, 0]));

describe("results of a whole event at one press", () => {
  test("are kept and let go of together, each once, up to what an account holds", async () => {
    const t = convexTest(schema, modules);
    const a = t.withIdentity(ada);
    const marks = (n: number, from = 0) =>
      Array.from({ length: n }, (_, i) => ({
        kind: "match" as const,
        id: `m${from + i}`,
        since: "2026-12-22T12:00:00Z",
        watched: true,
      }));
    await a.mutation(api.watchLater.set, { mark: { ...marks(1)[0]!, watched: undefined } });
    await a.mutation(api.watchLater.setMany, { marks: marks(200) });
    const kept = await a.query(api.watchLater.list, {});
    expect(kept).toHaveLength(200);
    expect(kept!.every((m) => m.watched)).toBe(true);
    await expect(a.mutation(api.watchLater.setMany, { marks: marks(301, 200) })).rejects.toThrow();
    await a.mutation(api.watchLater.removeMany, {
      kind: "match",
      ids: marks(199).map((m) => m.id),
    });
    expect((await a.query(api.watchLater.list, {}))!.map((m) => m.id)).toEqual(["m199"]);
    expect(await t.withIdentity(ben).query(api.watchLater.list, {})).toEqual([]);
  });
});

describe("deleting an account", () => {
  test("every table that keeps something for an account is cleared", () => {
    // A table added later with a `user` field must be added to ACCOUNT_TABLES too.
    const keyed = Object.entries(schema.tables)
      .filter(([, table]) => {
        const fields = (table.validator as { fields?: Record<string, unknown> }).fields;
        return !!fields && "user" in fields;
      })
      .map(([name]) => name)
      .sort();
    expect(keyed).toEqual([...ACCOUNT_TABLES].sort());
  });

  test("nobody signed in cannot delete anything", async () => {
    const t = convexTest(schema, modules);
    await fill(t, ADA);
    await expect(t.mutation(api.account.erase, {})).rejects.toThrow();
    expect((await countOf(t, ADA)).follows).toBe(2);
  });

  test("leaves nothing of the account, and everything of anyone else", async () => {
    const t = convexTest(schema, modules);
    await fill(t, ADA);
    await fill(t, BEN);
    const before = await countOf(t, BEN);
    await t.withIdentity(ada).mutation(api.account.erase, {});
    expect(await countOf(t, ADA)).toEqual(NONE);
    expect(await countOf(t, BEN)).toEqual(before);
    // What the app reads for the account is empty, and the other's is as it was.
    const a = t.withIdentity(ada);
    expect(await a.query(api.follows.list, {})).toEqual([]);
    expect(await a.query(api.watchLater.list, {})).toEqual([]);
    expect(await a.query(api.calendars.mine, {})).toBeNull();
    expect(await t.withIdentity(ben).query(api.follows.list, {})).toHaveLength(2);
  });

  test("the same subject at another issuer is someone else, and is left alone", async () => {
    const t = convexTest(schema, modules);
    const elsewhere = `https://elsewhere.test|user_ada`;
    await fill(t, ADA);
    await fill(t, elsewhere);
    await t.withIdentity(ada).mutation(api.account.erase, {});
    expect(await countOf(t, ADA)).toEqual(NONE);
    expect((await countOf(t, elsewhere)).follows).toBe(2);
  });

  test("more than one transaction holds is deleted by runs that follow at once", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    await fill(t, ADA, 4500);
    await fill(t, BEN, 10);
    await t.withIdentity(ada).mutation(api.account.erase, {});
    // The first run cannot take them all; the rest goes in the runs it schedules.
    expect((await countOf(t, ADA)).alerts).toBeGreaterThan(0);
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    expect(await countOf(t, ADA)).toEqual(NONE);
    expect((await countOf(t, BEN)).alerts).toBe(11);
    vi.useRealTimers();
  });

  test("deleting twice, or an account that holds nothing, does no harm", async () => {
    const t = convexTest(schema, modules);
    await fill(t, BEN);
    await t.withIdentity(ada).mutation(api.account.erase, {});
    await t.mutation(internal.account.eraseUser, { user: ADA });
    expect((await countOf(t, BEN)).follows).toBe(2);
  });
});

// ---- Clerk's webhook ----

/** A made-up secret in Svix's form, for these tests only. */
const SECRET = `whsec_${btoa("kiming-test-secret-0123456789abcdef")}`;

async function signed(body: string, at = Math.floor(Date.now() / 1000), secret = SECRET) {
  const id = "msg_test";
  const signature = await sign(secret, id, String(at), body);
  return {
    method: "POST",
    body,
    headers: {
      "content-type": "application/json",
      "svix-id": id,
      "svix-timestamp": String(at),
      "svix-signature": `v1,${signature}`,
    },
  };
}

function deleted(id: string): string {
  return JSON.stringify({
    type: "user.deleted",
    object: "event",
    data: { id, object: "user", deleted: true },
  });
}

describe("Clerk's webhook", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test("checks the signature as Svix makes it", async () => {
    // Svix's own example: secret, message id, timestamp, body and the signature it gives.
    const secret = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";
    const body = '{"test": 2432232314}';
    const headers = new Headers({
      "svix-id": "msg_p5jXN8AQM9LWM0D4loKWxJek",
      "svix-timestamp": "1614265330",
      "svix-signature": "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=",
    });
    expect(await verify(secret, headers, body, 1614265330)).toBe(true);
    // Another body, another time, or another secret: refused.
    expect(await verify(secret, headers, '{"test": 1}', 1614265330)).toBe(false);
    expect(await verify(secret, headers, body, 1614265330 + TOLERANCE + 1)).toBe(false);
    expect(await verify(SECRET, headers, body, 1614265330)).toBe(false);
    // Several signatures while a secret is rolled over: one that matches is enough.
    headers.set("svix-signature", "v1,bm90IGl0 v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=");
    expect(await verify(secret, headers, body, 1614265330)).toBe(true);
    headers.delete("svix-id");
    expect(await verify(secret, headers, body, 1614265330)).toBe(false);
  });

  test("names the identity as Convex does, however the issuer was written", () => {
    expect(identitiesOf("https://clerk.test", "user_ada")).toContain(ADA);
    expect(identitiesOf("https://clerk.test/", "user_ada")).toContain(ADA);
  });

  test("clears a user deleted at Clerk, and nobody else", async () => {
    vi.stubEnv("CLERK_WEBHOOK_SECRET", SECRET);
    vi.stubEnv("CLERK_JWT_ISSUER_DOMAIN", ISSUER);
    const t = convexTest(schema, modules);
    await fill(t, ADA);
    await fill(t, BEN);
    const before = await countOf(t, BEN);
    const response = await t.fetch("/clerk/webhook", await signed(deleted("user_ada")));
    expect(response.status).toBe(200);
    expect(await countOf(t, ADA)).toEqual(NONE);
    expect(await countOf(t, BEN)).toEqual(before);
  });

  test("refuses what is not signed with the secret, and deletes nothing", async () => {
    vi.stubEnv("CLERK_WEBHOOK_SECRET", SECRET);
    vi.stubEnv("CLERK_JWT_ISSUER_DOMAIN", ISSUER);
    const t = convexTest(schema, modules);
    await fill(t, ADA);
    const other = `whsec_${btoa("somebody-else's-secret-0123456789")}`;
    const forged = await signed(deleted("user_ada"), undefined, other);
    expect((await t.fetch("/clerk/webhook", forged)).status).toBe(401);
    const unsigned = { method: "POST", body: deleted("user_ada") };
    expect((await t.fetch("/clerk/webhook", unsigned)).status).toBe(401);
    // A real message sent again long after: refused as a replay.
    const old = await signed(deleted("user_ada"), Math.floor(Date.now() / 1000) - 3600);
    expect((await t.fetch("/clerk/webhook", old)).status).toBe(401);
    expect((await countOf(t, ADA)).follows).toBe(2);
  });

  test("does nothing for other events, and nothing at all without its secret", async () => {
    vi.stubEnv("CLERK_JWT_ISSUER_DOMAIN", ISSUER);
    const t = convexTest(schema, modules);
    await fill(t, ADA);
    vi.stubEnv("CLERK_WEBHOOK_SECRET", "");
    expect((await t.fetch("/clerk/webhook", await signed(deleted("user_ada")))).status).toBe(500);
    vi.stubEnv("CLERK_WEBHOOK_SECRET", SECRET);
    const created = JSON.stringify({ type: "user.created", data: { id: "user_ada" } });
    expect((await t.fetch("/clerk/webhook", await signed(created))).status).toBe(200);
    expect((await countOf(t, ADA)).follows).toBe(2);
  });
});
