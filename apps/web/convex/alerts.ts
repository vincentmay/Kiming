import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import {
  internalAction,
  internalMutation,
  mutation,
  type MutationCtx,
  query,
} from "./_generated/server";
import { check } from "./lib/alerts/check";
import { message, type Message } from "./lib/alerts/messages";
import { pushRequest, vapidKeys } from "./lib/alerts/push";
import { DEVICES } from "./lib/alerts/reader";
import {
  type Defaults,
  defaultsOf,
  defaultsRow,
  groupOf,
  switchesOf,
  VERSION,
} from "./lib/alerts/switches";
import { caller, signedIn } from "./lib/caller";
import { rowOf } from "./lib/rows";
import { alertSwitches, follow } from "./lib/validators";

/**
 * Alerts: a push message to the devices of whoever follows a match's team, player or event, or
 * asked for that one match on its page, when the match is about to begin, as it begins, and once
 * it is over. Each follow has its own switches; without them the account's defaults for its
 * kind count (`PEOPLE`, `EVENTS`). A game followed is interest, not news: it sends nothing. A
 * result is never sent while the account hides scores, nor one it keeps to watch later
 * (`watchLater.ts`).
 *
 * Once a minute `tick` looks at the matches about to begin or just begun, by the time they are
 * scheduled, and at the few that someone is waiting on. It asks who follows a match only once
 * per kind of alert, sends one alert per account per match per kind, and makes one of all the
 * boards of a round of chess, which begin together. Without KIMING_VAPID_* nothing at all is
 * done, and the screens do not offer the switch.
 */

/** The matches one account can ask for at a time, beside what it follows. */
const ASK_LIMIT = 100;

async function saveDefaults(ctx: MutationCtx, user: string, d: Defaults): Promise<void> {
  const fields = {
    ...switchesOf(d.people),
    events: switchesOf(d.events),
    hide: d.hide ?? undefined,
    v: VERSION,
  };
  const row = await defaultsRow(ctx, user);
  if (row) await ctx.db.patch("alertDefaults", row._id, fields);
  else await ctx.db.insert("alertDefaults", { user, ...fields });
}

// ---------------------------------------------------------------------------------------------
// The account's side

const own = v.object({ kind: follow.fields.kind, id: v.string(), ...alertSwitches.fields });

/**
 * Whether this deployment sends alerts at all: for the screens of someone not signed in, which
 * show what an account would unlock only where it would.
 */
export const offered = query({
  args: {},
  returns: v.boolean(),
  handler: async () => vapidKeys() !== null,
});

/**
 * What the screens need: the key a device subscribes with, the account's defaults, the follows
 * that have switches of their own, and the matches asked for one by one. Null when alerts are
 * not set up or nobody is signed in.
 */
export const setup = query({
  args: {},
  returns: v.union(
    v.null(),
    v.object({
      publicKey: v.string(),
      defaults: v.object({
        people: alertSwitches,
        events: alertSwitches,
        hide: v.union(v.boolean(), v.null()),
      }),
      follows: v.array(own),
      matches: v.array(v.string()),
    }),
  ),
  handler: async (ctx) => {
    const keys = vapidKeys();
    const user = await caller(ctx);
    if (!keys || !user) return null;
    const rows = await ctx.db
      .query("follows")
      .withIndex("by_user", (q) => q.eq("user", user))
      .take(500);
    const asked = await ctx.db
      .query("matchNotify")
      .withIndex("by_user", (q) => q.eq("user", user))
      .take(ASK_LIMIT);
    return {
      publicKey: keys.publicKey,
      defaults: await defaultsOf(ctx, user),
      follows: rows.flatMap((r) =>
        r.alerts && groupOf(r.kind) ? [{ kind: r.kind, id: r.target, ...r.alerts }] : [],
      ),
      matches: asked.map((r) => r.key),
    };
  },
});

/**
 * Whether this device, by its endpoint, gets the caller's alerts. A browser may still hold a
 * subscription that the server has forgotten, or that another account made here.
 */
export const device = query({
  args: { endpoint: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { endpoint }) => {
    const user = await caller(ctx);
    if (!user) return false;
    const row = await ctx.db
      .query("devices")
      .withIndex("by_endpoint", (q) => q.eq("endpoint", endpoint))
      .first();
    return row?.user === user;
  },
});

const ENDPOINT = /^https:\/\/[^\s/]+\/\S{1,2000}$/;

const KEY = /^[A-Za-z0-9_-]{16,200}$/;

/** This device gets the caller's alerts from now on. A device belongs to one account at a time. */
export const subscribe = mutation({
  args: { endpoint: v.string(), p256dh: v.string(), auth: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await signedIn(ctx);
    if (!ENDPOINT.test(args.endpoint) || !KEY.test(args.p256dh) || !KEY.test(args.auth))
      throw new ConvexError("This device cannot take alerts.");
    const same = await ctx.db
      .query("devices")
      .withIndex("by_endpoint", (q) => q.eq("endpoint", args.endpoint))
      .take(10);
    for (const row of same) await ctx.db.delete("devices", row._id);
    // The index keeps them in the order they were made: the oldest go first.
    const mine = await ctx.db
      .query("devices")
      .withIndex("by_user", (q) => q.eq("user", user))
      .take(DEVICES + 5);
    for (const row of mine.slice(0, Math.max(0, mine.length - DEVICES + 1)))
      await ctx.db.delete("devices", row._id);
    await ctx.db.insert("devices", { user, ...args, createdAt: Date.now() });
    return null;
  },
});

/** This device gets no more of the caller's alerts. */
export const unsubscribe = mutation({
  args: { endpoint: v.string() },
  returns: v.null(),
  handler: async (ctx, { endpoint }) => {
    const user = await signedIn(ctx);
    const rows = await ctx.db
      .query("devices")
      .withIndex("by_endpoint", (q) => q.eq("endpoint", endpoint))
      .take(10);
    for (const row of rows) if (row.user === user) await ctx.db.delete("devices", row._id);
    return null;
  },
});

/**
 * The switches of every follow of one kind that has none of its own: teams, players and
 * organisations (`people`), or events.
 */
export const setDefaults = mutation({
  args: { group: v.union(v.literal("people"), v.literal("events")), switches: alertSwitches },
  returns: v.null(),
  handler: async (ctx, { group, switches }) => {
    const user = await signedIn(ctx);
    const d = await defaultsOf(ctx, user);
    await saveDefaults(ctx, user, { ...d, [group]: switches });
    return null;
  },
});

/** Whether the account hides scores: then no result is sent, whatever the switches say. */
export const setHide = mutation({
  args: { hide: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { hide }) => {
    const user = await signedIn(ctx);
    const d = await defaultsOf(ctx, user);
    if (d.hide !== hide) await saveDefaults(ctx, user, { ...d, hide });
    return null;
  },
});

/**
 * One match to hear about, or no longer: "Notify me" on its page, for a match of a game the
 * account only takes an interest in. Said as it begins, and its result.
 */
export const setNotify = mutation({
  args: { match: v.string(), on: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { match, on }) => {
    const user = await signedIn(ctx);
    const mine = await ctx.db
      .query("matchNotify")
      .withIndex("by_user", (q) => q.eq("user", user))
      .take(ASK_LIMIT + 5);
    const had = mine.filter((r) => r.key === match);
    if (!on) {
      for (const r of had) await ctx.db.delete("matchNotify", r._id);
      return null;
    }
    if (had.length) return null;
    const row = await rowOf(ctx, "matches", match);
    if (!row) throw new ConvexError("This match could not be found.");
    if (row.doc.status === "finished") throw new ConvexError("This match is over.");
    const now = Date.now();
    // Too many: the asks for matches whose time has passed go first, then the oldest asks
    // (the index keeps them in the order they were made).
    const order = [...mine].sort((a, b) => Number(a.at >= now) - Number(b.at >= now));
    for (const r of order.slice(0, Math.max(0, mine.length - ASK_LIMIT + 1)))
      await ctx.db.delete("matchNotify", r._id);
    await ctx.db.insert("matchNotify", { user, key: match, at: row.at });
    // A match already under way, or late, is outside the job's window: it is looked at again
    // from now on, for what is still to come. One that has not begun is found by its time.
    const mark = await rowOf(ctx, "alertMatches", match);
    if (mark) {
      if (mark.next === undefined && !mark.result)
        await ctx.db.patch("alertMatches", mark._id, { next: now });
    } else if (row.doc.status === "live" || row.at < now) {
      const live = row.doc.status === "live";
      // Asked on its page while it is live: that it is live is known; its result is to come.
      await ctx.db.insert("alertMatches", {
        key: match,
        at: row.at,
        soon: true,
        live,
        result: false,
        next: now,
      });
    }
    return null;
  },
});

/** The switches of one follow. */
export const setFollow = mutation({
  args: { follow, switches: alertSwitches },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await signedIn(ctx);
    const row = await ctx.db
      .query("follows")
      .withIndex("by_user_and_kind_and_target", (q) =>
        q.eq("user", user).eq("kind", args.follow.kind).eq("target", args.follow.id),
      )
      .first();
    if (!row) throw new ConvexError("Follow it first, then choose its alerts.");
    if (!groupOf(row.kind)) throw new ConvexError("A game sends no alerts.");
    await ctx.db.patch("follows", row._id, { alerts: args.switches });
    return null;
  },
});

/**
 * Once a minute, by hand or as part of `ingest.tick`, which runs it every minute so that no
 * cron of its own has to.
 */
export const tick = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => check(ctx),
});

/** Devices whose push service no longer knows them: the browser was reset, or the app removed. */
export const forget = internalMutation({
  args: { ids: v.array(v.id("devices")) },
  returns: v.null(),
  handler: async (ctx, { ids }) => {
    for (const id of ids) if (await ctx.db.get("devices", id)) await ctx.db.delete("devices", id);
    return null;
  },
});

/**
 * Encrypts and sends each message to each of its devices. A device that the push service says
 * is gone (404, 410) is forgotten. Failures are counted, never written with their endpoint,
 * which is as good as a password to the device.
 */
export const deliver = internalAction({
  args: { messages: v.array(message) },
  returns: v.object({ sent: v.number(), gone: v.number(), failed: v.number() }),
  handler: async (ctx, { messages }) => {
    const keys = vapidKeys();
    if (!keys) return { sent: 0, gone: 0, failed: 0 };
    const gone: Message["devices"][number]["id"][] = [];
    const reasons: string[] = [];
    let sent = 0;
    await Promise.all(
      messages.flatMap(({ devices, title, body, path, tag, ttl }) => {
        const payload = JSON.stringify({ title, body, path, tag });
        return devices.map(async (device) => {
          try {
            const { url, init } = await pushRequest(device, payload, keys, {
              ttlSeconds: ttl,
              topic: tag,
            });
            const response = await fetch(url, init);
            if (response.status === 404 || response.status === 410) gone.push(device.id);
            else if (response.ok) sent++;
            else reasons.push(`HTTP ${response.status}`);
          } catch (error) {
            reasons.push(error instanceof Error ? error.name : "unknown");
          }
        });
      }),
    );
    if (gone.length) await ctx.runMutation(internal.alerts.forget, { ids: gone });
    if (reasons.length) console.warn(`alerts: ${reasons.length} not sent (${reasons.join(", ")})`);
    return { sent, gone: gone.length, failed: reasons.length };
  },
});
