// The pictures of shared pages: which pages have one of their own, and which picture that is.
//
// A preview's words are read from the store as they are asked for (`seo.page`). Its picture is
// not drawn then: anyone may ask for any page, and a drawing costs far more than asking. A
// bounded set of pages worth sharing is drawn ahead instead (`wanted`, `shareRender.ahead`),
// so many a day and no more, and every other page shows the standing picture of its kind. The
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
import { Reader, type ShareCard, cardOf, drawn, fingerprint, waiting } from "./shareCard";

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

/**
 * The picture a page has at `now`, by its fingerprint; undefined where the standing one is shown.
 * A match's has to say what is true of it now: how it went, or who plays and when. One drawn for
 * a time it was since moved from is not shown.
 */
export async function pictureOf(
  ctx: QueryCtx,
  kind: ShareKind,
  id: string,
  card: ShareCard,
  now: number,
): Promise<string | undefined> {
  const row = await rowOf(ctx, keyOf(kind, id));
  if (!row || row.file || row.at <= now - NAMED * 1000) return undefined;
  const holds =
    kind !== "match" || [drawn(card), waiting(card)].some((c) => fingerprint(c) === row.hash);
  return holds ? row.hash : undefined;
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

/** How far around now the matches drawn ahead reach: those of the next day, and what has just
 * been played, whose picture then says how it went. */
const SOON = 24 * 3_600_000;
const JUST = 36 * 3_600_000;
/** What an address in the bucket may hold: a page called anything else shows its standing picture. */
const PLAIN = /^[A-Za-z0-9_-]{1,120}$/;
/**
 * The pages other than matches and events that have a picture, at most: as many as the runs of
 * six days (`REDRAWN`) draw between them (`shareRender.ahead`).
 */
const PAGES = 100;
/** Of these, what accounts follow, at most, and each rated game's best teams. */
const FOLLOWS = 40;
const TOP = 8;

/**
 * The pages to have a picture ready for, the one to draw first in front: those without one, then
 * the ones drawn longest ago, so that no page waits for ever behind others that change every
 * day. Nothing on sample data.
 *
 * - `matches`: the matches being played, due within a day or just over, and their events. All of
 *   them: whether a picture still holds is for `stale` to say.
 * - `pages`: the games' rankings, the seasons under way, what accounts follow and each rated
 *   game's best teams. Only those due: a picture of theirs stays as it is for some days. But a
 *   season's says which step is on, which is a small thing to look up.
 */
export const wanted = internalQuery({
  args: { what: v.union(v.literal("matches"), v.literal("pages")), now: v.number() },
  returns: v.array(item),
  handler: async (ctx, { what, now }) => {
    const source = await ctx.db.query("source").first();
    if (!source || source.loading || source.kind !== "live") return [];
    const found = new Map<string, Item>();
    const add = (kind: Item["kind"], id: string) => {
      if (PLAIN.test(id)) found.set(keyOf(kind, id), { kind, id });
    };
    if (what === "matches") {
      const between = (live: boolean, from: number, to: number) =>
        ctx.db
          .query("matches")
          .withIndex("by_minor_and_live_and_at", (q) =>
            q.eq("minor", undefined).eq("live", live).gte("at", from).lt("at", to),
          );
      const live = await between(true, 0, Infinity).take(60);
      const next = await between(false, now, now + SOON).take(100);
      const over = await between(false, now - JUST, now)
        .order("desc")
        .take(60);
      const all = [...live, ...next, ...over].filter((m) => !m.doc.withdrawn);
      // The events under way are those of these matches: read from the matches already at
      // hand, not from the events themselves, which are large.
      for (const m of all) add("tournament", m.doc.tournamentId);
      // A round of chess is dozens of boards at once, each shared rarely: its event is drawn
      // ahead, and its boards show the standing picture.
      for (const m of all) if (!m.key.startsWith("lichess-")) add("match", m.key);
    } else {
      for (const d of await ctx.db.query("disciplines").take(20)) add("ranking", d.doc.id);
      const today = new Date(now).toISOString().slice(0, 10);
      for (const s of SEASONS) if ((s.steps.at(-1)?.end ?? "") >= today) add("season", s.id);
      for (const f of await ctx.db.query("follows").order("desc").take(FOLLOWS)) {
        if (f.kind === "team" || f.kind === "player") add(f.kind, f.target);
        else if (f.kind === "tournament") add("tournament", f.target);
        else if (f.kind === "organization") add("org", f.target);
      }
      for (const game of RATED) {
        const best = await ctx.db
          .query("ratings")
          .withIndex("by_game_and_rank", (q) => q.eq("game", game).gte("rank", 1))
          .take(TOP);
        for (const r of best) add("team", r.team);
      }
    }
    const dated = [];
    for (const [key, one] of [...found].slice(0, what === "pages" ? PAGES : undefined)) {
      const row = await rowOf(ctx, key);
      const at = row && !row.file ? row.at : 0;
      if (what === "matches" || one.kind === "season" || at <= now - REDRAWN * 1000)
        dated.push({ at, one });
    }
    return dated.sort((x, y) => x.at - y.at).map((d) => d.one);
  },
});

/**
 * Pages whose cards are read together, in one query. Few: a run looks no further once it has
 * drawn as many pictures as it may.
 */
export const TOGETHER = 20;

/**
 * Of the pages named, those whose picture is missing, says something else by now or is due to be
 * drawn again (`REDRAWN`), with what to draw. One reader for all of them, so that what they
 * share (the games, an event, a team in several matches) is read once.
 */
export const stale = internalQuery({
  args: { items: v.array(item), now: v.number() },
  returns: v.array(v.object({ kind: drawnKind, id: v.string(), hash: v.string(), card: v.any() })),
  handler: async (ctx, { items, now }) => {
    // A team's next match is not drawn, so the matches ahead are not read for it.
    const reader = new Reader(ctx, now, []);
    const out = [];
    for (const { kind, id } of items.slice(0, TOGETHER)) {
      const found = await cardOf(reader, kind, id);
      if (!found) continue;
      const card = drawn(found);
      const hash = fingerprint(card);
      const row = await rowOf(ctx, keyOf(kind, id));
      const good = row && !row.file && row.at > now - REDRAWN * 1000 && row.hash === hash;
      if (!good) out.push({ kind, id, hash, card });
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
