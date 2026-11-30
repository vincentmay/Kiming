import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

// Candidate D: slim chess header rows in Convex (HISTORY-ARCHITECTURE §Recommendation 2).
export default defineSchema({
  chessGames: defineTable({
    key: v.number(),
    d: v.string(),
    w: v.number(),
    b: v.number(),
    we: v.optional(v.number()),
    be: v.optional(v.number()),
    res: v.string(),
    eco: v.optional(v.string()),
    n: v.number(),
    ev: v.number(),
    rd: v.string(),
  })
    .index("by_key", ["key"])
    .index("by_event", ["ev"]),
  chessSides: defineTable({
    p: v.number(),
    d: v.string(),
    g: v.number(),
    c: v.string(),
    o: v.number(),
    on: v.string(),
    r: v.string(),
    eco: v.optional(v.string()),
    ev: v.number(),
  })
    .index("by_player_and_date", ["p", "d"])
    .index("by_player_and_opponent_and_date", ["p", "o", "d"]),
  chessPlayers: defineTable({
    pid: v.number(),
    name: v.string(),
    fide: v.optional(v.number()),
    n: v.number(),
  })
    .index("by_pid", ["pid"])
    .searchIndex("search_name", { searchField: "name" }),
  chessEvents: defineTable({ eid: v.number(), name: v.string() }).index("by_eid", ["eid"]),
});
