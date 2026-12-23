// What has changed of what the snapshot of the world says (`edge.ts`).
//
// Putting the snapshot together reads every event, team, player and match of the last weeks. So
// it is done once a day, and in between only what changed since is read and laid over it: a few
// rows instead of ten thousand. For that every change to one of the snapshot's tables is noted in
// `changes`, in the same step that makes it, by the three writers here. Everything that writes
// one of these tables on real data goes through them (`changes.test.ts` holds it to that): a
// change that is not noted is not seen until the next day. They also keep the short rows of the
// matches and the events in step with them (`fixtures.ts`).
import type { WorldPart } from "@bearing/domain/freshness";
import { eventsSince, matchesSince } from "@bearing/domain/freshness";
import type { WithoutSystemFields } from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { type MutationCtx, internalMutation, internalQuery } from "./_generated/server";
import { follow, followEvent } from "./fixtures";
import { boardless, light, peopleOf } from "./world";
import { DAY } from "@bearing/domain/days";

/** The tables the snapshot is made of. */
type Shown =
  | "matches"
  | "tournaments"
  | "competitors"
  | "stints"
  | "organizations"
  | "rankings"
  | "disciplines";

type Fields<T extends Shown> = WithoutSystemFields<Doc<T>>;
type Kind = Doc<"changes">["kind"];
/** A row before and after a change; null where there was or is none. */
type Both<T extends Shown> = [Fields<T> | null, Fields<T> | null];

/** A new row of one of the snapshot's tables. */
export async function insertShown<T extends Shown>(ctx: MutationCtx, table: T, fields: Fields<T>) {
  await ctx.db.insert(table, fields as never);
  await note(ctx, table, null, fields);
}

/** Some fields of a row, `row` being the row as it is: read again if it was written since. */
export async function patchShown<T extends Shown>(
  ctx: MutationCtx,
  table: T,
  row: Doc<T>,
  fields: Partial<Fields<T>>,
) {
  await ctx.db.patch(table, row._id, fields as never);
  await note(ctx, table, row, { ...row, ...fields });
}

/** A row taken out. */
export async function deleteShown<T extends Shown>(ctx: MutationCtx, table: T, row: Doc<T>) {
  await ctx.db.delete(table, row._id);
  await note(ctx, table, row, null);
}

/** A match as the snapshot has it, or null where it has none: it is live, minor or long over. */
function shownMatch(row: Fields<"matches"> | null, since: number) {
  return row && !row.minor && !row.live && row.at >= since ? light(row.doc) : null;
}

/** An event as the snapshot has it, or null where it has none. */
function shownEvent(row: Fields<"tournaments"> | null, since: string) {
  return row && !row.minor && (row.end ?? row.doc.end) >= since ? row.doc : null;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Notes a change where the snapshot says something else because of it. */
async function note(ctx: MutationCtx, table: Shown, was: object | null, is: object | null) {
  const write = (kind: Kind, key: string) => ctx.db.insert("changes", { kind, key });
  switch (table) {
    case "matches": {
      const [a, b] = [was, is] as Both<"matches">;
      await follow(ctx, a, b);
      const since = matchesSince(Date.now());
      if (!same(shownMatch(a, since), shownMatch(b, since))) await write("match", (a ?? b)!.key);
      return;
    }
    case "tournaments": {
      const [a, b] = [was, is] as Both<"tournaments">;
      await followEvent(ctx, a, b);
      const since = eventsSince(Date.now());
      const [before, after] = [shownEvent(a, since), shownEvent(b, since)];
      if (same(before, after)) return;
      await write("event", (a ?? b)!.key);
      // Whoever joins an event may have been in the store for years, and nothing about them
      // changes; the snapshot has them from now on, a team with its players.
      const had = new Set(before?.participantIds);
      for (const key of new Set(after?.participantIds)) if (!had.has(key)) await write("side", key);
      return;
    }
    case "competitors": {
      const [a, b] = [was, is] as Both<"competitors">;
      if (!a) {
        await write("side", b!.key);
        // The first anyone knows of a game: from now on it is offered (`knownGames`).
        const known = await ctx.db
          .query("competitors")
          .withIndex("by_doc_discipline", (q) => q.eq("doc.discipline", b!.doc.discipline))
          .take(2);
        if (known.length < 2) await write("base", "");
      } else if (!same(a.doc, b?.doc)) await write("person", a.key);
      return;
    }
    case "stints": {
      const [a, b] = [was, is] as Both<"stints">;
      if (!same(a?.doc, b?.doc)) await write("stint", (a ?? b)!.key);
      return;
    }
    default:
      // The small tables, which are read whole.
      await write("base", "");
  }
}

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
      const row = await ctx.db
        .query("matches")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      const doc = shownMatch(row, matchesSince(now));
      if (doc) part.matches.push(boardless(doc, now));
      else part.gone.matches.push(key);
    }
    for (const key of keys("event")) {
      const row = await ctx.db
        .query("tournaments")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      const doc = shownEvent(row, eventsSince(now));
      if (doc) part.tournaments.push(doc);
      else part.gone.tournaments.push(key);
    }
    const others = keys("person");
    for (const key of keys("stint")) {
      const row = await ctx.db
        .query("stints")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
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
