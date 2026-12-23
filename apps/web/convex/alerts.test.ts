/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import { insertShown, patchShown } from "./lib/store/changes";
import schema from "./schema";
import type { Infer } from "convex/values";
import type { match, tournament } from "./lib/validators";
import {
  encrypt,
  fromBase64Url,
  generateVapidKeys,
  pushRequest,
  toBase64Url,
  vapidAuthorization,
} from "./lib/alerts/push";
import { MINUTE } from "@bearing/domain/days";

const modules = import.meta.glob("./**/*.ts");
const encoder = new TextEncoder();
const decoder = new TextDecoder();

async function hkdf(
  salt: Uint8Array<ArrayBuffer>,
  ikm: Uint8Array<ArrayBuffer>,
  info: string | Uint8Array<ArrayBuffer>,
  length: number,
) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt,
      info: typeof info === "string" ? encoder.encode(info) : info,
    },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

/**
 * A browser: its own key pair and auth secret, made with WebCrypto as a browser makes them,
 * and how it reads a push message (RFC 8291).
 */
async function browser(endpoint = "https://web.push.apple.com/QGuQyavXutnMH") {
  const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, [
    "deriveBits",
  ])) as CryptoKeyPair;
  const publicKey = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return {
    target: { endpoint, p256dh: toBase64Url(publicKey), auth: toBase64Url(auth) },
    async read(body: Uint8Array<ArrayBuffer>) {
      const salt = body.slice(0, 16);
      const keyLength = body[20]!;
      const senderKey = body.slice(21, 21 + keyLength);
      const sender = await crypto.subtle.importKey(
        "raw",
        senderKey,
        { name: "ECDH", namedCurve: "P-256" },
        false,
        [],
      );
      const shared = new Uint8Array(
        await crypto.subtle.deriveBits({ name: "ECDH", public: sender }, pair.privateKey, 256),
      );
      const info = new Uint8Array([
        ...encoder.encode("WebPush: info\0"),
        ...publicKey,
        ...senderKey,
      ]);
      const ikm = await hkdf(auth, shared, info, 32);
      const cek = await hkdf(salt, ikm, "Content-Encoding: aes128gcm\0", 16);
      const nonce = await hkdf(salt, ikm, "Content-Encoding: nonce\0", 12);
      const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
      const plain = new Uint8Array(
        await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: nonce },
          key,
          body.slice(21 + keyLength),
        ),
      );
      expect(plain.at(-1)).toBe(2);
      return decoder.decode(plain.slice(0, -1));
    },
  };
}

describe("web push", () => {
  test("encrypts a message that only the browser can read", async () => {
    const phone = await browser();
    const body = await encrypt('{"title":"Kiming"}', phone.target);
    expect(new DataView(body.buffer).getUint32(16)).toBe(4096);
    expect(await phone.read(body)).toBe('{"title":"Kiming"}');
    // Every message has its own salt and sender key.
    const again = await encrypt('{"title":"Kiming"}', phone.target);
    expect(toBase64Url(again)).not.toBe(toBase64Url(body));
  });

  test("signs for the push service's origin with the server's key", async () => {
    const keys = { ...(await generateVapidKeys()), subject: "https://kiming.example.org" };
    const now = Date.parse("2026-11-28T08:00:00Z");
    const header = await vapidAuthorization("https://web.push.apple.com/abc", keys, now);
    const [, token, publicKey] = /^vapid t=(\S+), k=(\S+)$/.exec(header)!;
    expect(publicKey).toBe(keys.publicKey);
    const [head, claims, signature] = token!.split(".");
    expect(JSON.parse(decoder.decode(fromBase64Url(claims!)))).toEqual({
      aud: "https://web.push.apple.com",
      exp: now / 1000 + 12 * 3600,
      sub: "https://kiming.example.org",
    });
    const key = await crypto.subtle.importKey(
      "raw",
      fromBase64Url(keys.publicKey),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    expect(
      await crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        key,
        fromBase64Url(signature!),
        encoder.encode(`${head}.${claims}`),
      ),
    ).toBe(true);
  });

  test("names what the push service needs", async () => {
    const phone = await browser();
    const keys = { ...(await generateVapidKeys()), subject: "mailto:alerts@example.org" };
    const { url, init } = await pushRequest(phone.target, "{}", keys, {
      ttlSeconds: 900,
      topic: "k1a.2b!",
    });
    expect(url).toBe(phone.target.endpoint);
    expect(init.headers).toMatchObject({
      "content-encoding": "aes128gcm",
      ttl: "900",
      topic: "k1a2b",
    });
  });
});

// ---------------------------------------------------------------------------------------------

const NOW = Date.parse("2026-11-28T18:00:00Z");
const iso = (at: number) => new Date(at).toISOString();

type Event = Infer<typeof tournament>;
type Match = Infer<typeof match>;

const event = (
  id: string,
  discipline: Event["discipline"],
  name: string,
  short: string,
): Event => ({
  id,
  discipline,
  name,
  short,
  tier: "S",
  organizer: "Test",
  location: null,
  start: "2026-11-27",
  end: "2026-11-30",
  participantIds: [],
  stages: [
    {
      id: `${id}-main`,
      name: "Main",
      format: discipline === "chess" ? "round-robin" : "single-elim",
      start: "2026-11-27",
      end: "2026-11-30",
      explainer: "",
      rounds: [{ id: `${id}-r5`, name: "Round 5", short: "R5", matchIds: [] }],
    },
  ],
  provenance: { source: "test", checkedAt: "2026-11-28T00:00:00Z" },
});

const cologne = event("cs2-cologne", "cs2", "IEM Cologne 2026", "IEM Cologne");
const london = event("chess-london", "chess", "London Chess Classic 2026", "London Chess Classic");

const game = (
  id: Match["id"],
  t: Event,
  at: number,
  sides: string[],
  status: Match["status"] = "scheduled",
): Match => ({
  id,
  tournamentId: t.id,
  stageId: t.stages[0]!.id,
  roundId: t.stages[0]!.rounds[0]!.id,
  scheduledAt: iso(at),
  bestOf: t.discipline === "chess" ? 1 : 3,
  status,
  sides: sides.map((competitorId) => ({ competitorId })),
  games: [],
});

const CHESS = ["aronian", "ivanchuk", "carlsen", "nakamura", "gukesh", "caruana", "firouzja", "so"];

async function setup() {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: NOW, generation: 1, loading: false });
    const palette = { accent: "#000", glow: "#000", deep: "#000" };
    await ctx.db.insert("disciplines", {
      doc: {
        id: "cs2",
        name: "Counter-Strike 2",
        short: "CS2",
        competitor: "team",
        unit: { one: "map", many: "maps" },
        palette,
      },
    });
    await ctx.db.insert("disciplines", {
      doc: {
        id: "chess",
        name: "Chess",
        short: "Chess",
        competitor: "player",
        unit: { one: "game", many: "games" },
        palette,
      },
    });
    for (const [id, name] of [
      ["vitality", "Vitality"],
      ["faze", "FaZe"],
    ] as const)
      await ctx.db.insert("competitors", {
        key: `cs2-${id}`,
        doc: {
          kind: "team",
          id: `cs2-${id}`,
          discipline: "cs2",
          name,
          short: name,
          region: "Europe",
          orgId: id === "vitality" ? "vitality" : undefined,
        },
      });
    await ctx.db.insert("stints", {
      key: "zywoo-vitality",
      doc: { id: "zywoo-vitality", playerId: "cs2-zywoo", teamId: "cs2-vitality", role: "rifler" },
    });
    for (const name of CHESS)
      await ctx.db.insert("competitors", {
        key: `chess-${name}`,
        doc: {
          kind: "player",
          id: `chess-${name}`,
          discipline: "chess",
          handle: name[0]!.toUpperCase() + name.slice(1),
          country: "XX",
        },
      });
    for (const doc of [cologne, london])
      await ctx.db.insert("tournaments", { key: doc.id, end: doc.end, doc });
  });
  return t;
}

async function put(t: Awaited<ReturnType<typeof setup>>, doc: Match) {
  await t.run(async (ctx) => {
    const row = await ctx.db
      .query("matches")
      .withIndex("by_key", (q) => q.eq("key", doc.id))
      .first();
    const fields = { live: doc.status === "live", at: Date.parse(doc.scheduledAt), doc };
    if (row) await patchShown(ctx, "matches", row, fields);
    else await insertShown(ctx, "matches", { key: doc.id, ...fields });
  });
}

/** An account with a phone that has said yes to alerts, following some things. */
async function account(
  t: Awaited<ReturnType<typeof setup>>,
  name: string,
  follows: { kind: "team" | "player" | "tournament" | "discipline" | "organization"; id: string }[],
  phone = true,
) {
  const who = t.withIdentity({ subject: name, issuer: "https://clerk.test" });
  for (const f of follows) await who.mutation(api.follows.toggle, { follow: f });
  const device = phone ? await browser(`https://web.push.apple.com/${name}-phone-0123`) : null;
  if (device) {
    await who.mutation(api.alerts.subscribe, device.target);
    // The device has said it shows scores, as the app does once it is open (`HideScoresSync`).
    await who.mutation(api.alerts.setHide, { hide: false });
  }
  return { who, device };
}

let sent: { url: string; body: Uint8Array<ArrayBuffer>; headers: Record<string, string> }[];
let answer: number;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  const keys = await generateVapidKeys();
  process.env.KIMING_VAPID_PUBLIC_KEY = keys.publicKey;
  process.env.KIMING_VAPID_PRIVATE_KEY = keys.privateKey;
  sent = [];
  answer = 201;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    sent.push({
      url,
      body: init.body as Uint8Array<ArrayBuffer>,
      headers: init.headers as Record<string, string>,
    });
    return new Response(null, { status: answer });
  });
});

afterEach(() => {
  delete process.env.KIMING_VAPID_PUBLIC_KEY;
  delete process.env.KIMING_VAPID_PRIVATE_KEY;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** One run of the minute's job, with what it sends delivered. */
async function tick(t: Awaited<ReturnType<typeof setup>>) {
  sent = [];
  await t.mutation(internal.alerts.tick, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);
}

async function read(device: Awaited<ReturnType<typeof browser>> | null, index = 0) {
  const mine = sent.filter((s) => s.url === device!.target.endpoint);
  return JSON.parse(await device!.read(mine[index]!.body)) as Record<string, string>;
}

describe("alerts", () => {
  test("without keys the job does nothing and the screens get no switch", async () => {
    delete process.env.KIMING_VAPID_PUBLIC_KEY;
    const t = await setup();
    const { who } = await account(t, "ada", [{ kind: "team", id: "cs2-vitality" }]);
    expect(await who.query(api.alerts.setup, {})).toBeNull();
    await put(t, game("cs2-1", cologne, NOW + 10 * MINUTE, ["cs2-vitality", "cs2-faze"]));
    await tick(t);
    expect(sent).toEqual([]);
    expect(await t.run((ctx) => ctx.db.query("alertMatches").take(10))).toEqual([]);
  });

  test("a followed team's match, starting soon asked for: soon, then live, each once, named by game and event", async () => {
    const t = await setup();
    const { who, device } = await account(t, "ada", [{ kind: "team", id: "cs2-vitality" }]);
    expect(await who.query(api.alerts.setup, {})).toMatchObject({
      defaults: {
        people: { soon: false, live: true, result: true, moves: true },
        events: { soon: false, live: true, result: false, moves: false },
        hide: false,
      },
      follows: [],
      matches: [],
    });
    await who.mutation(api.alerts.setDefaults, {
      group: "people",
      switches: { soon: true, live: true, result: false, moves: true },
    });
    const m = game("cs2-1", cologne, NOW + 15 * MINUTE, ["cs2-vitality", "cs2-faze"]);
    // Still more than a quarter of an hour away: nothing yet.
    await put(t, { ...m, scheduledAt: iso(NOW + 20 * MINUTE) });
    await tick(t);
    expect(sent).toEqual([]);

    await put(t, m);
    await tick(t);
    expect(sent).toHaveLength(1);
    expect(await read(device)).toEqual({
      title: "Counter-Strike 2 · IEM Cologne",
      body: "Vitality vs FaZe starts in 15 min",
      path: "/match/cs2-1",
      tag: expect.stringMatching(/^k[a-z0-9]+$/),
    });
    expect(sent[0]!.headers).toMatchObject({ ttl: "900" });
    // The next minute it is not said again.
    vi.setSystemTime(NOW + MINUTE);
    await tick(t);
    expect(sent).toEqual([]);

    vi.setSystemTime(NOW + 16 * MINUTE);
    await put(t, { ...m, status: "live" });
    await tick(t);
    expect(sent).toHaveLength(1);
    expect(await read(device)).toMatchObject({
      title: "Counter-Strike 2 · IEM Cologne",
      body: "Vitality vs FaZe is live",
      path: "/match/cs2-1",
    });
    await tick(t);
    expect(sent).toEqual([]);

    // The result, switched off here, is not sent.
    vi.setSystemTime(NOW + 120 * MINUTE);
    await put(t, { ...m, status: "finished" });
    await tick(t);
    expect(sent).toEqual([]);
  });

  test("by default a followed team is heard once as it begins, then its result, unless scores are hidden", async () => {
    const t = await setup();
    const ada = await account(t, "ada", [{ kind: "team", id: "cs2-vitality" }]);
    const ben = await account(t, "ben", [{ kind: "player", id: "cs2-zywoo" }]);
    await ben.who.mutation(api.alerts.setHide, { hide: true });
    expect((await ben.who.query(api.alerts.setup, {}))?.defaults.hide).toBe(true);
    const m = game("cs2-d1", cologne, NOW + 10 * MINUTE, ["cs2-vitality", "cs2-faze"]);
    // No second alert for the same match: nothing before it begins.
    await put(t, m);
    await tick(t);
    expect(sent).toEqual([]);

    vi.setSystemTime(NOW + 11 * MINUTE);
    await put(t, { ...m, status: "live" });
    await tick(t);
    expect(sent.map((s) => s.url).sort()).toEqual(
      [ada, ben].map((a) => a.device!.target.endpoint).sort(),
    );

    vi.setSystemTime(NOW + 100 * MINUTE);
    await put(t, {
      ...m,
      status: "finished",
      games: [
        { label: "Mirage", status: "finished", winner: 0 },
        { label: "Nuke", status: "finished", winner: 0 },
      ],
    });
    await tick(t);
    expect(sent.map((s) => s.url)).toEqual([ada.device!.target.endpoint]);
    expect((await read(ada.device)).body).toBe("Vitality vs FaZe ended 2–0");
  });

  test("a match that begins late is still announced as it begins", async () => {
    const t = await setup();
    const { who, device } = await account(t, "ada", [{ kind: "team", id: "cs2-faze" }]);
    await who.mutation(api.alerts.setDefaults, {
      group: "people",
      switches: { soon: true, live: true, result: false },
    });
    const m = game("cs2-2", cologne, NOW + 5 * MINUTE, ["cs2-vitality", "cs2-faze"]);
    await put(t, m);
    await tick(t);
    expect(sent).toHaveLength(1);
    // Two hours late, long out of the minute's window: found because someone waits on it.
    vi.setSystemTime(NOW + 125 * MINUTE);
    await tick(t);
    expect(sent).toEqual([]);
    await put(t, { ...m, status: "live" });
    await tick(t);
    expect((await read(device)).body).toBe("Vitality vs FaZe is live");
  });

  test("a result is sent only where it is on: an event says only that each match begins", async () => {
    const t = await setup();
    const ada = await account(t, "ada", [{ kind: "team", id: "cs2-vitality" }]);
    const ben = await account(t, "ben", [{ kind: "tournament", id: "cs2-cologne" }]);
    await ada.who.mutation(api.alerts.setFollow, {
      follow: { kind: "team", id: "cs2-vitality" },
      switches: { soon: false, live: false, result: true },
    });
    expect((await ada.who.query(api.alerts.setup, {}))?.follows).toEqual([
      { kind: "team", id: "cs2-vitality", soon: false, live: false, result: true },
    ]);
    const m = game("cs2-3", cologne, NOW + 10 * MINUTE, ["cs2-vitality", "cs2-faze"]);
    await put(t, m);
    await tick(t);
    expect(sent).toEqual([]);

    vi.setSystemTime(NOW + 11 * MINUTE);
    await put(t, { ...m, status: "live" });
    await tick(t);
    expect(sent.map((s) => s.url)).toEqual([ben.device!.target.endpoint]);

    vi.setSystemTime(NOW + 100 * MINUTE);
    await put(t, {
      ...m,
      status: "finished",
      games: [
        { label: "Mirage", status: "finished", winner: 0 },
        { label: "Nuke", status: "finished", winner: 1 },
        { label: "Inferno", status: "finished", winner: 0 },
      ],
    });
    await tick(t);
    expect(sent.map((s) => s.url)).toEqual([ada.device!.target.endpoint]);
    expect(await read(ada.device)).toMatchObject({
      title: "Counter-Strike 2 · IEM Cologne",
      body: "Vitality vs FaZe ended 2–1",
    });
    await tick(t);
    expect(sent).toEqual([]);
  });

  test("a result kept to watch later is not sent; starting soon and live still are", async () => {
    const t = await setup();
    const all = { soon: true, live: true, result: true };
    const ada = await account(t, "ada", [{ kind: "team", id: "cs2-vitality" }]);
    const ben = await account(t, "ben", [{ kind: "team", id: "cs2-vitality" }]);
    for (const who of [ada.who, ben.who])
      await who.mutation(api.alerts.setFollow, {
        follow: { kind: "team", id: "cs2-vitality" },
        switches: all,
      });
    const semi = game("cs2-semi", cologne, NOW + 10 * MINUTE, ["cs2-vitality", "cs2-faze"]);
    await ada.who.mutation(api.watchLater.set, {
      mark: { kind: "match", id: semi.id, since: iso(NOW) },
    });
    // Starting soon and live are no spoilers: both hear them.
    await put(t, semi);
    await tick(t);
    expect(sent).toHaveLength(2);
    vi.setSystemTime(NOW + 11 * MINUTE);
    await put(t, { ...semi, status: "live" });
    await tick(t);
    expect(sent).toHaveLength(2);

    // The result goes to Ben only.
    vi.setSystemTime(NOW + 100 * MINUTE);
    const over = {
      ...semi,
      status: "finished" as const,
      games: [
        { label: "Mirage", status: "finished" as const, winner: 0 },
        { label: "Nuke", status: "finished" as const, winner: 0 },
      ],
    };
    await put(t, over);
    await tick(t);
    expect(sent.map((s) => s.url)).toEqual([ben.device!.target.endpoint]);

    await tick(t);
    expect(sent).toEqual([]);

    // Once she has watched it, nothing comes late: the result was dealt with as it came in.
    await ada.who.mutation(api.watchLater.remove, { kind: "match", id: semi.id });
    await tick(t);
    expect(sent).toEqual([]);
  });

  test("a team kept to watch later sends no result of what it plays after the mark", async () => {
    const t = await setup();
    const ada = await account(t, "ada", [{ kind: "tournament", id: "cs2-cologne" }]);
    await ada.who.mutation(api.alerts.setDefaults, {
      group: "events",
      switches: { soon: false, live: false, result: true },
    });
    await ada.who.mutation(api.watchLater.set, {
      mark: { kind: "team", id: "cs2-faze", since: iso(NOW - 60 * MINUTE) },
    });
    const m = game("cs2-4", cologne, NOW - 30 * MINUTE, ["cs2-vitality", "cs2-faze"], "live");
    await put(t, m);
    await tick(t);
    vi.setSystemTime(NOW + 5 * MINUTE);
    await put(t, {
      ...m,
      status: "finished",
      games: [{ label: "Mirage", status: "finished", winner: 1 }],
    });
    await tick(t);
    expect(sent).toEqual([]);
  });

  test("followers are found through the organisation and the player on the team, never the game", async () => {
    const t = await setup();
    const org = await account(t, "org", [{ kind: "organization", id: "vitality" }]);
    const fan = await account(t, "fan", [{ kind: "player", id: "cs2-zywoo" }]);
    const all = await account(t, "all", [{ kind: "discipline", id: "cs2" }]);
    await put(t, game("cs2-4", cologne, NOW - MINUTE, ["cs2-vitality", "cs2-faze"], "live"));
    await tick(t);
    expect(sent.map((s) => s.url).sort()).toEqual(
      [org, fan].map((a) => a.device!.target.endpoint).sort(),
    );
    expect(sent.some((s) => s.url === all.device!.target.endpoint)).toBe(false);
    // A game is interest: it has no switches of its own.
    await expect(
      all.who.mutation(api.alerts.setFollow, {
        follow: { kind: "discipline", id: "cs2" },
        switches: { soon: true, live: true, result: true },
      }),
    ).rejects.toThrow();
  });

  test("a match asked for on its page is heard as it begins and once it is over", async () => {
    const t = await setup();
    const ada = await account(t, "ada", [{ kind: "discipline", id: "cs2" }]);
    const m = game("cs2-n1", cologne, NOW + 10 * MINUTE, ["cs2-vitality", "cs2-faze"]);
    await put(t, m);
    await tick(t);
    expect(sent).toEqual([]);
    await expect(t.mutation(api.alerts.setNotify, { match: m.id, on: true })).rejects.toThrow();
    await ada.who.mutation(api.alerts.setNotify, { match: m.id, on: true });
    expect((await ada.who.query(api.alerts.setup, {}))?.matches).toEqual([m.id]);

    vi.setSystemTime(NOW + 11 * MINUTE);
    await put(t, { ...m, status: "live" });
    await tick(t);
    expect(sent.map((s) => s.url)).toEqual([ada.device!.target.endpoint]);
    expect((await read(ada.device)).body).toBe("Vitality vs FaZe is live");

    vi.setSystemTime(NOW + 100 * MINUTE);
    await put(t, {
      ...m,
      status: "finished",
      games: [{ label: "Mirage", status: "finished", winner: 1 }],
    });
    await tick(t);
    expect(sent.map((s) => s.url)).toEqual([ada.device!.target.endpoint]);

    // Asked again for a match that is over: refused. Taken back: gone.
    await expect(ada.who.mutation(api.alerts.setNotify, { match: m.id, on: true })).resolves.toBe(
      null,
    );
    await ada.who.mutation(api.alerts.setNotify, { match: m.id, on: false });
    expect((await ada.who.query(api.alerts.setup, {}))?.matches).toEqual([]);
    await expect(
      ada.who.mutation(api.alerts.setNotify, { match: m.id, on: true }),
    ).rejects.toThrow();
  });

  test("an account whose devices have not said whether they hide scores hears no result", async () => {
    const t = await setup();
    const who = t.withIdentity({ subject: "old", issuer: "https://clerk.test" });
    await who.mutation(api.follows.toggle, { follow: { kind: "team", id: "cs2-vitality" } });
    const phone = await browser("https://web.push.apple.com/old-phone-0123");
    await who.mutation(api.alerts.subscribe, phone.target);
    // Defaults saved before teams and events had their own: "starts soon" off and "live" on hold.
    await t.run((ctx) =>
      ctx.db.insert("alertDefaults", {
        user: "https://clerk.test|old",
        soon: false,
        live: true,
        result: false,
      }),
    );
    expect((await who.query(api.alerts.setup, {}))?.defaults).toEqual({
      people: { soon: false, live: true, result: true, moves: true },
      events: { soon: false, live: true, result: false, moves: false },
      hide: null,
    });
    const m = game("cs2-h1", cologne, NOW - MINUTE, ["cs2-vitality", "cs2-faze"], "live");
    await put(t, m);
    await tick(t);
    expect(sent).toHaveLength(1);
    vi.setSystemTime(NOW + 60 * MINUTE);
    await put(t, {
      ...m,
      status: "finished",
      games: [{ label: "Mirage", status: "finished", winner: 0 }],
    });
    await tick(t);
    expect(sent).toEqual([]);
  });

  test("an ask for a match put back by days is kept until it is played", async () => {
    const t = await setup();
    const ada = await account(t, "ada", []);
    const m = game("cs2-late", cologne, NOW + 60 * MINUTE, ["cs2-vitality", "cs2-faze"]);
    await put(t, m);
    await ada.who.mutation(api.alerts.setNotify, { match: m.id, on: true });
    // Put back by four days; three days on, its old time is long past.
    const later = { ...m, scheduledAt: iso(NOW + 4 * 24 * 60 * MINUTE) };
    await put(t, later);
    vi.setSystemTime(NOW + 3 * 24 * 60 * MINUTE);
    await tick(t);
    expect((await ada.who.query(api.alerts.setup, {}))?.matches).toEqual([m.id]);
  });

  test("a match asked for after its start still gets its result", async () => {
    const t = await setup();
    const ada = await account(t, "ada", []);
    const m = game("cs2-n2", cologne, NOW - MINUTE, ["cs2-vitality", "cs2-faze"], "live");
    await put(t, m);
    await tick(t);
    expect(sent).toEqual([]);
    vi.setSystemTime(NOW + 30 * MINUTE);
    await ada.who.mutation(api.alerts.setNotify, { match: m.id, on: true });
    await tick(t);
    vi.setSystemTime(NOW + 60 * MINUTE);
    await put(t, {
      ...m,
      status: "finished",
      games: [{ label: "Mirage", status: "finished", winner: 0 }],
    });
    await tick(t);
    expect(sent.map((s) => s.url)).toEqual([ada.device!.target.endpoint]);
  });

  test("a match asked for while live, that the job never looked at, still gets its result", async () => {
    const t = await setup();
    const ada = await account(t, "ada", []);
    // Live, and half an hour past its time: outside the window of the minute's job.
    const m = game("cs2-n3", cologne, NOW - 30 * MINUTE, ["cs2-vitality", "cs2-faze"], "live");
    await put(t, m);
    await ada.who.mutation(api.alerts.setNotify, { match: m.id, on: true });
    await tick(t);
    // That it is live is not said: it was asked for on its live page.
    expect(sent).toEqual([]);
    vi.setSystemTime(NOW + 30 * MINUTE);
    await put(t, {
      ...m,
      status: "finished",
      games: [{ label: "Mirage", status: "finished", winner: 0 }],
    });
    await tick(t);
    expect(sent.map((x) => x.url)).toEqual([ada.device!.target.endpoint]);
  });

  test("nothing is sent to an account without a device", async () => {
    const t = await setup();
    await account(t, "ada", [{ kind: "team", id: "cs2-vitality" }], false);
    await put(t, game("cs2-5", cologne, NOW + 10 * MINUTE, ["cs2-vitality", "cs2-faze"]));
    await tick(t);
    expect(sent).toEqual([]);
    expect(await t.run((ctx) => ctx.db.query("alerts").take(10))).toEqual([]);
  });

  test("a round of chess is one alert per account, however many boards begin", async () => {
    const t = await setup();
    const fan = await account(t, "fan", [
      { kind: "player", id: "chess-aronian" },
      { kind: "player", id: "chess-carlsen" },
      { kind: "player", id: "chess-gukesh" },
      { kind: "tournament", id: "chess-london" },
    ]);
    const one = await account(t, "one", [{ kind: "player", id: "chess-aronian" }]);
    const whole = await account(t, "whole", [{ kind: "tournament", id: "chess-london" }]);
    const boards = [0, 2, 4, 6].map((i) =>
      game(`chess-b${i}`, london, NOW, [`chess-${CHESS[i]}`, `chess-${CHESS[i + 1]}`], "live"),
    );
    // Three boards are under way at once, the fourth a minute later.
    for (const b of boards.slice(0, 3)) await put(t, b);
    await tick(t);
    expect(sent).toHaveLength(3);
    expect(await read(fan.device)).toMatchObject({
      title: "Chess · London Chess Classic",
      body: "Round 5 is live · 3 players you follow",
    });
    expect(await read(one.device)).toMatchObject({
      title: "Chess · London Chess Classic",
      body: "Round 5 is live: Aronian has white against Ivanchuk",
      path: "/match/chess-b0",
    });
    expect((await read(whole.device)).body).toBe("Round 5 is live · 3 games");

    vi.setSystemTime(NOW + MINUTE);
    await put(t, boards[3]!);
    await tick(t);
    expect(sent).toEqual([]);
  });

  test("a device the push service has forgotten is forgotten here too", async () => {
    const t = await setup();
    const { who, device } = await account(t, "ada", [{ kind: "team", id: "cs2-vitality" }]);
    expect(await who.query(api.alerts.device, { endpoint: device!.target.endpoint })).toBe(true);
    answer = 410;
    await put(t, game("cs2-6", cologne, NOW - MINUTE, ["cs2-vitality", "cs2-faze"], "live"));
    await tick(t);
    expect(sent).toHaveLength(1);
    expect(await who.query(api.alerts.device, { endpoint: device!.target.endpoint })).toBe(false);
    expect(await t.run((ctx) => ctx.db.query("devices").take(10))).toEqual([]);
  });

  test("only the account itself can switch its devices and follows", async () => {
    const t = await setup();
    const phone = await browser();
    await expect(t.mutation(api.alerts.subscribe, phone.target)).rejects.toThrow();
    const { who } = await account(t, "ada", [], false);
    await expect(
      who.mutation(api.alerts.subscribe, { ...phone.target, endpoint: "javascript:alert(1)" }),
    ).rejects.toThrow();
    await expect(
      who.mutation(api.alerts.setFollow, {
        follow: { kind: "team", id: "cs2-faze" },
        switches: { soon: true, live: true, result: true },
      }),
    ).rejects.toThrow();
    await who.mutation(api.alerts.setDefaults, {
      group: "people",
      switches: { soon: false, live: true, result: false },
    });
    expect((await who.query(api.alerts.setup, {}))?.defaults.people).toEqual({
      soon: false,
      live: true,
      result: false,
      moves: false,
    });
    await expect(t.mutation(api.alerts.setHide, { hide: true })).rejects.toThrow();
    // Another account taking over the same browser takes its device with it.
    await who.mutation(api.alerts.subscribe, phone.target);
    const ben = t.withIdentity({ subject: "ben", issuer: "https://clerk.test" });
    await ben.mutation(api.alerts.subscribe, phone.target);
    expect(await who.query(api.alerts.device, { endpoint: phone.target.endpoint })).toBe(false);
    expect(await ben.query(api.alerts.device, { endpoint: phone.target.endpoint })).toBe(true);
    // Removing everything an account holds removes its devices and defaults.
    await ben.mutation(api.follows.clear, {});
    expect(await t.run((ctx) => ctx.db.query("devices").take(10))).toEqual([]);
  });
});
