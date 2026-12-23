import { v } from "convex/values";
import { disciplineId } from "../validators";

/** A team's rating as it is kept and read. */
export const rated = v.object({
  team: v.string(),
  game: disciplineId,
  name: v.string(),
  rating: v.number(),
  deviation: v.number(),
  volatility: v.number(),
  series: v.number(),
  lastPlayed: v.number(),
  rank: v.optional(v.number()),
  league: v.optional(v.string()),
  smoother: v.optional(v.number()),
  elo: v.optional(v.number()),
  listed: v.optional(v.number()),
  idle: v.optional(v.boolean()),
  left: v.optional(v.object({ team: v.string(), name: v.string() })),
  rebuilt: v.optional(v.boolean()),
  into: v.optional(v.object({ team: v.string(), name: v.string() })),
});
