// A page written out for whatever reads it without running the app: a search engine, a
// preview, a reader with scripts off (`@bearing/domain/seo`). The site asks here for the page at
// an address (`functions/_middleware.ts`, through /seo in `http.ts`) and keeps the answer at
// Cloudflare's edge; and for the sitemaps, the lists of every address there is.
//
// What this costs the store:
// - One page and its preview are one query (`page`): a handful of rows read by their keys, the
//   thing itself, who is in it and what it belongs to, each read once for both. The edge keeps
//   the answer, for every location together, for minutes to two weeks (`SeoPage.keep`,
//   `PAGE_KEPT`), so a page is worked out again only when a reader comes after that time.
// - The matches still to come, on a team's or a player's page, are one small row kept for all of
//   them (`upcoming`), written anew every other hour at most and only while pages are asked for.
//   The front page and the schedule read the parts of the world's snapshot that the store keeps
//   anyway (`seoHttp.ts`).
// - A page is written with the site's own address in it (`SITE`), whichever host asked: the
//   store then keeps one answer for a page, and nobody can have it worked out again by asking
//   under another name.
// - The sitemaps are lists of ids kept in `sitemaps`, filled once a day from the rows that are
//   new since the day before (`index`). Reading a sitemap reads one of those lists and never the
//   tables themselves. The first filling reads every table once; it is spread over days, a
//   set number of steps a day (`STEPS_A_RUN`).
import type { IndexRange } from "convex/server";
import { v } from "convex/values";
import type { Match } from "@bearing/domain";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery, type QueryCtx } from "./_generated/server";
import { usable } from "./lib/rows";
import { clockOf, keptAhead, LOOK_AGAIN, upcoming } from "./lib/seo/ahead";
import { type Answer, games, LOADING } from "./lib/seo/answer";
import {
  type AtRange,
  kind,
  KINDS,
  list,
  listed,
  made,
  type Matches,
  progress,
  setProgress,
  SETTLED,
  STEP,
} from "./lib/seo/lists";
import { appsOwn, PAGES } from "./lib/seo/pages";
import { cardOf } from "./lib/share/card";
import { drawnKind, pictureOf } from "./lib/share/pictures";
import { matchesAhead, Reader } from "./lib/share/reader";
import type { ShareCard } from "./lib/share/types";
import { disciplineId, match as matchDoc } from "./lib/validators";

/**
 * A page written out, and what a preview of it says (`share`: a comparison, and a ranking opened
 * on one of its tables, have a card the page's own address does not name). Both are read
 * together, so that what they share is read once. `ahead`: the coming matches of the team the
 * page is about (`coming`). `now` is the asker's clock, rounded.
 */
export const page = internalQuery({
  args: {
    page: v.optional(
      v.object({
        kind: v.union(
          v.literal("match"),
          v.literal("team"),
          v.literal("player"),
          v.literal("tournament"),
          v.literal("ranking"),
          v.literal("rankings"),
          v.literal("org"),
          v.literal("season"),
          v.literal("eras"),
        ),
        id: v.string(),
      }),
    ),
    share: v.optional(v.object({ kind: v.union(drawnKind, v.literal("compare")), id: v.string() })),
    now: v.number(),
    ahead: v.optional(v.array(matchDoc)),
  },
  returns: v.object({
    found: v.union(
      v.null(),
      v.object({
        state: v.union(v.literal("loading"), v.literal("missing"), v.literal("app")),
      }),
      v.object({
        state: v.literal("ok"),
        page: v.any(),
        follow: v.optional(v.array(v.string())),
        settled: v.optional(v.boolean()),
      }),
    ),
    card: v.union(v.null(), v.any()),
    /** The fingerprint of the page's own picture, where one has been drawn. */
    picture: v.optional(v.string()),
  }),
  handler: async (
    ctx,
    args,
  ): Promise<{ found: Answer | null; card: ShareCard | null; picture?: string }> => {
    if (!(await usable(ctx))) return { found: LOADING, card: null };
    const r = new Reader(ctx, args.now, args.ahead);
    let found: Answer | null = null;
    if (args.page) {
      const { kind, id } = args.page;
      found = await PAGES[kind](r, id);
      if (found.state === "missing" && appsOwn(kind, id)) found = { state: "app" };
      if (found.state === "missing") return { found, card: null };
    }
    const { share } = args;
    const card = share ? await cardOf(r, share.kind, share.id) : null;
    return {
      found,
      card,
      // A settled page is kept for longer than a picture is: it names none.
      picture:
        card && share && share.kind !== "compare" && !(found?.state === "ok" && found.settled)
          ? await pictureOf(ctx, share.kind, share.id, card, args.now)
          : undefined,
    };
  },
});

/**
 * The matches still to come, of tiers S to B in the next three weeks, as they were last read
 * (`look`): one row that changes every other hour, not the matches themselves, any of which
 * changing would have them all read again.
 */
export const coming = internalQuery({
  args: {},
  returns: v.union(v.null(), upcoming),
  handler: async (ctx) => {
    const source = await usable(ctx);
    return source ? (await keptAhead(ctx, source)).kept : null;
  },
});

/**
 * Read the matches still to come afresh and keep them, unless somebody just has. Those being
 * played are among them, as what they are to a page kept for hours: a match at a time, with a
 * page of its own that says how it stands.
 */
export const look = internalMutation({
  args: { now: v.number() },
  returns: v.union(v.null(), upcoming),
  handler: async (ctx, { now }) => {
    const source = await usable(ctx);
    if (!source) return null;
    const { row, kept } = await keptAhead(ctx, source);
    if (kept.at > now - LOOK_AGAIN) return kept;
    const live = await ctx.db
      .query("matches")
      .withIndex("by_minor_and_live_and_at", (q) => q.eq("minor", undefined).eq("live", true))
      .take(100);
    const all = [
      ...live.map((m) => m.doc),
      ...(await matchesAhead(ctx, clockOf(kept.sample, now))),
    ];
    const matches = all.map((m): Match => ({
      id: m.id,
      tournamentId: m.tournamentId,
      stageId: m.stageId,
      roundId: m.roundId,
      scheduledAt: m.scheduledAt,
      bestOf: m.bestOf,
      status: "scheduled",
      sides: m.sides,
      games: [],
    }));
    if (row) await ctx.db.replace("upcoming", row._id, { at: now, matches });
    else await ctx.db.insert("upcoming", { at: now, matches });
    return { ...kept, at: now, matches };
  },
});

/**
 * What the first page and the schedule need besides the matches: the games, and when the sample
 * was loaded where the store holds the sample (which lives at its own pinned moment). Null
 * while the store is being loaded.
 */
export const base = internalQuery({
  args: {},
  returns: v.union(
    v.null(),
    v.object({ disciplines: v.array(v.any()), sample: v.union(v.null(), v.number()) }),
  ),
  handler: async (ctx) => {
    const source = await usable(ctx);
    if (!source) return null;
    return {
      disciplines: await games(ctx),
      sample: source.kind === "sample" ? source.loadedAt : null,
    };
  },
});

/**
 * How many steps the job takes in one day. The first filling reads every match there is, each
 * whole; all at once that would be a day's reading of everything else many times over. So it
 * goes on from where it stopped, day after day, until it has caught up; from then on a day's
 * new rows are a handful of steps.
 */
const STEPS_A_RUN = 60;

/**
 * The first `most` matches not being played in a range of time, of every tier, in order. The
 * tiers lie apart in the index; they are read side by side, each no further than it is needed.
 */
async function settled(
  ctx: QueryCtx,
  most: number,
  range: (q: AtRange) => IndexRange,
): Promise<Matches> {
  const [main, lower] = ([undefined, true] as const).map((minor) =>
    ctx.db
      .query("matches")
      .withIndex("by_minor_and_live_and_at", (q) => range(q.eq("minor", minor).eq("live", false)))
      [Symbol.asyncIterator](),
  );
  const rows: Matches = [];
  let a = await main!.next();
  let b = await lower!.next();
  while (!(a.done && b.done)) {
    const first =
      b.done ||
      (!a.done && (a.value.at - b.value.at || a.value._creationTime - b.value._creationTime) <= 0);
    rows.push((first ? a : b).value);
    if (rows.length === most) break;
    if (first) a = await main!.next();
    else b = await lower!.next();
  }
  await Promise.all([main!.return?.(), lower!.return?.()]);
  return rows;
}

/**
 * Once a day: every team, player and event new since the last run is added to the lists, and
 * every match that has become two weeks old. It works through the rows a few at a time and
 * calls itself until it is through or has taken its steps for the day (`STEPS_A_RUN`); where
 * it stopped is kept, and the next day goes on from there. The first filling reads every table
 * once, over as many days as that takes; after it a day's run reads only what is new.
 *
 * What it does not do: a match that was not over, or had a side still open, when it became two
 * weeks old is never listed; and what the store later removes stays in its list, where its
 * address then answers "not found".
 *
 * A match is listed by its time and not by when the store first had it: while it is still to
 * come it may have no sides yet, and the sitemap of what is on (`fresh`) lists it meanwhile.
 * A match the store is given long after it was played (history filled in) is past that edge
 * already, and is listed when it is seen as new.
 */
export const index = internalMutation({
  args: {
    edge: v.optional(v.number()),
    phase: v.optional(v.number()),
    /** How many steps this run has left; absent on the first. */
    left: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const source = await ctx.db.query("source").first();
    if (!source || source.loading) return null;
    const left = args.left ?? STEPS_A_RUN;
    let state = await progress(ctx);
    if (!state || state.generation !== source.generation) {
      // A store loaded anew holds other rows: the old lists go, a few at a time.
      const old = await ctx.db.query("sitemaps").take(20);
      for (const row of old) await ctx.db.delete("sitemaps", row._id);
      if (old.length === 20) {
        await ctx.scheduler.runAfter(0, internal.seo.index, { left });
        return null;
      }
      state = {
        generation: source.generation,
        // Matches are first listed by their time (below), all of them; only those the store
        // is given from now on are looked at as new.
        created: { competitors: 0, tournaments: 0, matches: Date.now() },
        at: 0,
        lists: { match: 0, team: 0, player: 0, tournament: 0 },
      };
    }
    // The edge is fixed for the whole run, so that every step agrees on what is settled.
    const edge = args.edge ?? Date.now() - SETTLED;
    const phase = args.phase ?? 0;
    let more = false;

    if (phase === 0) {
      const { rows, more: left } = await made(ctx, "competitors", state.created.competitors, 400);
      await list(
        ctx,
        state,
        "team",
        rows.filter((r) => r.doc.kind === "team").map((r) => r.key),
      );
      await list(
        ctx,
        state,
        "player",
        rows.filter((r) => r.doc.kind === "player").map((r) => r.key),
      );
      if (rows.length) state.created.competitors = rows.at(-1)!._creationTime;
      more = left;
    } else if (phase === 1) {
      const { rows, more: left } = await made(ctx, "tournaments", state.created.tournaments, 200);
      await list(
        ctx,
        state,
        "tournament",
        rows.map((r) => r.key),
      );
      if (rows.length) state.created.tournaments = rows.at(-1)!._creationTime;
      more = left;
    } else if (phase === 2) {
      // New to the store, but played before the place the lists had already reached (below).
      const { at, tie = 0 } = state;
      const { rows, more: left } = await made(ctx, "matches", state.created.matches, STEP);
      await list(
        ctx,
        state,
        "match",
        rows
          .filter((r) => (r.at < at || (r.at === at && r._creationTime <= tie)) && listed(r.doc))
          .map((r) => r.key),
      );
      if (rows.length) state.created.matches = rows.at(-1)!._creationTime;
      more = left;
    } else if (phase === 3) {
      // Many matches share a moment (a round of chess is a hundred games at one time), so the
      // place reached is a moment and, within it, the last row read: first the rest of that
      // moment, then what comes after it.
      const rows = await settled(ctx, STEP, (q) =>
        q.eq("at", state.at).gt("_creationTime", state.tie ?? 0),
      );
      if (rows.length < STEP)
        rows.push(
          ...(await settled(ctx, STEP - rows.length, (q) => q.gt("at", state.at).lte("at", edge))),
        );
      // One the store was given after the look at what is new (above) is left to that look,
      // which lists it tomorrow: listed here as well, it would stand in the lists twice.
      const seen = state.created.matches;
      await list(
        ctx,
        state,
        "match",
        rows.filter((r) => r._creationTime <= seen && listed(r.doc)).map((r) => r.key),
      );
      more = rows.length === STEP;
      const last = rows.at(-1);
      if (more && last) {
        state.at = last.at;
        state.tie = last._creationTime;
      } else if (edge >= state.at) {
        // Through: everything up to the edge has been seen, whatever shares its last moment.
        // (An edge behind the place reached is an older run's; it moves nothing back.)
        state.at = edge;
        state.tie = Number.MAX_SAFE_INTEGER;
      }
    }

    await setProgress(ctx, state);
    if (!more && phase >= 3) return null;
    // Out of steps for today: tomorrow's run goes on from the place reached.
    if (left <= 1) return null;
    await ctx.scheduler.runAfter(0, internal.seo.index, {
      edge,
      phase: more ? phase : phase + 1,
      left: left - 1,
    });
    return null;
  },
});

/** Which lists there are: each kind's count. */
export const lists = internalQuery({
  args: {},
  returns: v.array(v.object({ kind, count: v.number() })),
  handler: async (ctx) => {
    const state = await progress(ctx);
    return KINDS.map((k) => ({ kind: k, count: state?.lists[k] ?? 0 }));
  },
});

/** One list of ids. */
export const shard = internalQuery({
  args: { kind, n: v.number() },
  returns: v.union(v.null(), v.array(v.string())),
  handler: async (ctx, { kind: what, n }) => {
    const row = await ctx.db
      .query("sitemaps")
      .withIndex("by_kind_and_n", (q) => q.eq("kind", what).eq("n", n))
      .first();
    return row?.ids ?? null;
  },
});

/** The pages that are not a team, a player, an event or a match: the games' rankings, the organisations. */
export const others = internalQuery({
  args: {},
  returns: v.object({ games: v.array(disciplineId), orgs: v.array(v.string()) }),
  handler: async (ctx) => {
    if (!(await usable(ctx))) return { games: [], orgs: [] };
    return {
      games: (await games(ctx)).map((d) => d.id),
      orgs: (await ctx.db.query("organizations").take(2000)).map((o) => o.doc.id),
    };
  },
});
