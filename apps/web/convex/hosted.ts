import { v } from "convex/values";
import { hostsPart } from "@bearing/domain/organizers";
import { internal } from "./_generated/api";
import { internalMutation, query } from "./_generated/server";
import { sameShape } from "./lib/compare";
import { rowOf } from "./lib/rows";
import { patchShown } from "./lib/store/changes";
import { type Doc, putHosted } from "./lib/store/hosted";
import { competitor, hostedEvent } from "./lib/validators";

/** An organiser's page, read from the small copies of its events (`lib/store/hosted.ts`). */

/**
 * Every event's organisers worked out again with the rules as they stand, and the organisers'
 * rows written: run once after the rules change (`npx convex run hosted:backfill`). It goes on
 * by itself, a hundred events at a time.
 */
export const backfill = internalMutation({
  args: { after: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { after }) => {
    // Events differ in size by a thousandfold (a chess broadcast with all its rounds), so the
    // run reads them one by one and stops after a hundred, or sooner while the transaction still
    // has room, going on from the last event it finished in a run of its own.
    let last: number | undefined;
    let done = 0;
    let room = true;
    const rows = ctx.db
      .query("tournaments")
      .withIndex("by_creation_time", (q) => (after ? q.gt("_creationTime", after) : q));
    for await (const row of rows) {
      const part = hostsPart(row.doc);
      const { hosts: _old, ...rest } = row.doc;
      const doc: Doc = {
        ...rest,
        organizer: part.organizer,
        ...(part.hosts && { hosts: part.hosts }),
      };
      if (!sameShape(doc, row.doc)) await patchShown(ctx, "tournaments", row, { doc });
      await putHosted(ctx, doc);
      last = row._creationTime;
      done += 1;
      const m = await ctx.meta.getTransactionMetrics();
      if (
        done >= EVENTS ||
        m.bytesRead.remaining < RESERVE ||
        m.bytesWritten.remaining < RESERVE ||
        m.documentsRead.remaining < 200 ||
        m.documentsWritten.remaining < 200
      ) {
        room = false;
        break;
      }
    }
    if (!room && last !== undefined)
      await ctx.scheduler.runAfter(0, internal.hosted.backfill, { after: last });
    return null;
  },
});

/** How many events one run of the backfill works out at most: a mutation may run for one second. */
const EVENTS = 100;

/** What a run of the backfill leaves unused of a transaction's reads and writes: two of the
 * largest events. */
const RESERVE = 3 * 1024 * 1024;

/** How many rows one page reads at most: ESL, the largest, has some 1,200 events. */
const MOST = 3000;

/** How many winners' teams and players come with them. */
const WINNERS = 400;

/** One organiser's events, the latest first, and the teams and players who won them. */
export const get = query({
  args: { id: v.string() },
  returns: v.object({
    events: v.array(hostedEvent),
    competitors: v.array(competitor),
  }),
  handler: async (ctx, { id }) => {
    const rows = await ctx.db
      .query("hosted")
      .withIndex("by_organizer_and_end", (q) => q.eq("organizer", id))
      .order("desc")
      .take(MOST);
    const events = rows.map((r) => r.event);
    const wins = new Map<string, number>();
    for (const e of events) for (const w of e.winners ?? []) wins.set(w, (wins.get(w) ?? 0) + 1);
    // The most winning first, so that a cap leaves out the ones won once long ago.
    const keys = [...wins.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
    const competitors = [];
    for (const key of keys.slice(0, WINNERS)) {
      const row = await rowOf(ctx, "competitors", key);
      if (row) competitors.push(row.doc);
    }
    return { events, competitors };
  },
});
