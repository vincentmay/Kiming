// What has changed of what the snapshot of the world says (`lib/world/snapshot.ts`).
//
// Putting the snapshot together reads every event, team, player and match of the last weeks. So
// it is done once a day, and in between only what changed since is read and laid over it: a few
// rows instead of ten thousand. For that every change to one of the snapshot's tables is noted in
// `changes`, in the same step that makes it, by the three writers here. Everything that writes
// one of these tables on real data goes through them (`changes.test.ts` holds it to that): a
// change that is not noted is not seen until the next day. They also keep the short rows of the
// matches and the events in step with them (`fixtures.ts`).
import type { WithoutSystemFields } from "convex/server";
import { eventsSince, matchesSince } from "@bearing/domain/freshness";
import type { Doc } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { same } from "../compare";
import { light } from "../world/light";
import { follow, followEvent } from "./fixtures";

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

export type Kind = Doc<"changes">["kind"];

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
export function shownMatch(row: Fields<"matches"> | null, since: number) {
  return row && !row.minor && !row.live && row.at >= since ? light(row.doc) : null;
}

/** An event as the snapshot has it, or null where it has none. */
export function shownEvent(row: Fields<"tournaments"> | null, since: string) {
  return row && !row.minor && (row.end ?? row.doc.end) >= since ? row.doc : null;
}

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
