import { hostedEvent as small, hostsPart } from "@bearing/domain/organizers";
import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import { type MutationCtx, internalMutation, query } from "./_generated/server";
import { patchShown } from "./changes";
import { competitor, hostedEvent, type tournament } from "./validators";

/**
 * Organisers' pages: each event made small, once for each of its organisers (`hosted` table).
 *
 * Who runs an event is Kiming's own word (`@bearing/domain/organizers`), set on the event when a
 * source writes it (`ingest.ts`, `lichess.ts`). The small copy is written in the same breath,
 * and only when it changed: a name, a day, a winner. A page reads one organiser's rows, a few
 * hundred bytes each, and the winners' teams; never the events themselves.
 *
 * What it costs: on each write of an event, one indexed read of at most a few rows; a write
 * only when the small copy changed. When the rules change, `backfill` walks every event once
 * (about 5,200 in December 2026), a hundred at a time.
 */

type Doc = Infer<typeof tournament>;

/** A value with its keys sorted and the undefined ones dropped, to compare by. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, x]) => [k, canonical(x)]),
  );
}

const sameShape = (a: unknown, b: unknown) =>
  JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

/** Write the event's rows for its organisers, and remove the rows of organisers it lost. */
export async function putHosted(ctx: MutationCtx, doc: Doc) {
  const ids = new Set(doc.hosts ?? []);
  const rows = await ctx.db
    .query("hosted")
    .withIndex("by_key", (q) => q.eq("key", doc.id))
    .take(20);
  const event = small(doc);
  for (const row of rows) {
    if (!ids.has(row.organizer)) await ctx.db.delete("hosted", row._id);
    else if (row.end !== doc.end || !sameShape(row.event, event))
      await ctx.db.patch("hosted", row._id, { end: doc.end, event });
  }
  for (const organizer of ids)
    if (!rows.some((r) => r.organizer === organizer))
      await ctx.db.insert("hosted", { organizer, key: doc.id, end: doc.end, event });
}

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
      const row = await ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      if (row) competitors.push(row.doc);
    }
    return { events, competitors };
  },
});
