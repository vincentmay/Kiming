import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/** The account that asks, or null when nobody is signed in. */
export async function caller(ctx: QueryCtx | MutationCtx): Promise<string | null> {
  return (await ctx.auth.getUserIdentity())?.tokenIdentifier ?? null;
}

/** The account that asks; refuses with `why` when nobody is signed in. */
export async function signedIn(
  ctx: MutationCtx,
  why = "Sign in to keep what you follow on every device.",
): Promise<string> {
  const user = await caller(ctx);
  if (!user) throw new ConvexError(why);
  return user;
}
