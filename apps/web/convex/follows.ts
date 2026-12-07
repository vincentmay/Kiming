import type { Follow } from "@bearing/domain";
import { ConvexError, v } from "convex/values";
import { type MutationCtx, type QueryCtx, mutation, query } from "./_generated/server";
import { follow } from "./validators";

/**
 * What a signed-in viewer follows. This is all an account holds here, with the address of its
 * calendar if it asked for one (`calendars.ts`), the devices it gets alerts on (`alerts.ts`) and
 * what it keeps to watch later (`watchLater.ts`): no profile, no history. Every function works on the caller's own rows and nobody else's.
 */

/** More than anyone follows by hand; a ceiling so that an account cannot be used as storage. */
const LIMIT = 500;

export async function caller(ctx: QueryCtx | MutationCtx): Promise<string | null> {
  return (await ctx.auth.getUserIdentity())?.tokenIdentifier ?? null;
}

export async function signedIn(ctx: MutationCtx): Promise<string> {
  const user = await caller(ctx);
  if (!user) throw new ConvexError("Sign in to keep what you follow on every device.");
  return user;
}

async function rowsOf(ctx: QueryCtx | MutationCtx, user: string) {
  return ctx.db
    .query("follows")
    .withIndex("by_user", (q) => q.eq("user", user))
    .take(LIMIT);
}

/** The caller's follows, or null when nobody is signed in. */
export const list = query({
  args: {},
  returns: v.union(v.null(), v.array(follow)),
  handler: async (ctx): Promise<Follow[] | null> => {
    const user = await caller(ctx);
    if (!user) return null;
    return (await rowsOf(ctx, user)).map((r) => ({
      kind: r.kind,
      id: r.target,
      ...(r.minor ? { minor: true } : {}),
    }));
  },
});

/** Follow something, or stop following it. */
export const toggle = mutation({
  args: { follow },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await signedIn(ctx);
    const { kind, id } = args.follow;
    if (id.length > 200) throw new ConvexError("That is not something that can be followed.");
    const existing = await ctx.db
      .query("follows")
      .withIndex("by_user_and_kind_and_target", (q) =>
        q.eq("user", user).eq("kind", kind).eq("target", id),
      )
      .first();
    if (existing) {
      await ctx.db.delete("follows", existing._id);
      return null;
    }
    if ((await rowsOf(ctx, user)).length >= LIMIT) {
      throw new ConvexError(`An account can follow up to ${LIMIT} things.`);
    }
    await ctx.db.insert("follows", { user, kind, target: id, ...minorOf(args.follow) });
    return null;
  },
});

/** Whether a follow takes in the lower tiers: a whole game's only, and only where asked. */
function minorOf(f: Follow): { minor?: true } {
  return f.kind === "discipline" && f.minor ? { minor: true } : {};
}

/**
 * A followed game with its events of tiers C and D as well as its big ones, or without them
 * again (`takesIn` in the domain). Live, the alerts and the calendar all read it.
 */
export const setMinor = mutation({
  args: { id: v.string(), minor: v.boolean() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await signedIn(ctx);
    const row = await ctx.db
      .query("follows")
      .withIndex("by_user_and_kind_and_target", (q) =>
        q.eq("user", user).eq("kind", "discipline").eq("target", args.id),
      )
      .first();
    if (!row) throw new ConvexError("Follow the game first.");
    await ctx.db.patch("follows", row._id, { minor: args.minor || undefined });
    return null;
  },
});

/**
 * Carry follows made on a device into the account. Called once after signing in: what the
 * device had is added to what the account has, and nothing is taken away.
 */
export const merge = mutation({
  args: { follows: v.array(follow) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await signedIn(ctx);
    const rows = await rowsOf(ctx, user);
    const have = new Set(rows.map((r) => `${r.kind}:${r.target}`));
    let room = LIMIT - rows.length;
    for (const f of args.follows) {
      const key = `${f.kind}:${f.id}`;
      if (room <= 0 || have.has(key) || f.id.length > 200) continue;
      await ctx.db.insert("follows", { user, kind: f.kind, target: f.id, ...minorOf(f) });
      have.add(key);
      room--;
    }
    return null;
  },
});

/** Remove everything this account holds here. */
export const clear = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const user = await signedIn(ctx);
    for (const row of await rowsOf(ctx, user)) await ctx.db.delete("follows", row._id);
    // The calendar's address goes too: it would only show an empty calendar to whoever has it.
    const calendars = await ctx.db
      .query("calendars")
      .withIndex("by_user", (q) => q.eq("user", user))
      .take(10);
    for (const row of calendars) await ctx.db.delete("calendars", row._id);
    // What it kept to watch later.
    const later = await ctx.db
      .query("watchLater")
      .withIndex("by_user", (q) => q.eq("user", user))
      .take(500);
    for (const row of later) await ctx.db.delete("watchLater", row._id);
    // And the alerts: the devices they went to, the account's own defaults, what was sent.
    const devices = await ctx.db
      .query("devices")
      .withIndex("by_user", (q) => q.eq("user", user))
      .take(50);
    for (const row of devices) await ctx.db.delete("devices", row._id);
    const defaults = await ctx.db
      .query("alertDefaults")
      .withIndex("by_user", (q) => q.eq("user", user))
      .take(10);
    for (const row of defaults) await ctx.db.delete("alertDefaults", row._id);
    const asked = await ctx.db
      .query("matchNotify")
      .withIndex("by_user", (q) => q.eq("user", user))
      .take(500);
    for (const row of asked) await ctx.db.delete("matchNotify", row._id);
    const sent = await ctx.db
      .query("alerts")
      .withIndex("by_user_and_key", (q) => q.eq("user", user))
      .take(2000);
    for (const row of sent) await ctx.db.delete("alerts", row._id);
    return null;
  },
});
