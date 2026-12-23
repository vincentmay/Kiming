import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery, mutation } from "./_generated/server";
import { DAY, HOUR } from "@bearing/domain/days";

/**
 * The app's own errors, as browsers report them (src/app/errors.ts): what was thrown, where,
 * in which build, how often, and when first and last, with the page and the kind of browser.
 * Nothing about the person: no account, no address, no device beyond its browser family.
 *
 * Anyone can call `report`, and a page caught in a loop of errors would call it without end,
 * so what it can cost is bounded twice. The browser sends a few reports a page and a few
 * dozen a day at most. Here, an hour takes `REPORTS_PER_HOUR` reports in all and
 * `NEW_PER_HOUR` errors not seen before; past either, a report is dropped without a write.
 * Strings are cut to a length, and rows not seen for `KEEP_DAYS` are deleted once a day. At
 * most that is some thousand small rows, and one counted write per report.
 *
 * Read from the command line: `npx convex run clientErrors:recent`.
 */

export const REPORTS_PER_HOUR = 300;
export const NEW_PER_HOUR = 20;
export const KEEP_DAYS = 30;
/** How long each part of a report may be; what is longer is cut. */
export const LIMITS = { message: 300, frame: 200, release: 40, path: 120, agent: 40 } as const;

const kind = v.union(v.literal("error"), v.literal("rejection"), v.literal("render"));

/**
 * A 53-bit hash of a string (cyrb53), as 14 hex digits: enough to tell some thousand errors
 * apart, and the same for the same text on every run.
 */
export function hashOf(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
}

/**
 * A part of a report as it is kept: on one line, cut to its length, and with what could name
 * someone taken out (an email address, the query of an address, a long number), should an
 * error's message carry one.
 */
export function scrub(text: string, length: number): string {
  return text
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "<email>")
    .replace(/(https?:\/\/[^\s?#]*)[?#]\S*/g, "$1")
    .replace(/\d{7,}/g, "<number>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, length);
}

export const report = mutation({
  args: {
    kind,
    message: v.string(),
    frame: v.string(),
    release: v.string(),
    path: v.string(),
    agent: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const now = Date.now();
    const hour = Math.floor(now / HOUR);
    const counted = await ctx.db
      .query("clientErrorHours")
      .withIndex("by_hour", (q) => q.eq("hour", hour))
      .unique();
    if (counted && counted.reports >= REPORTS_PER_HOUR) return null;

    const message = scrub(args.message, LIMITS.message) || "(no message)";
    const frame = scrub(args.frame, LIMITS.frame);
    const release = scrub(args.release, LIMITS.release);
    const seen = {
      path: scrub(args.path.split(/[?#]/)[0] ?? "", LIMITS.path),
      agent: scrub(args.agent, LIMITS.agent),
      lastSeen: now,
    };
    const key = hashOf(`${message}\n${frame}\n${release}`);
    const known = await ctx.db
      .query("clientErrors")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();
    let added = 0;
    if (known) await ctx.db.patch("clientErrors", known._id, { ...seen, count: known.count + 1 });
    else if ((counted?.added ?? 0) < NEW_PER_HOUR) {
      await ctx.db.insert("clientErrors", {
        key,
        kind: args.kind,
        message,
        frame,
        release,
        ...seen,
        count: 1,
        firstSeen: now,
      });
      added = 1;
    }

    if (counted)
      await ctx.db.patch("clientErrorHours", counted._id, {
        reports: counted.reports + 1,
        added: counted.added + added,
      });
    else await ctx.db.insert("clientErrorHours", { hour, reports: 1, added });
    return null;
  },
});

/** The errors seen most lately, newest first. */
export const recent = internalQuery({
  args: { limit: v.optional(v.number()) },
  returns: v.array(
    v.object({
      kind,
      message: v.string(),
      frame: v.string(),
      release: v.string(),
      path: v.string(),
      agent: v.string(),
      count: v.number(),
      firstSeen: v.string(),
      lastSeen: v.string(),
    }),
  ),
  handler: async (ctx, { limit = 30 }) => {
    const rows = await ctx.db
      .query("clientErrors")
      .withIndex("by_lastSeen")
      .order("desc")
      .take(Math.max(1, Math.min(limit, 200)));
    return rows.map((row) => ({
      kind: row.kind,
      message: row.message,
      frame: row.frame,
      release: row.release,
      path: row.path,
      agent: row.agent,
      count: row.count,
      firstSeen: new Date(row.firstSeen).toISOString(),
      lastSeen: new Date(row.lastSeen).toISOString(),
    }));
  },
});

const BATCH = 200;

/**
 * Deletes the errors not seen for `KEEP_DAYS`, and the counts of hours past; a batch at a time,
 * going on in a run of its own while there is more.
 */
export const prune = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const now = Date.now();
    const old = await ctx.db
      .query("clientErrors")
      .withIndex("by_lastSeen", (q) => q.lt("lastSeen", now - KEEP_DAYS * DAY))
      .take(BATCH);
    for (const row of old) await ctx.db.delete("clientErrors", row._id);
    const hours = await ctx.db
      .query("clientErrorHours")
      .withIndex("by_hour", (q) => q.lt("hour", Math.floor(now / HOUR) - 1))
      .take(BATCH);
    for (const row of hours) await ctx.db.delete("clientErrorHours", row._id);
    if (old.length === BATCH || hours.length === BATCH)
      await ctx.scheduler.runAfter(0, internal.clientErrors.prune, {});
    return null;
  },
});
