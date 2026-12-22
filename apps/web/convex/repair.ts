import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { deleteShown, patchShown } from "./changes";

/**
 * Until 2026-11-28 matches were removed sixty days after they were played, even while their
 * event went on. A source hands over only what has changed since it last handed it over
 * (`digests`), so a match removed that way never came back: the Dutch chess league lost its
 * first round, Rocket League's world championship all 47 of its matches.
 *
 * Nothing is removed any more. This puts right what was: for each event in the store, if any
 * match it lists is missing, what its source last handed over is forgotten, so that the next
 * run of that source hands the whole event over again. One event per transaction, in a chain.
 *
 *     npx convex run repair:forgetLost
 */
export const forgetLost = internalMutation({
  args: { after: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { after }) => {
    const row = await ctx.db
      .query("tournaments")
      .withIndex("by_key", (q) => (after ? q.gt("key", after) : q))
      .first();
    if (!row) return null;
    const ids = row.doc.stages.flatMap((s) => s.rounds.flatMap((r) => r.matchIds));
    let lost = 0;
    for (const id of ids) {
      const match = await ctx.db
        .query("matches")
        .withIndex("by_key", (q) => q.eq("key", id))
        .first();
      if (!match) lost++;
    }
    if (lost) {
      const scope = row.key;
      const held = await ctx.db
        .query("digests")
        .withIndex("by_key", (q) => q.gte("key", `${scope}:`).lt("key", `${scope}:￿`))
        .take(4000);
      // Chess: only what was handed over of matches and rounds; how it is played stays known.
      for (const digest of held)
        if (!digest.key.endsWith(":play")) await ctx.db.delete("digests", digest._id);
      // And Lichess's note that the event was found whole, so the backfill looks at it again.
      const filled = await ctx.db
        .query("digests")
        .withIndex("by_key", (q) => q.eq("key", `filled:${scope}`))
        .first();
      if (filled) await ctx.db.delete("digests", filled._id);
      console.log(`${row.doc.name}: ${lost} of ${ids.length} matches missing; handed over afresh`);
    }
    await ctx.scheduler.runAfter(0, internal.repair.forgetLost, { after: row.key });
    return null;
  },
});

/**
 * Games written alone for an event that was later found to be played as matches, before that
 * change took them away (2026-11-29, `lichess.write`). They name a stage the event no longer
 * has, so no page can place them, and the ones of a round that was under way stayed "being
 * played". A round's games share its starting time, so they are found by the times of the
 * event's rounds (from Lichess):
 *
 *     npx convex run --prod repair:forgetUnplaced '{"tournament":"lichess-…","ats":[…]}'
 */
export const forgetUnplaced = internalMutation({
  args: { tournament: v.string(), ats: v.array(v.number()) },
  returns: v.number(),
  handler: async (ctx, { tournament, ats }) => {
    const event = await ctx.db
      .query("tournaments")
      .withIndex("by_key", (q) => q.eq("key", tournament))
      .first();
    if (!event) return 0;
    const stages = new Set(event.doc.stages.map((s) => s.id));
    let gone = 0;
    for (const at of ats)
      for (const live of [true, false]) {
        const rows = await ctx.db
          .query("matches")
          .withIndex("by_minor_and_live_and_at", (q) =>
            q.eq("minor", event.minor).eq("live", live).eq("at", at),
          )
          .take(1000);
        for (const row of rows)
          if (row.doc.tournamentId === tournament && !stages.has(row.doc.stageId)) {
            await deleteShown(ctx, "matches", row);
            gone++;
          }
      }
    return gone;
  },
});

/**
 * Events written before their last day was copied out of `doc` (2026-11-28) get it, so that the
 * jobs that ask for the events under way find them. Run once: `npx convex run repair:setEnds`.
 */
export const setEnds = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("tournaments")
      .withIndex("by_end", (q) => q.eq("end", undefined))
      .take(500);
    for (const row of rows) await patchShown(ctx, "tournaments", row, { end: row.doc.end });
    return rows.length;
  },
});

/**
 * Editions the history import read before line-ups were kept (2026-11-28) are read again, so
 * that they get theirs: their notes of having been read are taken away. Run once:
 * `npx convex run repair:forgetHistory`.
 */
export const forgetHistory = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", "history:0").lt("key", "history::"))
      .take(1000);
    for (const row of rows) await ctx.db.delete("digests", row._id);
    return rows.length;
  },
});
