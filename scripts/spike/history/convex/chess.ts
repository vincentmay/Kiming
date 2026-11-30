import { query } from "./_generated/server";
import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";

export const search = query({
  args: { q: v.string() },
  handler: async (ctx, { q }) =>
    (await ctx.db.query("chessPlayers").withSearchIndex("search_name", (s) => s.search("name", q)).take(10)).map((p) => ({ pid: p.pid, name: p.name, n: p.n })),
});

// One page of a player's games, newest first, optionally limited to a year.
export const playerPage = query({
  args: { p: v.number(), year: v.optional(v.string()), paginationOpts: paginationOptsValidator },
  handler: async (ctx, { p, year, paginationOpts }) =>
    ctx.db
      .query("chessSides")
      .withIndex("by_player_and_date", (q) => (year ? q.eq("p", p).gte("d", `${year}-01-01`).lt("d", `${year}-99`) : q.eq("p", p)))
      .order("desc")
      .paginate(paginationOpts),
});

// Colour / opening / result filters scan inside one player's index range.
export const playerFiltered = query({
  args: { p: v.number(), year: v.optional(v.string()), c: v.optional(v.string()), ecoPrefix: v.optional(v.string()), r: v.optional(v.string()), limit: v.number() },
  handler: async (ctx, { p, year, c, ecoPrefix, r, limit }) => {
    const out = [];
    for await (const s of ctx.db
      .query("chessSides")
      .withIndex("by_player_and_date", (q) => (year ? q.eq("p", p).gte("d", `${year}-01-01`).lt("d", `${year}-99`) : q.eq("p", p)))
      .order("desc")) {
      if (c && s.c !== c) continue;
      if (r && s.r !== r) continue;
      if (ecoPrefix && !(s.eco ?? "").startsWith(ecoPrefix)) continue;
      out.push(s);
      if (out.length >= limit) break;
    }
    return out;
  },
});

// Every side row of a player (for client-side filters and counts).
export const playerAll = query({
  args: { p: v.number() },
  handler: async (ctx, { p }) =>
    ctx.db
      .query("chessSides")
      .withIndex("by_player_and_date", (q) => q.eq("p", p))
      .order("desc")
      .collect(),
});

export const h2h = query({
  args: { p: v.number(), o: v.number() },
  handler: async (ctx, { p, o }) =>
    ctx.db
      .query("chessSides")
      .withIndex("by_player_and_opponent_and_date", (q) => q.eq("p", p).eq("o", o))
      .order("desc")
      .collect(),
});

export const game = query({
  args: { key: v.number() },
  handler: async (ctx, { key }) => ctx.db.query("chessGames").withIndex("by_key", (q) => q.eq("key", key)).unique(),
});

export const games = query({
  args: { keys: v.array(v.number()) },
  handler: async (ctx, { keys }) => Promise.all(keys.map((key) => ctx.db.query("chessGames").withIndex("by_key", (q) => q.eq("key", key)).unique())),
});

export const counts = query({
  args: {},
  handler: async (ctx) => ({
    // cheap sanity checks on small ranges only
    firstGame: await ctx.db.query("chessGames").first(),
    firstSide: await ctx.db.query("chessSides").first(),
  }),
});
