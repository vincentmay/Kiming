import { v } from "convex/values";
import { DAY } from "@bearing/domain/days";
import { eventsSince, matchesSince, type WorldPart } from "@bearing/domain/freshness";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery } from "./_generated/server";
import { rowOf } from "./lib/rows";
import { type Kind, shownEvent, shownMatch } from "./lib/store/changes";
import { boardless } from "./lib/world/light";
import { peopleOf } from "./lib/world/people";

/**
 * What the edge asks between two whole snapshots: what the world says otherwise than it did at a
 * moment. The notes this is read from are written with every change (`lib/store/changes.ts`).
 */

/** Notes read at most for one part. More than that at once, and the whole is as cheap. */
const MOST = 4000;

/**
 * How far before the moment asked for the notes are read again. A note bears the time its
 * mutation began, and is there to be read only once that has ended: one that was under way while
 * the last part was read is found by the next. Reading a change twice does no harm.
 */
const OVERLAP = 30_000;

/**
 * What the snapshot says otherwise than it did at `since`, each thing as it is now, however
 * often it changed. Null where only the whole snapshot will do: the store was loaded afresh, or
 * `since` is too long ago or too much has changed. `base` says that the small tables have.
 */
export const since = internalQuery({
  args: { since: v.number(), now: v.number() },
  handler: async (
    ctx,
    { since, now },
  ): Promise<(Omit<WorldPart, "at" | "base"> & { base: boolean }) | null> => {
    const source = await ctx.db.query("source").first();
    if (source?.kind !== "live" || source.loading || source.loadedAt > since) return null;
    if (now - since > DAY) return null;
    const notes = await ctx.db
      .query("changes")
      .withIndex("by_creation_time", (q) => q.gt("_creationTime", since - OVERLAP))
      .take(MOST + 1);
    if (notes.length > MOST) return null;
    const keys = (kind: Kind) => new Set(notes.filter((n) => n.kind === kind).map((n) => n.key));

    const part: Omit<WorldPart, "at" | "base"> = {
      tournaments: [],
      competitors: [],
      stints: [],
      matches: [],
      gone: { tournaments: [], stints: [], matches: [] },
    };
    for (const key of keys("match")) {
      const row = await rowOf(ctx, "matches", key);
      const doc = shownMatch(row, matchesSince(now));
      if (doc) part.matches.push(boardless(doc, now));
      else part.gone.matches.push(key);
    }
    for (const key of keys("event")) {
      const row = await rowOf(ctx, "tournaments", key);
      const doc = shownEvent(row, eventsSince(now));
      if (doc) part.tournaments.push(doc);
      else part.gone.tournaments.push(key);
    }
    const others = keys("person");
    for (const key of keys("stint")) {
      const row = await rowOf(ctx, "stints", key);
      if (row && !row.doc.to) {
        part.stints.push(row.doc);
        others.add(row.doc.playerId);
      } else part.gone.stints.push(key);
    }
    const people = await peopleOf(ctx, keys("side"), others);
    part.competitors = people.competitors;
    part.stints.push(...people.stints);
    return { ...part, base: keys("base").size > 0 };
  },
});

/** How long a note is kept: a day longer than any part reaches back. */
const KEPT = 2 * DAY;

/** Lets go of the notes no snapshot will ask for any more; once a day (`crons.ts`). */
export const forget = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const old = await ctx.db
      .query("changes")
      .withIndex("by_creation_time", (q) => q.lt("_creationTime", Date.now() - KEPT))
      .take(MOST);
    for (const row of old) await ctx.db.delete("changes", row._id);
    if (old.length === MOST) await ctx.scheduler.runAfter(0, internal.changes.forget, {});
    return null;
  },
});
