import { DAY, MINUTE } from "@bearing/domain/days";
import { internal } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { rowOf } from "../rows";
import { compose, type Due } from "./messages";
import { vapidKeys } from "./push";
import { type Fixture, Reader } from "./reader";
import type { Kind } from "./switches";

/** How long before its time a match is announced. */
const SOON = 15 * MINUTE;

/**
 * How long after its time a match is still looked at by its time: a round of chess whose
 * pairings come out only as it begins is found here, and so is a match that begins late.
 */
const LATE = 10 * MINUTE;

/** More matches than begin in any quarter of an hour. */
const WINDOW_LIMIT = 600;

/** A match someone waits on to begin or to end, for at most this long after its time. */
const GIVE_UP = 12 * 60 * MINUTE;

/** A match under way whose result someone waits for is looked at this often. */
const RESULT_EVERY = 5 * MINUTE;

const WAITING_LIMIT = 100;

/** How long sent alerts are remembered, so that none is sent twice. */
const KEEP_SENT = 3 * DAY;

const KEEP_MARKS = 2 * DAY;

/**
 * Whether an alert waits on a match beginning or ending, for which the live sources keep their
 * quick pace (`ingest.tick`). Only while alerts can be sent at all, and only for a mark that
 * `check` could still act on: one left behind once alerts were switched off (no device, no keys),
 * which nothing tends any more, would otherwise keep the sources quick for good.
 */
export async function alertAwaited(ctx: MutationCtx, now: number): Promise<boolean> {
  if (!vapidKeys()) return false;
  if (!(await ctx.db.query("devices").first())) return false;
  const mark = await ctx.db
    .query("alertMatches")
    .withIndex("by_next", (q) => q.gte("next", now - GIVE_UP - SOON))
    .first();
  return mark !== null;
}

/** The matches to look at now, by their short rows, and the marks kept of them. */
async function toLookAt(ctx: MutationCtx, now: number) {
  const from = now - LATE;
  const to = now + SOON;

  // The matches of the next quarter of an hour, and those of the last ten minutes, begun or
  // not: apart, so that a large round of chess just begun leaves room for what comes next.
  const found = new Map<string, Fixture>();
  for (const [after, until] of [
    [now, to],
    [from, now],
  ] as const) {
    const rows = await ctx.db
      .query("fixtures")
      .withIndex("by_at", (q) => q.gte("at", after).lte("at", until))
      .take(WINDOW_LIMIT);
    for (const row of rows) found.set(row.key, row);
  }
  const marks = new Map<string, Doc<"alertMatches">>();
  const near = await ctx.db
    .query("alertMatches")
    .withIndex("by_at", (q) => q.gte("at", from).lte("at", to))
    .take(WINDOW_LIMIT);
  for (const mark of near) marks.set(mark.key, mark);
  // And the ones someone waits on, which may have been due long ago and begun late.
  const waiting = await ctx.db
    .query("alertMatches")
    .withIndex("by_next", (q) => q.gte("next", 0).lte("next", now))
    .take(WAITING_LIMIT);
  for (const mark of waiting) {
    marks.set(mark.key, mark);
    if (found.has(mark.key)) continue;
    const row = await rowOf(ctx, "fixtures", mark.key);
    if (row) found.set(row.key, row);
    else await ctx.db.delete("alertMatches", mark._id);
  }
  return { found, marks };
}

/**
 * Which matches are about to begin, have begun or are over, and who wants to hear it. When no
 * device has alerts switched on this is one read of one row; when nothing is about to begin and
 * nobody waits on anything, a few empty ranges of indexes more.
 */
export async function check(ctx: MutationCtx): Promise<null> {
  if (!vapidKeys()) return null;
  if (!(await ctx.db.query("devices").first())) return null;
  const source = await ctx.db.query("source").first();
  // The sample's matches keep a clock of their own; alerts are for real ones.
  if (source?.kind !== "live" || source.loading) return null;
  const now = Date.now();
  const { found, marks } = await toLookAt(ctx, now);
  const reader = new Reader(ctx);
  const dues: Due[] = [];
  for (const row of found.values()) {
    const mark = marks.get(row.key) ?? (await rowOf(ctx, "alertMatches", row.key));
    const status = row.status;
    const over = now > row.at + GIVE_UP;
    const kinds: Kind[] = [];
    if (status === "scheduled" && row.at > now && !mark?.soon) kinds.push("soon");
    if (status === "live" && !mark?.live) kinds.push("live");
    if (status === "finished" && !mark?.result) kinds.push("result");
    if (mark && !kinds.length) {
      // Nothing new. A match under way whose result is awaited is looked at again later.
      if (mark.next === undefined || mark.next > now) continue;
      if (over) await ctx.db.patch("alertMatches", mark._id, { next: undefined });
      else if (status === "live") {
        await ctx.db.patch("alertMatches", mark._id, { next: now + RESULT_EVERY });
      }
      continue;
    }
    // First seen, or something new: who hears it, and what is still to be waited for.
    const listeners = await reader.listeners(row);
    const match = listeners.size && kinds.length ? await rowOf(ctx, "matches", row.key) : null;
    for (const kind of match ? kinds : [])
      for (const [user, l] of listeners) {
        if (!l.switches[kind]) continue;
        // A result the account keeps to watch later is not sent.
        if (kind === "result" && (await reader.keeps(user, row))) continue;
        dues.push({ user, kind, row: match!, players: l.players });
      }
    const all = [...listeners.values()];
    const begun = status !== "scheduled";
    const next =
      status === "finished" || over
        ? undefined
        : !begun && all.some((l) => l.switches.live || l.switches.result)
          ? now
          : all.some((l) => l.switches.result)
            ? now + RESULT_EVERY
            : undefined;
    const fields = { at: row.at, soon: true, live: begun, result: status === "finished", next };
    if (mark) await ctx.db.patch("alertMatches", mark._id, fields);
    else await ctx.db.insert("alertMatches", { key: row.key, ...fields });
  }

  const messages = dues.length ? await compose(ctx, reader, dues, now) : [];
  if (messages.length) await ctx.scheduler.runAfter(0, internal.alerts.deliver, { messages });

  await forget(ctx, now);
  return null;
}

/** What is old enough to be forgotten, a little at a time. */
async function forget(ctx: MutationCtx, now: number) {
  for (const row of await ctx.db
    .query("alerts")
    .withIndex("by_at", (q) => q.lt("at", now - KEEP_SENT))
    .take(100))
    await ctx.db.delete("alerts", row._id);
  for (const row of await ctx.db
    .query("alertMatches")
    .withIndex("by_at", (q) => q.lt("at", now - KEEP_MARKS))
    .take(100))
    await ctx.db.delete("alertMatches", row._id);
  // An ask is forgotten once its match is over or gone; a match put back keeps its ask.
  for (const row of await ctx.db
    .query("matchNotify")
    .withIndex("by_at", (q) => q.lt("at", now - KEEP_MARKS))
    .take(100)) {
    const match = await rowOf(ctx, "fixtures", row.key);
    if (match && match.status !== "finished" && match.at >= now - KEEP_MARKS)
      await ctx.db.patch("matchNotify", row._id, { at: match.at });
    else await ctx.db.delete("matchNotify", row._id);
  }
}
