import { SAMPLE_NOW } from "@bearing/domain/sample";
import { type Infer, v } from "convex/values";
import { type QueryCtx, query } from "./_generated/server";
import {
  competitor,
  discipline,
  disciplineId,
  match,
  organization,
  ranking,
  stint,
  tournament,
} from "./validators";

/**
 * The world is read in three parts so that what changes often is small. A goal in a live match
 * re-sends the live matches only; the frame and the settled matches stay as they are.
 *
 * None of the three reads anything that changes on a timer, so a screen is sent new data only
 * when the world itself has changed. Every read has a ceiling.
 *
 * Nothing is removed once it is over: results and standings are history. What a screen reads
 * at once is the last few weeks (`since`); an older event, its players and its matches are read
 * by the page that shows them (`archive`, `detail`).
 */

/** The store can be read: it has been loaded, and is not in the middle of being reloaded. */
async function usable(ctx: QueryCtx) {
  const source = await ctx.db.query("source").first();
  return source && !source.loading ? source : null;
}

export const ready = query({
  args: {},
  returns: v.boolean(),
  handler: async (ctx) => (await usable(ctx)) !== null,
});

/** Everything but the matches: games, organisations, teams and players, events, rankings. */
export const frame = query({
  args: {
    /**
     * The first day whose events are wanted, some weeks back. Without it everything is read,
     * which is what the sample, small and whole, is.
     */
    since: v.optional(v.string()),
  },
  returns: v.object({
    /** False while the store is being loaded: there is nothing to show yet, ask again. */
    ready: v.boolean(),
    clock: v.union(v.null(), v.object({ pinned: v.string(), since: v.number() })),
    disciplines: v.array(discipline),
    organizations: v.array(organization),
    rankings: v.array(ranking),
    stints: v.array(stint),
    competitors: v.array(competitor),
    tournaments: v.array(tournament),
  }),
  handler: async (ctx, { since }) => {
    const source = await usable(ctx);
    if (!source) {
      return {
        ready: false,
        clock: null,
        disciplines: [],
        organizations: [],
        rankings: [],
        stints: [],
        competitors: [],
        tournaments: [],
      };
    }
    const whole = source.kind === "sample" || !since;
    const [disciplines, organizations, rankings, stints, tournaments] = await Promise.all([
      ctx.db.query("disciplines").take(50),
      ctx.db.query("organizations").take(2000),
      ctx.db.query("rankings").take(100),
      ctx.db.query("stints").take(8000),
      whole ? ctx.db.query("tournaments").take(1000) : recentEvents(ctx, since),
    ]);
    const competitors = whole
      ? await ctx.db.query("competitors").take(8000)
      : await competitorsOf(
          ctx,
          disciplines.map((d) => d.doc.id),
          tournaments.map((t) => t.doc),
        );
    return {
      ready: true,
      // Sample data has a pinned instant that moves on from the moment it was loaded. Real data
      // lives in real time and has no clock of its own.
      clock: source.kind === "sample" ? { pinned: SAMPLE_NOW, since: source.loadedAt } : null,
      disciplines: disciplines.map((d) => d.doc),
      organizations: organizations.map((d) => d.doc),
      rankings: rankings.map((d) => d.doc),
      stints: stints.map((d) => d.doc),
      competitors: competitors.map((d) => d.doc),
      tournaments: tournaments.map((d) => d.doc),
    };
  },
});

/** Events that end on `since` or later, and any not yet given an end of their own. */
async function recentEvents(ctx: QueryCtx, since: string) {
  const [recent, unsorted] = await Promise.all([
    ctx.db
      .query("tournaments")
      .withIndex("by_end", (q) => q.gte("end", since))
      .take(1000),
    ctx.db
      .query("tournaments")
      .withIndex("by_end", (q) => q.eq("end", undefined))
      .take(1000),
  ]);
  return [...recent, ...unsorted.filter((row) => row.doc.end >= since)];
}

/**
 * The teams and players a screen may need. Teams and their players are few, and are all read:
 * a team keeps its page between its events. Chess players are thousands, and only those of the
 * events read are.
 */
async function competitorsOf(
  ctx: QueryCtx,
  disciplines: Infer<typeof disciplineId>[],
  events: Tournament[],
) {
  const rows = [];
  for (const discipline of disciplines) {
    if (discipline === "chess") continue;
    rows.push(
      ...(await ctx.db
        .query("competitors")
        .withIndex("by_doc_discipline", (q) => q.eq("doc.discipline", discipline))
        .take(4000)),
    );
  }
  const had = new Set(rows.map((row) => row.key));
  const wanted = new Set(
    events.filter((t) => t.discipline === "chess").flatMap((t) => t.participantIds),
  );
  for (const key of [...wanted].slice(0, 6000)) {
    if (had.has(key)) continue;
    const row = await ctx.db
      .query("competitors")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first();
    if (row) rows.push(row);
  }
  return rows;
}

type Tournament = Infer<typeof tournament>;

/**
 * Events from before the weeks a screen reads at once, with their players; and teams or players
 * no recent event has. Asked for by the page that shows one of them.
 */
export const archive = query({
  args: { tournaments: v.array(v.string()), competitors: v.array(v.string()) },
  returns: v.object({ tournaments: v.array(tournament), competitors: v.array(competitor) }),
  handler: async (ctx, args) => {
    if (!(await usable(ctx))) return { tournaments: [], competitors: [] };
    const tournaments: Tournament[] = [];
    for (const key of args.tournaments.slice(0, 20)) {
      const row = await ctx.db
        .query("tournaments")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      if (row) tournaments.push(row.doc);
    }
    const keys = new Set([
      ...args.competitors.slice(0, 200),
      ...tournaments.flatMap((t) => t.participantIds),
    ]);
    const competitors = [];
    for (const key of [...keys].slice(0, 1000)) {
      const row = await ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      if (row) competitors.push(row.doc);
    }
    return { tournaments, competitors };
  },
});

/**
 * Matches that are over or have not begun, from `since` on. The screen passes the start of a
 * day some weeks back, so the window is the same for everyone and only moves once a day.
 */
export const settled = query({
  args: { since: v.number() },
  returns: v.array(match),
  handler: async (ctx, { since }) => {
    if (!(await usable(ctx))) return [];
    const rows = await ctx.db
      .query("matches")
      .withIndex("by_live_and_at", (q) => q.eq("live", false).gte("at", since))
      .take(4000);
    return rows.map((r) => light(r.doc));
  },
});

type Doc = Infer<typeof match>;

/**
 * A match as a list needs it: who, when, the score of every game. What happened inside a game
 * (rounds, the players' lines, the draft, the moves) is most of a match's weight and is wanted
 * by one page at a time, so it is left out here and asked for with `detail`.
 */
const INSIDE = [
  "rounds",
  "lines",
  "events",
  "draft",
  "lead",
  "moves",
  "evals",
  "clocks",
  "objectives",
] as const;

function light(doc: Doc): Doc {
  return {
    ...doc,
    games: doc.games.map((game) => {
      const rest = { ...game };
      for (const part of INSIDE) delete rest[part];
      return rest;
    }),
  };
}

/** Matches whole, with everything known of the inside of their games. At most two hundred at once. */
export const detail = query({
  args: { ids: v.array(v.string()) },
  returns: v.array(match),
  handler: async (ctx, { ids }) => {
    if (!(await usable(ctx))) return [];
    const out: Doc[] = [];
    for (const id of ids.slice(0, 200)) {
      const row = await ctx.db
        .query("matches")
        .withIndex("by_key", (q) => q.eq("key", id))
        .first();
      if (!row) continue;
      // The games of a match of chess keep their moves apart; a page that asks for the match
      // whole has them put back.
      const games = [];
      for (const game of row.doc.games) {
        const key = game.ref && !game.moves ? `lichess-${game.ref.split("/").at(-1)}` : undefined;
        const record = key
          ? await ctx.db
              .query("records")
              .withIndex("by_key", (q) => q.eq("key", key))
              .first()
          : null;
        games.push(
          record
            ? { ...game, moves: record.moves, evals: record.evals, clocks: record.clocks }
            : game,
        );
      }
      out.push({ ...row.doc, games });
    }
    return out;
  },
});

/** Matches being played right now. */
export const live = query({
  args: {},
  returns: v.array(match),
  handler: async (ctx) => {
    if (!(await usable(ctx))) return [];
    const rows = await ctx.db
      .query("matches")
      .withIndex("by_live_and_at", (q) => q.eq("live", true))
      .take(500);
    // The moves of a game of chess are for the page that shows it, which asks for them and
    // listens to the game being played; every other screen is spared them.
    return rows.map((r) => ({
      ...r.doc,
      games: r.doc.games.map(({ moves: _moves, evals: _evals, clocks: _clocks, ...game }) => game),
    }));
  },
});
