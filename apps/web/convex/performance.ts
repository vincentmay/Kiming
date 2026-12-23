import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { plainHandle } from "@bearing/domain/performance";
import { internalMutation, internalQuery, query } from "./_generated/server";
import { keepPerfMaps } from "./lib/store/performance";
import { perfGame, perfMap, performanceRow } from "./lib/validators";

/**
 * "How they played" (PLAYER-RATINGS.md §7.2): the stored maps of League and Dota 2 with their
 * lines (`perfMaps`), and each player's statistics over the last 12 months (`performance`), which
 * `performanceNode.recompute` works out once a day. The queries and mutations live here; the
 * work itself runs in Node.
 */

/** The history loader's door (`scripts/performance`): maps in batches, each kept once. */
export const addMaps = internalMutation({
  args: { maps: v.array(perfMap) },
  returns: v.object({ added: v.number(), kept: v.number() }),
  handler: async (ctx, { maps }) => {
    const added = await keepPerfMaps(ctx, maps);
    return { added, kept: maps.length - added };
  },
});

const pageOf = v.object({
  page: v.array(perfMap),
  isDone: v.boolean(),
  continueCursor: v.string(),
});

const strip = ({
  _id,
  _creationTime,
  seen,
  ...map
}: { seen: number } & typeof perfMap.type & {
    _id: unknown;
    _creationTime: number;
  }) => map;

/** Maps written since `since`, a page at a time: what a day's recompute reads. */
export const changed = internalQuery({
  args: { since: v.number(), paginationOpts: paginationOptsValidator },
  returns: pageOf,
  handler: async (ctx, { since, paginationOpts }) => {
    const found = await ctx.db
      .query("perfMaps")
      .withIndex("by_seen", (q) => q.gt("seen", since))
      .paginate(paginationOpts);
    return {
      page: found.page.map(strip),
      isDone: found.isDone,
      continueCursor: found.continueCursor,
    };
  },
});

/** Maps played since `from`, a page at a time: the copy built afresh, where it is missing. */
export const window = internalQuery({
  args: { from: v.number(), paginationOpts: paginationOptsValidator },
  returns: pageOf,
  handler: async (ctx, { from, paginationOpts }) => {
    const found = await ctx.db
      .query("perfMaps")
      .withIndex("by_at", (q) => q.gte("at", from))
      .paginate(paginationOpts);
    return {
      page: found.page.map(strip),
      isDone: found.isDone,
      continueCursor: found.continueCursor,
    };
  },
});

/** Rows changed since the last run, and rows of players with no map left in the window. */
export const put = internalMutation({
  args: {
    rows: v.array(performanceRow),
    gone: v.array(v.object({ who: v.string(), game: perfGame })),
  },
  returns: v.null(),
  handler: async (ctx, { rows, gone }) => {
    const find = (who: string, game: "lol" | "dota2") =>
      ctx.db
        .query("performance")
        .withIndex("by_who_and_game", (q) => q.eq("who", who).eq("game", game))
        .first();
    for (const row of rows) {
      const had = await find(row.who, row.game);
      if (had) await ctx.db.replace("performance", had._id, row);
      else await ctx.db.insert("performance", row);
    }
    for (const { who, game } of gone) {
      const had = await find(who, game);
      if (had) await ctx.db.delete("performance", had._id);
    }
    return null;
  },
});

/**
 * A player's "How they played", for their page: by their id, or else by their name, for a player
 * whose lines no roster matched (the history's). One or two index reads. Null where there is none.
 */
export const of = query({
  args: { player: v.string(), game: perfGame, handle: v.optional(v.string()) },
  returns: v.union(performanceRow, v.null()),
  handler: async (ctx, { player, game, handle }) => {
    const read = async (who: string) => {
      const row = await ctx.db
        .query("performance")
        .withIndex("by_who_and_game", (q) => q.eq("who", who).eq("game", game))
        .first();
      if (!row) return null;
      const { _id, _creationTime, ...rest } = row;
      return rest;
    };
    const mine = await read(player);
    if (mine || !handle) return mine;
    const plain = plainHandle(handle);
    return plain ? read(`h:${plain}`) : null;
  },
});
