// The pictures of shared pages: which pages have one of their own, and which picture that is.
//
// A preview's words are read from the store as they are asked for (`seo.page`). Its picture is
// not drawn then: anyone may ask for any page, and a drawing costs far more than asking. A
// bounded set of pages worth sharing is drawn ahead instead (`wanted`, `shareRender.ahead`),
// at most so many a run, and every other page shows the standing picture of its kind. The
// pictures lie in the bucket behind `HISTORY_HOST`, each under an address of its own
// (`@bearing/domain/share`); the store only notes which one a page has.
import { NAMED, REDRAWN, type ShareKind } from "@bearing/domain/share";
import { SEASONS } from "@bearing/domain/seasons";
import { RATED } from "@bearing/domain/rating";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  type MutationCtx,
  type QueryCtx,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { Reader, cardOf, drawn, fingerprint } from "./shareCard";

/** The kinds of page a picture is drawn for: a comparison, of any two, always shows the standing one. */
export const drawnKind = v.union(
  v.literal("match"),
  v.literal("team"),
  v.literal("player"),
  v.literal("tournament"),
  v.literal("org"),
  v.literal("ranking"),
  v.literal("season"),
);

const keyOf = (kind: ShareKind, id: string) => `${kind}:${id}`;

async function rowOf(ctx: QueryCtx, key: string): Promise<Doc<"shareImages"> | null> {
  return ctx.db
    .query("shareImages")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first();
}

/** The picture a page has at `now`, by its fingerprint; undefined where the standing one is shown. */
export async function pictureOf(
  ctx: QueryCtx,
  kind: ShareKind,
  id: string,
  now: number,
): Promise<string | undefined> {
  const row = await rowOf(ctx, keyOf(kind, id));
  return row && !row.file && row.at > now - NAMED * 1000 ? row.hash : undefined;
}

/** A row goes, and with it the file that the pictures had in the store's own storage before. */
async function drop(ctx: MutationCtx, row: Doc<"shareImages">) {
  if (row.file && (await ctx.db.system.get("_storage", row.file)))
    await ctx.storage.delete(row.file);
  await ctx.db.delete("shareImages", row._id);
}

/** Note the picture just put into the bucket as the page's. */
export const keep = internalMutation({
  args: { kind: drawnKind, id: v.string(), hash: v.string() },
  returns: v.null(),
  handler: async (ctx, { kind, id, hash }) => {
    const key = keyOf(kind, id);
    const row = await rowOf(ctx, key);
    if (row) await drop(ctx, row);
    await ctx.db.insert("shareImages", { key, hash, at: Date.now() });
    return null;
  },
});

/** Rows looked at by one step of the two below. */
const STEP = 100;

/** Forget the pictures no page names any more (`NAMED`); the bucket lets them go by itself. */
export const forget = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const old = await ctx.db
      .query("shareImages")
      .withIndex("by_at", (q) => q.lt("at", Date.now() - NAMED * 1000))
      .take(STEP);
    for (const row of old) await drop(ctx, row);
    return null;
  },
});

const item = v.object({ kind: drawnKind, id: v.string() });
type Item = typeof item.type;

/** Each rated game's best teams drawn ahead. */
const TOP = 30;
/** Follows read, at most: every account's together. */
const FOLLOWS = 500;
/** How far around now the matches drawn ahead reach: those of the next day, and what has just
 * been played, whose picture then says how it went. */
const SOON = 24 * 3_600_000;
const JUST = 24 * 3_600_000;
/** What an address in the bucket may hold: a page called anything else shows its standing picture. */
const PLAIN = /^[A-Za-z0-9_-]{1,120}$/;

/**
 * The pages to keep a picture ready for, most likely shared first. Nothing on sample data.
 *
 * - `matches`: the matches being played, due within a day or just over, and their events.
 * - `pages`: what accounts follow, each rated game's best teams, the games' rankings and the
 *   seasons under way. They change by the day, and are looked at less often.
 */
export const wanted = internalQuery({
  args: { what: v.union(v.literal("matches"), v.literal("pages")), now: v.number() },
  returns: v.array(item),
  handler: async (ctx, { what, now }) => {
    const source = await ctx.db.query("source").first();
    if (!source || source.loading || source.kind !== "live") return [];
    const out: Item[] = [];
    const seen = new Set<string>();
    const add = (kind: Item["kind"], id: string) => {
      const key = keyOf(kind, id);
      if (seen.has(key) || !PLAIN.test(id)) return;
      seen.add(key);
      out.push({ kind, id });
    };
    if (what === "matches") {
      const between = (live: boolean, from: number, to: number) =>
        ctx.db
          .query("matches")
          .withIndex("by_minor_and_live_and_at", (q) =>
            q.eq("minor", undefined).eq("live", live).gte("at", from).lt("at", to),
          );
      const live = await between(true, 0, Infinity).take(100);
      const next = await between(false, now, now + SOON).take(150);
      const over = await between(false, now - JUST, now)
        .order("desc")
        .take(100);
      // A round of chess is dozens of boards at once, each shared rarely: its event is drawn
      // ahead, and its boards show the standing picture.
      const all = [...live, ...next, ...over].filter((m) => !m.doc.withdrawn);
      for (const m of all) if (!m.key.startsWith("lichess-")) add("match", m.key);
      // The events under way are those of these matches: read from the matches already at
      // hand, not from the events themselves, which are large.
      for (const m of all) add("tournament", m.doc.tournamentId);
      return out;
    }
    const follows = await ctx.db.query("follows").take(FOLLOWS);
    for (const f of follows) {
      if (f.kind === "team" || f.kind === "player") add(f.kind, f.target);
      else if (f.kind === "tournament") add("tournament", f.target);
      else if (f.kind === "organization") add("org", f.target);
    }
    for (const d of await ctx.db.query("disciplines").take(20)) add("ranking", d.doc.id);
    const today = new Date(now).toISOString().slice(0, 10);
    for (const s of SEASONS) if ((s.steps.at(-1)?.end ?? "") >= today) add("season", s.id);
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

/** Pages whose cards are read together, in one query. */
export const TOGETHER = 60;

/**
 * Of the pages named, those whose picture is missing, says something else by now or is due to be
 * drawn again (`REDRAWN`), with what to draw. One reader for all of them, so that what they
 * share (the games, the matches ahead, a team in several matches) is read once. A match being
 * played keeps the picture it has.
 */
export const stale = internalQuery({
  args: { items: v.array(item), now: v.number() },
  returns: v.array(v.object({ kind: drawnKind, id: v.string(), hash: v.string(), card: v.any() })),
  handler: async (ctx, { items, now }) => {
    const reader = new Reader(ctx, now);
    const out = [];
    for (const { kind, id } of items.slice(0, TOGETHER)) {
      const found = await cardOf(reader, kind, id);
      if (!found) continue;
      const row = await rowOf(ctx, keyOf(kind, id));
      const good = row && !row.file && row.at > now - REDRAWN * 1000;
      if (good && kind === "match" && found.state === "live") continue;
      const card = drawn(found);
      const hash = fingerprint(card);
      if (!good || row.hash !== hash) out.push({ kind, id, hash, card });
    }
    return out;
  },
});

/**
 * Once, by hand, after the pictures have moved to the bucket: the files they had in the store's
 * storage go, and their rows, `STEP` at a time until none is left. Only a file one of these rows
 * names is touched. With `dry` it only says what the first step would take.
 */
export const clearFiles = internalMutation({
  args: { dry: v.optional(v.boolean()) },
  returns: v.object({ rows: v.number(), bytes: v.number() }),
  handler: async (ctx, { dry }) => {
    const rows = await ctx.db
      .query("shareImages")
      .withIndex("by_file", (q) => q.gt("file", undefined))
      .take(STEP);
    let bytes = 0;
    for (const row of rows) {
      bytes += (await ctx.db.system.get("_storage", row.file!))?.size ?? 0;
      if (!dry) await drop(ctx, row);
    }
    if (!dry && rows.length === STEP)
      await ctx.scheduler.runAfter(0, internal.share.clearFiles, {});
    return { rows: rows.length, bytes };
  },
});
