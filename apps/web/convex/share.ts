// Shared pages: what a link to a match, a team, a player or an event says in a preview, and the
// picture it shows. The page's addresses are answered by the site (apps/web/functions), which
// asks here; the picture is drawn by shareRender.ts.
import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { type ShareCard, cardOf, fingerprint } from "./shareCard";

export const card = internalQuery({
  args: {
    kind: v.union(
      v.literal("match"),
      v.literal("team"),
      v.literal("player"),
      v.literal("tournament"),
    ),
    id: v.string(),
  },
  returns: v.union(v.null(), v.object({ card: v.any(), hash: v.string() })),
  handler: async (ctx, { kind, id }) => {
    const source = await ctx.db.query("source").first();
    if (!source || source.loading) return null;
    const found: ShareCard | null = await cardOf(ctx, kind, id);
    return found ? { card: found, hash: fingerprint(found) } : null;
  },
});

/** The picture drawn last for a page, if any. */
export const kept = internalQuery({
  args: { key: v.string() },
  returns: v.union(
    v.null(),
    v.object({ hash: v.string(), file: v.id("_storage"), at: v.number() }),
  ),
  handler: async (ctx, { key }) => {
    const row = await ctx.db
      .query("shareImages")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first();
    return row ? { hash: row.hash, file: row.file, at: row.at } : null;
  },
});

/** Keep a newly drawn picture in place of the old one, whose file goes. */
export const keep = internalMutation({
  args: { key: v.string(), hash: v.string(), file: v.id("_storage") },
  returns: v.null(),
  handler: async (ctx, { key, hash, file }) => {
    const row = await ctx.db
      .query("shareImages")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first();
    if (row) {
      if (row.file !== file) await ctx.storage.delete(row.file);
      await ctx.db.patch("shareImages", row._id, { hash, file, at: Date.now() });
    } else await ctx.db.insert("shareImages", { key, hash, file, at: Date.now() });
    return null;
  },
});
