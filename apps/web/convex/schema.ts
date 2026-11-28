import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  competitor,
  discipline,
  disciplineId,
  follow,
  match,
  organization,
  ranking,
  stint,
  tournament,
} from "./validators";

/**
 * Bearing's own store. The screens only ever read this; sources are mapped into it.
 *
 * An entity is kept whole in `doc`, validated against the canonical model, with the few fields
 * that queries select by copied next to it.
 */
export default defineSchema({
  /** One row: where the data comes from. It changes only when the store is reloaded. */
  source: defineTable({
    kind: v.union(v.literal("sample"), v.literal("live")),
    /** When the store was last loaded. The sample's pinned instant moves forward from here. */
    loadedAt: v.number(),
    /** Raised on every reload, so that whatever was running for the old data stops itself. */
    generation: v.number(),
    /** True while a reload is under way; the world reads as empty until it is done. */
    loading: v.boolean(),
  }),
  /**
   * One row: whether anyone is looking. It changes often, so it is kept apart from everything
   * the screens read.
   */
  watch: defineTable({
    /** The sample is played forward until this moment, then rests until someone looks again. */
    until: v.number(),
    running: v.boolean(),
  }),
  disciplines: defineTable({ doc: discipline }),
  organizations: defineTable({ doc: organization }),
  rankings: defineTable({ doc: ranking }),
  // The indexes on what is inside `doc`: a player's team, an organisation's teams and a game's
  // events are found for the calendars (`calendars.ts`) without reading the whole table; teams
  // and their players, few and always read, apart from chess players, of whom there are
  // thousands and who are read only through the events they play in.
  stints: defineTable({ key: v.string(), doc: stint })
    .index("by_key", ["key"])
    .index("by_doc_playerId", ["doc.playerId"]),
  competitors: defineTable({ key: v.string(), doc: competitor })
    .index("by_key", ["key"])
    .index("by_doc_orgId", ["doc.orgId"])
    .index("by_doc_discipline", ["doc.discipline"]),
  tournaments: defineTable({
    key: v.string(),
    /**
     * The event's last day, copied out of `doc` so that screens can ask for the events of the
     * last few weeks. Nothing is removed once it is over: older events are read one at a time,
     * by the page that shows them.
     */
    end: v.optional(v.string()),
    doc: tournament,
  })
    .index("by_key", ["key"])
    .index("by_end", ["end"])
    .index("by_doc_discipline", ["doc.discipline"]),
  matches: defineTable({
    key: v.string(),
    /** Live matches change every few seconds; the rest hardly ever. They are read apart. */
    live: v.boolean(),
    /** When it is scheduled, in milliseconds, so that a screen can ask for a window of time. */
    at: v.number(),
    doc: match,
  })
    .index("by_key", ["key"])
    .index("by_live_and_at", ["live", "at"]),
  /**
   * The written record of a game of chess: its moves, and what is noted beside them. Kept
   * apart from the match it belongs to, which is read by every list and rewritten whenever
   * anything about it changes; a record is written once, when its game is over, and read by
   * the one page that shows the game.
   */
  records: defineTable({
    key: v.string(),
    moves: v.array(v.string()),
    evals: v.optional(v.array(v.number())),
    clocks: v.optional(v.array(v.number())),
  }).index("by_key", ["key"]),
  /**
   * What a source last handed over, piece by piece, as a fingerprint. A piece that has not
   * changed since is not handed over again, so nothing is read to find that out.
   */
  digests: defineTable({ key: v.string(), hash: v.string() }).index("by_key", ["key"]),
  /**
   * Every series two teams have played against each other, as far back as a source has them.
   * Kept apart from the matches: it is asked for by pair, and reaches back years.
   */
  meetings: defineTable({
    /** The two competitors' ids in a fixed order, joined by a bar. */
    key: v.string(),
    checkedAt: v.number(),
    games: v.array(
      v.object({
        id: v.string(),
        at: v.string(),
        event: v.string(),
        score: v.array(v.number()),
        winner: v.optional(v.number()),
      }),
    ),
  }).index("by_key", ["key"]),
  /**
   * A team's latest finished series, as far back as a hundred of them: more than the weeks of
   * matches the store itself keeps. Asked for when the team is about to play.
   */
  histories: defineTable({
    /** The team's id. */
    key: v.string(),
    checkedAt: v.number(),
    games: v.array(
      v.object({
        id: v.string(),
        at: v.string(),
        event: v.string(),
        /** The other side: its id as the store would name it, its name, its mark. */
        opponentId: v.string(),
        opponent: v.string(),
        image: v.optional(v.string()),
        /** Series score: the team's own, then the other side's. */
        score: v.array(v.number()),
        won: v.optional(v.boolean()),
      }),
    ),
  }).index("by_key", ["key"]),
  /**
   * Every finished series of the rated games, as far back as two years, of every tier: what
   * Kiming's own ratings are worked out from (`ratings.ts`). Low tiers are kept too, since they
   * tie the teams of different regions and levels together. Written once and hardly read: by
   * the daily recompute, a page at a time.
   */
  results: defineTable({
    /** The match's id as the store names it: `ps-match-<id>`. */
    key: v.string(),
    game: disciplineId,
    /** When it ended, in milliseconds. */
    at: v.number(),
    /** The two teams' ids as the store names them, and the names they played under. */
    teams: v.array(v.string()),
    names: v.array(v.string()),
    /** 0 or 1; absent for a draw. */
    winner: v.optional(v.number()),
    /** Series score, in the order of the teams. */
    score: v.array(v.number()),
    tier: v.optional(v.string()),
  })
    .index("by_key", ["key"])
    .index("by_game_and_at", ["game", "at"]),
  /**
   * Kiming's rating of every team in `results`, worked out afresh once a day. A team's place in
   * its game is there only where the rating is sure enough to rank.
   */
  ratings: defineTable({
    team: v.string(),
    game: disciplineId,
    name: v.string(),
    rating: v.number(),
    deviation: v.number(),
    volatility: v.number(),
    series: v.number(),
    lastPlayed: v.number(),
    rank: v.optional(v.number()),
  })
    .index("by_team", ["team"])
    .index("by_game_and_rank", ["game", "rank"]),
  /** What a signed-in viewer follows. An account holds this and nothing else. */
  follows: defineTable({
    /** The identity's token identifier, as issued by the sign-in provider. */
    user: v.string(),
    kind: follow.fields.kind,
    target: v.string(),
  })
    .index("by_user", ["user"])
    .index("by_user_and_kind_and_target", ["user", "kind", "target"]),
  /**
   * An account's own calendar: the secret part of its address. Whoever has the address can read
   * what the account follows, so it is random, never made from who the account is, and can be
   * replaced by a new one at any time.
   */
  calendars: defineTable({
    /** The identity's token identifier, as in `follows`. */
    user: v.string(),
    token: v.string(),
  })
    .index("by_token", ["token"])
    .index("by_user", ["user"]),
  /**
   * The picture a shared page shows, drawn once for what its card says (`hash`) and kept in
   * file storage; drawn again when the card changes.
   */
  shareImages: defineTable({
    /** "match:<id>", "team:<id>"… */
    key: v.string(),
    hash: v.string(),
    file: v.id("_storage"),
    /** When it was drawn. */
    at: v.number(),
  }).index("by_key", ["key"]),
});
