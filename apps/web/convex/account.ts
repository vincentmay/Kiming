import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id, TableNames } from "./_generated/dataModel";
import { type MutationCtx, internalMutation, mutation } from "./_generated/server";
import { signedIn } from "./lib/caller";

/**
 * Deleting an account. Everything an account holds here is kept under its identity's token
 * identifier (`follows.ts`, `caller`), in the tables below and nowhere else, and deleting goes
 * through all of them. The account itself is Clerk's: the app clears this store first, while
 * still signed in, then asks Clerk to delete the user. An account deleted anywhere else (in
 * Clerk's dashboard, or a deletion that stopped half-way) is cleared through Clerk's webhook
 * (`clerk.ts`).
 *
 * Every table with a `user` field must be named here; a test reads the schema to make sure.
 */
export const ACCOUNT_TABLES = [
  "follows",
  "watchLater",
  "calendars",
  "devices",
  "alertDefaults",
  "matchNotify",
  "alerts",
] as const satisfies readonly TableNames[];

type AccountTable = (typeof ACCOUNT_TABLES)[number];

/**
 * Rows deleted in one transaction. An account holds a few hundred at most, besides the record
 * of the alerts sent to it; what does not fit is deleted by the next run, scheduled at once.
 */
const BATCH = 2000;

/** Up to `n` of the account's rows in one table, by the table's index on the account. */
async function idsOf(
  ctx: MutationCtx,
  table: AccountTable,
  user: string,
  n: number,
): Promise<Id<AccountTable>[]> {
  const rows = await (() => {
    switch (table) {
      case "follows":
      case "watchLater":
      case "calendars":
      case "devices":
      case "alertDefaults":
      case "matchNotify":
        return ctx.db
          .query(table)
          .withIndex("by_user", (q) => q.eq("user", user))
          .take(n);
      case "alerts":
        return ctx.db
          .query("alerts")
          .withIndex("by_user_and_key", (q) => q.eq("user", user))
          .take(n);
    }
  })();
  return rows.map((row) => row._id);
}

/** Deletes up to a batch of the account's rows. True once nothing of it is left. */
export async function eraseSome(ctx: MutationCtx, user: string): Promise<boolean> {
  let room = BATCH;
  for (const table of ACCOUNT_TABLES) {
    // One more than there is room for: whether the table has more is known without asking again.
    const ids = await idsOf(ctx, table, user, room + 1);
    for (const id of ids.slice(0, room)) await ctx.db.delete(id);
    if (ids.length > room) return false;
    room -= ids.length;
  }
  return true;
}

/** Deletes the account's rows, and has whatever did not fit deleted right after. */
async function eraseAll(ctx: MutationCtx, user: string): Promise<void> {
  if (!(await eraseSome(ctx, user))) {
    await ctx.scheduler.runAfter(0, internal.account.eraseUser, { user });
  }
}

/**
 * Deletes everything the signed-in account holds here: what it follows with the alert switches
 * and the lower tiers of each, what it keeps to watch later, its calendar and the calendar's
 * choices, its alert defaults, its devices and the record of the alerts sent to it. The app
 * calls it before Clerk deletes the account. Nothing of anyone else is read or touched.
 */
export const erase = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await eraseAll(ctx, await signedIn(ctx));
    return null;
  },
});

/** The same for an identity the backend names itself: Clerk's webhook, or a run that goes on. */
export const eraseUser = internalMutation({
  args: { user: v.string() },
  returns: v.null(),
  handler: async (ctx, { user }) => {
    await eraseAll(ctx, user);
    return null;
  },
});
