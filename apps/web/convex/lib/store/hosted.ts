import type { Infer } from "convex/values";
import { hostedEvent as small } from "@bearing/domain/organizers";
import type { MutationCtx } from "../../_generated/server";
import { sameShape } from "../compare";
import type { tournament } from "../validators";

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

export type Doc = Infer<typeof tournament>;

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
