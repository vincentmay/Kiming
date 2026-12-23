import { v } from "convex/values";
import type { Mark } from "@bearing/domain";
import { DAY } from "@bearing/domain/days";
import type { Doc } from "./_generated/dataModel";
import {
  internalQuery,
  mutation,
  type MutationCtx,
  query,
  type QueryCtx,
} from "./_generated/server";
import {
  AHEAD,
  ASKED,
  BACK,
  competitorByKey,
  dayOf,
  DEFAULT_OPTIONS,
  EARLIER,
  ENTRIES,
  factsBy,
  fixture,
  fixtureOf,
  FOLLOWS,
  kept,
  merged,
  reach,
  type Scope,
  scopeOf,
} from "./lib/calendars";
import { caller, signedIn } from "./lib/caller";
import { rowOf } from "./lib/rows";
import { markOf, marksOf } from "./lib/store/marks";
import { calendarOptions, eventFacts, follow } from "./lib/validators";

/**
 * Calendars: everything an account follows, as one address a calendar app subscribes to, and
 * one match as a file that adds it once (both served by `http.ts`). This file holds the reads
 * behind them and the account's own calendar: its address and its choices. The account chooses
 * what its calendar holds and how it looks, and the same address answers with what it chose
 * from then on, so that nobody subscribes twice.
 *
 * What a team, a player or an event plays was a calendar of its own before there was one per
 * account. The app offers them no more, but their addresses keep working for whoever
 * subscribed to one.
 *
 * A calendar app asks again every half hour or so for as long as it is subscribed, so a calendar
 * reads its own entries and nobody else's: the matches of its events, its teams and its players,
 * each through an index of the short rows (`fixtures.ts`). Until one of those changes, Convex
 * answers from its cache.
 */

/**
 * The matches of these teams, players and events from two weeks before today to two months after
 * it, `ENTRIES` at the most, in the order of their time. What is still to come goes first, the
 * soonest before the rest; the past fills what room is left, its latest matches first. `today`
 * is the start of the day in real time; the sample's own clock is worked out from it here. Null
 * while the store is being loaded.
 */
export const matches = internalQuery({
  args: { competitors: v.array(v.string()), tournaments: v.array(v.string()), today: v.number() },
  returns: v.union(v.null(), v.array(fixture)),
  handler: async (ctx, { competitors, tournaments, today }) => {
    const source = await ctx.db.query("source").first();
    if (!source || source.loading) return null;
    const day = dayOf(source, today);
    const people = competitors.slice(0, ASKED);
    const events = tournaments.slice(0, ASKED - people.length);
    const picked = new Map<string, Doc<"fixtures">>();
    for (const [from, to, order] of [
      [day, day + AHEAD + DAY, "asc"],
      [day - BACK, day, "desc"],
    ] as const) {
      if (picked.size === ENTRIES) break;
      const ofEvents = events.map((id) =>
        ctx.db
          .query("fixtures")
          .withIndex("by_tournamentId_and_at", (q) =>
            q.eq("tournamentId", id).gte("at", from).lt("at", to),
          )
          .order(order),
      );
      const ofPeople = people.map((id) =>
        ctx.db
          .query("fixtureSides")
          .withIndex("by_competitorId_and_at_and_key", (q) =>
            q.eq("competitorId", id).gte("at", from).lt("at", to),
          )
          .order(order),
      );
      for await (const row of merged<Doc<"fixtures"> | Doc<"fixtureSides">>(
        [...ofEvents, ...ofPeople],
        order,
      )) {
        if (picked.size === ENTRIES) break;
        if (picked.has(row.key)) continue;
        const match = "status" in row ? row : await rowOf(ctx, "fixtures", row.key);
        // A game its organiser took out of the event stays "scheduled" for good.
        if (match && !match.withdrawn) picked.set(row.key, match);
      }
    }
    return [...picked.values()].sort((a, b) => a.at - b.at).map(kept);
  },
});

/**
 * What one calendar holds, from its address: a team's, a player's or an event's, or an
 * account's by its secret. Null when there is no account with that secret, or it was replaced.
 * A team, player or event the store does not know (any more) gives an empty calendar, not an
 * error: a calendar app that is told "not found" may drop the subscription for good.
 */
export const scope = internalQuery({
  args: {
    feed: v.union(
      v.object({ kind: v.literal("me"), token: v.string() }),
      v.object({ kind: follow.fields.kind, id: v.string() }),
    ),
    /** The start of the day in real time, as for `matches`. */
    today: v.number(),
  },
  returns: v.union(v.null(), reach),
  handler: async (ctx, { feed, today }): Promise<Scope | null> => {
    const day = dayOf(await ctx.db.query("source").first(), today);
    if (feed.kind === "me") {
      const row = await ctx.db
        .query("calendars")
        .withIndex("by_token", (q) => q.eq("token", feed.token))
        .unique();
      if (!row) return null;
      const options = row.options ?? EARLIER;
      // An account that hides scores reads no result in its calendar either, as in its alerts.
      const hide = (
        await ctx.db
          .query("alertDefaults")
          .withIndex("by_user", (q) => q.eq("user", row.user))
          .first()
      )?.hide;
      const results = options.results && hide !== true;
      const follows = await ctx.db
        .query("follows")
        .withIndex("by_user", (q) => q.eq("user", row.user))
        .take(FOLLOWS);
      // Results the account keeps to watch later stay out of its calendar too.
      const marks: Mark[] = results ? (await marksOf(ctx, row.user)).map(markOf) : [];
      return {
        name: "Kiming",
        description: "Every match of what you follow on Kiming.",
        ...(await scopeOf(
          ctx,
          follows.map((r) => ({ kind: r.kind, id: r.target, ...(r.minor ? { minor: true } : {}) })),
          day,
          options,
        )),
        results,
        reminder: options.reminder,
        ...(marks.length ? { marks } : {}),
      };
    }
    const own = await scopeOf(ctx, [{ kind: feed.kind, id: feed.id }], day);
    let name: string | undefined;
    if (feed.kind === "team" || feed.kind === "player") {
      const doc = (await competitorByKey(ctx, feed.id))?.doc;
      name = doc ? (doc.kind === "team" ? doc.name : doc.handle) : undefined;
    } else if (feed.kind === "tournament") {
      name = own.events[0]?.name;
    }
    return {
      name: name ? `${name} · Kiming` : "Kiming",
      description: name ? `Every match of ${name}, from Kiming.` : "Matches from Kiming.",
      ...own,
    };
  },
});

/** The names of competitors, and what is known of events, for the matches of one calendar. */
export const details = internalQuery({
  args: { competitors: v.array(v.string()), tournaments: v.array(v.string()) },
  returns: v.object({
    names: v.array(v.object({ id: v.string(), name: v.string() })),
    events: v.array(eventFacts),
  }),
  handler: async (ctx, args) => {
    const names = [];
    for (const id of args.competitors.slice(0, 2 * ENTRIES)) {
      const doc = (await competitorByKey(ctx, id))?.doc;
      if (doc) names.push({ id, name: doc.kind === "team" ? doc.name : doc.handle });
    }
    const events = [];
    for (const id of args.tournaments.slice(0, ENTRIES)) {
      const event = await factsBy(ctx, id);
      if (event) events.push(event);
    }
    return { names, events };
  },
});

/** One match, to be added to a calendar once: its schedule, its event and the sides' names. */
export const single = internalQuery({
  args: { id: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      fixture,
      event: v.union(v.null(), eventFacts),
      names: v.array(v.object({ id: v.string(), name: v.string() })),
    }),
  ),
  handler: async (ctx, { id }) => {
    const row = await rowOf(ctx, "matches", id);
    if (!row) return null;
    const event = await factsBy(ctx, row.doc.tournamentId);
    const names = [];
    for (const side of row.doc.sides) {
      const doc = side.competitorId ? (await competitorByKey(ctx, side.competitorId))?.doc : null;
      if (doc && side.competitorId)
        names.push({ id: side.competitorId, name: doc.kind === "team" ? doc.name : doc.handle });
    }
    // Who played, never how it went: a file added once does not change with the result.
    const plain = fixtureOf(row.doc);
    return { fixture: plain, event, names };
  },
});

// ---- The account's own calendar ----

const SIGN_IN = "Sign in to have what you follow in your calendar.";

/**
 * A new secret: 24 random bytes, written as 48 hexadecimal digits. Made from nothing about
 * the account, so that knowing who someone is says nothing about their calendar's address.
 */
function newToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function calendarOf(ctx: QueryCtx | MutationCtx, user: string) {
  return ctx.db
    .query("calendars")
    .withIndex("by_user", (q) => q.eq("user", user))
    .first();
}

/**
 * The secret of the caller's calendar, or null when they have none or nobody is signed in.
 * What the app before the calendar's choices asked; `settings` says more.
 */
export const mine = query({
  args: {},
  returns: v.union(v.null(), v.string()),
  handler: async (ctx) => {
    const user = await caller(ctx);
    if (!user) return null;
    return (await calendarOf(ctx, user))?.token ?? null;
  },
});

/**
 * The caller's calendar: its secret, what it holds and how it looks, and whether it has been
 * taken to a calendar app. Null when they have none or nobody is signed in.
 */
export const settings = query({
  args: {},
  returns: v.union(
    v.null(),
    v.object({ token: v.string(), options: calendarOptions, added: v.boolean() }),
  ),
  handler: async (ctx) => {
    const user = await caller(ctx);
    if (!user) return null;
    const row = await calendarOf(ctx, user);
    if (!row) return null;
    // A calendar from before this was kept was made to be subscribed to.
    return { token: row.token, options: row.options ?? EARLIER, added: row.added ?? true };
  },
});

/** The caller's calendar: the one they have, or a new one. Returns its secret. */
export const open = mutation({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    const user = await signedIn(ctx, SIGN_IN);
    const row = await calendarOf(ctx, user);
    if (row) return row.token;
    const token = newToken();
    await ctx.db.insert("calendars", { user, token, options: DEFAULT_OPTIONS, added: false });
    return token;
  },
});

/**
 * What the caller's calendar holds and how it looks. The address stays the same: a calendar
 * app that has it already gets the new choices the next time it asks.
 */
export const configure = mutation({
  args: { options: calendarOptions },
  returns: v.null(),
  handler: async (ctx, { options }) => {
    const user = await signedIn(ctx, SIGN_IN);
    const row = await calendarOf(ctx, user);
    if (row) await ctx.db.patch("calendars", row._id, { options });
    else await ctx.db.insert("calendars", { user, token: newToken(), options, added: false });
    return null;
  },
});

/** The caller took their calendar to a calendar app: from now on it is theirs, "Your calendar". */
export const added = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const user = await signedIn(ctx, SIGN_IN);
    const row = await calendarOf(ctx, user);
    if (row && row.added === false) await ctx.db.patch("calendars", row._id, { added: true });
    return null;
  },
});

/**
 * A new secret for the caller's calendar. The old address stops working at once: for when it
 * was shared with someone it should not have been.
 */
export const rotate = mutation({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    const user = await signedIn(ctx, SIGN_IN);
    const row = await calendarOf(ctx, user);
    const token = newToken();
    if (row) await ctx.db.patch("calendars", row._id, { token });
    else await ctx.db.insert("calendars", { user, token, options: DEFAULT_OPTIONS, added: false });
    return token;
  },
});
