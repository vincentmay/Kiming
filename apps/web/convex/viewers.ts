import { v } from "convex/values";
import { internalMutation } from "./_generated/server";

/** The sign that a person is looking; what it is for says `lib/store/viewers.ts`. */

/** A sign this soon after the one written last is not written again: it would change nothing. */
const AGAIN = 60_000;

/** A person is looking. Asked for by `/here` (`http.ts`). */
export const seen = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const now = Date.now();
    const row = await ctx.db.query("viewers").first();
    if (!row) await ctx.db.insert("viewers", { at: now });
    else if (now - row.at >= AGAIN) await ctx.db.patch("viewers", row._id, { at: now });
    return null;
  },
});
