import type { Mark } from "@bearing/domain";
import { ConvexError, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { type MutationCtx, type QueryCtx, mutation, query } from "./_generated/server";
import { mark } from "./lib/validators";
import { caller, signedIn } from "./lib/caller";

/**
 * What a signed-in viewer keeps to watch later: a match, or a team, a player or an event from a
 * moment on. The screens keep those results from the viewer (`@bearing/domain` veil.ts) and
 * the alerts send none of them (`alerts.ts`). Kept here so that a mark set on one device holds
 * on the others. Every function works on the caller's own rows and nobody else's.
 */

/** More than anyone keeps by hand; a ceiling so that an account cannot be used as storage. */
export const LIMIT = 500;
/** The matches a team or event mark carries as still open when it was set. */
const OPEN = 50;

export function markOf(row: Doc<"watchLater">): Mark {
  return {
    kind: row.kind,
    id: row.target,
    since: row.since,
    ...(row.open ? { open: row.open } : {}),
    ...(row.watched ? { watched: true } : {}),
  };
}

export async function marksOf(ctx: QueryCtx | MutationCtx, user: string) {
  return ctx.db
    .query("watchLater")
    .withIndex("by_user", (q) => q.eq("user", user))
    .take(LIMIT);
}

function check(m: Mark) {
  if (m.id.length > 200 || m.since.length > 40 || (m.open?.length ?? 0) > OPEN)
    throw new ConvexError("That cannot be kept to watch later.");
  if (m.open?.some((id) => id.length > 200))
    throw new ConvexError("That cannot be kept to watch later.");
}

async function find(ctx: MutationCtx, user: string, m: Pick<Mark, "kind" | "id">) {
  return ctx.db
    .query("watchLater")
    .withIndex("by_user_and_kind_and_target", (q) =>
      q.eq("user", user).eq("kind", m.kind).eq("target", m.id),
    )
    .first();
}

/** The caller's marks, or null when nobody is signed in. */
export const list = query({
  args: {},
  returns: v.union(v.null(), v.array(mark)),
  handler: async (ctx): Promise<Mark[] | null> => {
    const user = await caller(ctx);
    if (!user) return null;
    return (await marksOf(ctx, user)).map(markOf);
  },
});

/** Keep something to watch later, or change how it is kept: one row for each thing. */
export const set = mutation({
  args: { mark },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await signedIn(ctx);
    check(args.mark);
    const { kind, id, since, open, watched } = args.mark;
    const existing = await find(ctx, user, args.mark);
    if (existing) {
      await ctx.db.replace("watchLater", existing._id, {
        user,
        kind,
        target: id,
        since,
        open,
        watched,
      });
      return null;
    }
    if ((await marksOf(ctx, user)).length >= LIMIT)
      throw new ConvexError(`An account can keep up to ${LIMIT} things to watch later.`);
    await ctx.db.insert("watchLater", { user, kind, target: id, since, open, watched });
    return null;
  },
});

/** Keep several at once, as `set` does one: a whole event's results shown at one press. */
export const setMany = mutation({
  args: { marks: v.array(mark) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await signedIn(ctx);
    const rows = await marksOf(ctx, user);
    const have = new Map(rows.map((r) => [`${r.kind}:${r.target}`, r._id]));
    const marks = new Map(args.marks.map((m) => [`${m.kind}:${m.id}`, m]));
    if (have.size + [...marks.keys()].filter((key) => !have.has(key)).length > LIMIT)
      throw new ConvexError(`An account can keep up to ${LIMIT} things to watch later.`);
    for (const [key, m] of marks) {
      check(m);
      const { kind, id, since, open, watched } = m;
      const row = { user, kind, target: id, since, open, watched };
      const existing = have.get(key);
      if (existing) await ctx.db.replace("watchLater", existing, row);
      else await ctx.db.insert("watchLater", row);
    }
    return null;
  },
});

/** Let go of several marks of one kind at once, as `remove` does of one. */
export const removeMany = mutation({
  args: { kind: mark.fields.kind, ids: v.array(v.string()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await signedIn(ctx);
    const gone = new Set(args.ids);
    for (const row of await marksOf(ctx, user))
      if (row.kind === args.kind && gone.has(row.target))
        await ctx.db.delete("watchLater", row._id);
    return null;
  },
});

/** Let go of a mark: what it kept back shows again. */
export const remove = mutation({
  args: { kind: mark.fields.kind, id: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await signedIn(ctx);
    const existing = await find(ctx, user, args);
    if (existing) await ctx.db.delete("watchLater", existing._id);
    return null;
  },
});

/**
 * Carry marks set on a device into the account. Called once after signing in: what the device
 * had is added to what the account has, and nothing the account has is changed.
 */
export const merge = mutation({
  args: { marks: v.array(mark) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await signedIn(ctx);
    const rows = await marksOf(ctx, user);
    const have = new Set(rows.map((r) => `${r.kind}:${r.target}`));
    let room = LIMIT - rows.length;
    for (const m of args.marks) {
      const key = `${m.kind}:${m.id}`;
      if (room <= 0 || have.has(key)) continue;
      try {
        check(m);
      } catch {
        continue;
      }
      await ctx.db.insert("watchLater", {
        user,
        kind: m.kind,
        target: m.id,
        since: m.since,
        open: m.open,
        watched: m.watched,
      });
      have.add(key);
      room--;
    }
    return null;
  },
});
