// The matches of the weeks around now, in short (`fixtures` in the schema): what the jobs, the
// alerts and the calendars ask of many matches at once is who plays whom, when, where and how it
// stands, and never what happened inside a game, which is most of a match. Everything that reads
// many matches to find a few reads them here, and only the few it needs from `matches`.
//
// A row is written in the same step as its match (`changes.ts`), and only when something of what
// it says has changed: a move in a game of chess writes the match and leaves its row alone. A
// match long over has no row; its row is let go once a day (`forget`).
import { DAY } from "@bearing/domain/freshness";
import { seriesScore } from "@bearing/domain";
import type { WithoutSystemFields } from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { type MutationCtx, type QueryCtx, internalMutation } from "./_generated/server";

/** How far back the rows reach: past the two weeks of the calendars, which look back furthest. */
export const KEPT = 17 * DAY;

type Match = WithoutSystemFields<Doc<"matches">>;

/** A match in short, or null where it has no row: over, or given up, since before `since`. */
function short(match: Match | null, since: number): WithoutSystemFields<Doc<"fixtures">> | null {
  if (!match || (match.at < since && !match.live)) return null;
  const { doc } = match;
  return {
    key: match.key,
    at: match.at,
    ...(match.minor && { minor: true }),
    ...(doc.withdrawn && { withdrawn: true }),
    tournamentId: doc.tournamentId,
    stageId: doc.stageId,
    roundId: doc.roundId,
    scheduledAt: doc.scheduledAt,
    bestOf: doc.bestOf,
    sides: doc.sides,
    status: doc.status,
    ...(doc.status === "finished" && { score: seriesScore(doc) }),
  };
}

/**
 * Keeps a match's row in step with it, given the match before and after a change (null where
 * there was or is none). The sample, whose weeks lie at its own pinned time, keeps every row.
 */
export async function follow(
  ctx: MutationCtx,
  was: Match | null,
  is: Match | null,
  since = Date.now() - KEPT,
) {
  const fresh = short(is, since);
  // The match before the change had its row however long ago it was, until `forget` came by.
  if (JSON.stringify(short(was, 0)) === JSON.stringify(fresh)) return;
  await write(ctx, (is ?? was)!.key, fresh);
}

/** Puts a row right, and says whether it was not. */
async function write(ctx: MutationCtx, key: string, fresh: ReturnType<typeof short>) {
  const row = await ctx.db
    .query("fixtures")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first();
  if (!row && !fresh) return false;
  if (!fresh) await ctx.db.delete("fixtures", row!._id);
  else if (!row) await ctx.db.insert("fixtures", fresh);
  else {
    const { _id, _creationTime, ...held } = row;
    const fields = Object.keys({ ...held, ...fresh }) as (keyof typeof held)[];
    if (fields.every((f) => JSON.stringify(held[f]) === JSON.stringify(fresh[f]))) return false;
    await ctx.db.replace("fixtures", _id, fresh);
  }
  return true;
}

/**
 * What is being played whose id begins with `prefix`, told by one source: of the tiers the
 * screens follow (`minor` undefined) or of the lower ones (true).
 */
export function underWay(ctx: QueryCtx, prefix: string, minor: true | undefined) {
  return ctx.db
    .query("fixtures")
    .withIndex("by_minor_and_status_and_key", (q) =>
      q.eq("minor", minor).eq("status", "live").gte("key", prefix).lt("key", `${prefix}\uffff`),
    );
}

/**
 * The matches of some events from `from` to `to` that are not being played, whole, the latest
 * first, one read after the other as they are asked for. Asked for by hand from further back
 * than the rows reach, they are looked for among the matches themselves.
 */
export async function* matchesOf(
  ctx: QueryCtx,
  events: Set<string>,
  { from, to, now }: { from: number; to: number; now: number },
) {
  if (from < now - KEPT) {
    const rows = await ctx.db
      .query("matches")
      .withIndex("by_minor_and_live_and_at", (q) =>
        q.eq("minor", undefined).eq("live", false).gte("at", from).lte("at", to),
      )
      .order("desc")
      .take(1500);
    for (const row of rows) if (events.has(row.doc.tournamentId)) yield row;
    return;
  }
  const rows: Doc<"fixtures">[] = [];
  for (const event of events)
    rows.push(
      ...(await ctx.db
        .query("fixtures")
        .withIndex("by_tournamentId_and_at", (q) =>
          q.eq("tournamentId", event).gte("at", from).lte("at", to),
        )
        .take(1000)),
    );
  for (const { key } of rows.filter((row) => row.status !== "live").sort((a, b) => b.at - a.at)) {
    const match = await ctx.db
      .query("matches")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first();
    if (match) yield match;
  }
}

/** Rows let go in one step. */
const AT_ONCE = 1000;

/** Lets go of the rows of matches long over; once a day (`crons.ts`). */
export const forget = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const source = await ctx.db.query("source").first();
    if (source?.kind !== "live" || source.loading) return null;
    let gone = 0;
    for (const status of ["finished", "scheduled"] as const) {
      const old = await ctx.db
        .query("fixtures")
        .withIndex("by_status_and_at", (q) => q.eq("status", status).lt("at", Date.now() - KEPT))
        .take(AT_ONCE);
      for (const row of old) await ctx.db.delete("fixtures", row._id);
      gone = Math.max(gone, old.length);
    }
    if (gone === AT_ONCE) await ctx.scheduler.runAfter(0, internal.fixtures.forget, {});
    return null;
  },
});

/** The matches read by `fill`, in this order: being played or not, of the lower tiers or not. */
const PARTS = [
  { live: true, minor: undefined },
  { live: true, minor: true },
  { live: false, minor: undefined },
  { live: false, minor: true },
] as const;

/**
 * Gives every match of the weeks around now its row, a page after the other: once, for the
 * matches written before there were rows (2026-12-22). A row that is right already is not
 * written, so a run cut short is started again, or carried on with the last run's arguments:
 *
 *     npx convex run fixtures:fill
 */
export const fill = internalMutation({
  args: {
    part: v.optional(v.number()),
    cursor: v.optional(v.union(v.string(), v.null())),
    /** From when on, in milliseconds: the same for every page, as a cursor holds for one range. */
    since: v.optional(v.number()),
    /** How many matches were read, and rows written, so far. */
    read: v.optional(v.number()),
    written: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { part = 0, cursor = null, since = Date.now() - KEPT, read = 0, written = 0 } = args;
    const of = PARTS[part];
    if (!of) {
      console.log(`fixtures: ${read} matches read, ${written} rows written`);
      return null;
    }
    const page = await ctx.db
      .query("matches")
      .withIndex("by_minor_and_live_and_at", (q) => {
        const some = q.eq("minor", of.minor).eq("live", of.live);
        return of.live ? some : some.gte("at", since);
      })
      .paginate({ numItems: 200, cursor });
    let changed = 0;
    for (const match of page.page) {
      if (await write(ctx, match.key, short(match, since))) changed++;
    }
    await ctx.scheduler.runAfter(0, internal.fixtures.fill, {
      part: page.isDone ? part + 1 : part,
      cursor: page.isDone ? null : page.continueCursor,
      since,
      read: read + page.page.length,
      written: written + changed,
    });
    return null;
  },
});
