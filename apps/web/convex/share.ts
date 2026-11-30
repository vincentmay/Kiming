// Shared pages: what a link to a match, a team, a player, an event, a club, a comparison, a
// ranking or a season says in a preview, and the picture it shows. The page's addresses are
// answered by the site (apps/web/functions), which asks here; the picture is drawn by
// shareRender.ts, on demand or ahead of time (`wanted`, `stale`).
import { RATED } from "@bearing/domain/rating";
import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { type ShareCard, Reader, cardOf, fingerprint } from "./shareCard";

const kind = v.union(
  v.literal("match"),
  v.literal("team"),
  v.literal("player"),
  v.literal("tournament"),
  v.literal("org"),
  v.literal("compare"),
  v.literal("ranking"),
  v.literal("season"),
);

export const card = internalQuery({
  args: { kind, id: v.string(), now: v.number() },
  returns: v.union(v.null(), v.object({ card: v.any(), hash: v.string() })),
  handler: async (ctx, { kind, id, now }) => {
    const source = await ctx.db.query("source").first();
    if (!source || source.loading) return null;
    const found: ShareCard | null = await cardOf(new Reader(ctx, now), kind, id);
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

// ---- Drawn ahead ----
//
// A preview is asked for by a site that waits a few seconds at most, and the first drawing of a
// card takes longer than that, mostly fetching its pictures. So the cards most likely to be
// shared are drawn before anyone asks (`shareRender.ahead`, every two hours): what accounts
// follow, each rated game's best teams, the matches of today and those being played, and the
// events under way. Only a card whose picture is missing or says something else is drawn.

const item = v.object({ kind, id: v.string() });
type Item = typeof item.type;

/** Each rated game's best teams drawn ahead. */
const TOP = 30;
/** Follows read, at most: every account's together. */
const FOLLOWS = 500;
/** How far ahead the matches drawn ahead reach: those of the next day. */
const SOON = 24 * 3_600_000;

/**
 * The pages to keep a picture ready for, most likely shared first: the matches being played and
 * due within a day, then what accounts follow, the events under way, and each rated game's best
 * teams. Nothing on sample data.
 */
export const wanted = internalQuery({
  args: { now: v.number() },
  returns: v.array(item),
  handler: async (ctx, { now }) => {
    const source = await ctx.db.query("source").first();
    if (!source || source.loading || source.kind !== "live") return [];
    const out: Item[] = [];
    const seen = new Set<string>();
    const add = (kind: Item["kind"], id: string) => {
      const key = `${kind}:${id}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ kind, id });
    };
    const live = await ctx.db
      .query("matches")
      .withIndex("by_minor_and_live_and_at", (q) => q.eq("minor", undefined).eq("live", true))
      .take(100);
    const soon = await ctx.db
      .query("matches")
      .withIndex("by_minor_and_live_and_at", (q) =>
        q
          .eq("minor", undefined)
          .eq("live", false)
          .gte("at", now)
          .lt("at", now + SOON),
      )
      .take(200);
    // A round of chess is dozens of boards at once, each shared rarely: its event is drawn
    // ahead, its boards when someone shares one.
    const boards = (key: string) => key.startsWith("lichess-");
    for (const m of [...live, ...soon]) if (!boards(m.key)) add("match", m.key);
    const follows = await ctx.db.query("follows").take(FOLLOWS);
    for (const f of follows) {
      if (f.kind === "team" || f.kind === "player") add(f.kind, f.target);
      else if (f.kind === "tournament") add("tournament", f.target);
      else if (f.kind === "organization") add("org", f.target);
    }
    // The events under way are those of these matches: read from the matches already at hand,
    // not from the events themselves, which are large.
    for (const m of [...live, ...soon]) add("tournament", m.doc.tournamentId);
    for (const game of RATED) {
      const best = await ctx.db
        .query("ratings")
        .withIndex("by_game_and_rank", (q) => q.eq("game", game).gte("rank", 1))
        .take(TOP);
      for (const r of best) add("team", r.team);
    }
    return out;
  },
});

/**
 * Of the pages named, those whose picture is missing or out of date, with the card to draw. One
 * reader for all of them, so that what they share (the games, the matches ahead, a team in
 * several matches) is read once.
 */
export const stale = internalQuery({
  args: { items: v.array(item), now: v.number() },
  returns: v.array(v.object({ key: v.string(), hash: v.string(), card: v.any() })),
  handler: async (ctx, { items, now }) => {
    const reader = new Reader(ctx, now);
    const out = [];
    for (const { kind, id } of items.slice(0, 60)) {
      const found = await cardOf(reader, kind, id);
      if (!found) continue;
      const key = `${kind}:${id}`;
      const hash = fingerprint(found);
      const row = await ctx.db
        .query("shareImages")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      if (row?.hash !== hash) out.push({ key, hash, card: found });
    }
    return out;
  },
});
