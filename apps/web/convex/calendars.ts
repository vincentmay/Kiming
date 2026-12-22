import { type Follow, type Mark, keepsBack } from "@bearing/domain";
import {
  type Calendar,
  type EventFacts,
  type Fixture,
  eventEntry,
  matchEntry,
} from "@bearing/domain/calendar";
import { SAMPLE_NOW } from "@bearing/domain/sample";
import { ConvexError, type Infer, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import {
  type MutationCtx,
  type QueryCtx,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { factsOf } from "./fixtures";
import { calendarOptions, disciplineId, eventFacts, follow, mark, match } from "./validators";
import { markOf, marksOf } from "./watchLater";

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

const DAY = 24 * 60 * 60 * 1000;
/** How far back a calendar reaches: last week's matches stay where they were. */
const BACK = 14 * DAY;
/** How far ahead: a schedule is seldom known further than this. */
const AHEAD = 60 * DAY;

/** The most matches one calendar holds: a busy game followed whole, over three months. */
const ENTRIES = 600;
/** The most teams, players and events a calendar asks for: each is two reads of the 4,096 there are. */
const ASKED = 1500;

export const fixture = match
  .pick("id", "tournamentId", "stageId", "roundId", "scheduledAt", "bestOf", "sides", "status")
  .extend({ score: v.optional(v.array(v.number())) });

/** A match of the weeks around now, as its short row has it (`fixtures.ts`). */
function kept(row: Doc<"fixtures">): Infer<typeof fixture> {
  const { _id, _creationTime, key: id, at: _at, minor: _m, withdrawn: _w, ...rest } = row;
  // Its score is for the calendars whose owners asked for results, and read by no other.
  return { id, ...rest };
}

/** One match, however long ago, without its score. */
function fixtureOf(doc: Doc<"matches">["doc"]): Infer<typeof fixture> {
  return {
    id: doc.id,
    tournamentId: doc.tournamentId,
    stageId: doc.stageId,
    roundId: doc.roundId,
    scheduledAt: doc.scheduledAt,
    bestOf: doc.bestOf,
    sides: doc.sides,
    status: doc.status,
  };
}

/**
 * The day it is in the store when `today` begins in real time: the sample lives at its pinned
 * instant, moved on by the time since it was loaded.
 */
function dayOf(source: Doc<"source"> | null, today: number): number {
  const now =
    source?.kind === "sample" ? Date.parse(SAMPLE_NOW) + (today - source.loadedAt) : today;
  return Math.floor(now / DAY) * DAY;
}

/** The rows of several queries, each in the order of time, as one; read no further than asked. */
async function* merged<T extends { at: number }>(queries: AsyncIterable<T>[], order: Order) {
  const streams = queries.map((q) => q[Symbol.asyncIterator]());
  const heads = await Promise.all(streams.map((s) => s.next()));
  for (;;) {
    let first: { i: number; row: T } | null = null;
    for (const [i, head] of heads.entries())
      if (!head.done && (!first || (order === "asc") === head.value.at < first.row.at))
        first = { i, row: head.value };
    if (!first) return;
    yield first.row;
    heads[first.i] = await streams[first.i]!.next();
  }
}
type Order = "asc" | "desc";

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
        const match =
          "status" in row
            ? row
            : await ctx.db
                .query("fixtures")
                .withIndex("by_key", (q) => q.eq("key", row.key))
                .first();
        // A game its organiser took out of the event stays "scheduled" for good.
        if (match && !match.withdrawn) picked.set(row.key, match);
      }
    }
    return [...picked.values()].sort((a, b) => a.at - b.at).map(kept);
  },
});

const reach = v.object({
  /** What the calendar is called in the app that subscribes to it. */
  name: v.string(),
  description: v.string(),
  /** A match is in the calendar when one of its sides is one of these… */
  competitors: v.array(v.string()),
  /** …or when it is played at one of these events. */
  tournaments: v.array(v.string()),
  /** Events that are in the calendar as entries of their own, over the days they are played. */
  events: v.array(eventFacts),
  /** Say the score of a match that is over: only where the account asked. */
  results: v.optional(v.boolean()),
  /** Minutes before each match that the calendar app reminds of it. */
  reminder: v.optional(v.number()),
  /** What the account keeps to watch later: those results stay out, results or not. */
  marks: v.optional(v.array(mark)),
});
export type Scope = Infer<typeof reach>;

export type Options = Infer<typeof calendarOptions>;

/**
 * What a new calendar holds: the teams, players and events followed, not the games in My games
 * (those are interest, and would fill it), no results (who played, not who won), and a reminder
 * a quarter of an hour before each match.
 */
export const DEFAULT_OPTIONS: Options = {
  competitors: true,
  events: true,
  games: "off",
  results: false,
  reminder: 15,
};

/**
 * What a calendar made before there was a choice holds: the same, without the reminder nobody
 * asked for then, which would otherwise turn up on every match of a subscription overnight.
 */
export const EARLIER: Options = { ...DEFAULT_OPTIONS, games: "big", reminder: 0 };

/** More teams than an organisation fields, more events than a game holds in the store's weeks. */
const ORG_TEAMS = 40;
const GAME_EVENTS = 300;
/** The most follows an account has (see `follows.ts`). */
const FOLLOWS = 500;

async function competitorByKey(ctx: QueryCtx, id: string) {
  return ctx.db
    .query("competitors")
    .withIndex("by_key", (q) => q.eq("key", id))
    .first();
}

/** What is said of an event: from its short row, or from the event itself once it is long over. */
async function factsBy(ctx: QueryCtx, id: string): Promise<EventFacts | null> {
  const row = await ctx.db
    .query("eventFacts")
    .withIndex("by_key", (q) => q.eq("key", id))
    .first();
  if (row) return row.facts;
  const event = await ctx.db
    .query("tournaments")
    .withIndex("by_key", (q) => q.eq("key", id))
    .first();
  return event && factsOf(event.doc);
}

/** The team a player is on now, where the store knows. */
async function teamOf(ctx: QueryCtx, playerId: string): Promise<string | undefined> {
  const stints = await ctx.db
    .query("stints")
    .withIndex("by_doc_playerId", (q) => q.eq("doc.playerId", playerId))
    .take(50);
  return stints.find((s) => !s.doc.to)?.doc.teamId;
}

/**
 * What a set of follows puts in a calendar, read the way the app reads them (`Atlas.touches`):
 * a team; a player, and the team they are on now; an organisation's teams; an event; a game's
 * events, its big ones or (`options.games`) all of them. `options` leaves out what the account
 * chose to leave out.
 */
async function scopeOf(
  ctx: QueryCtx,
  follows: Follow[],
  /** The start of the day it is (`dayOf`). */
  day: number,
  options: Pick<Options, "competitors" | "events" | "games"> = DEFAULT_OPTIONS,
): Promise<Pick<Scope, "competitors" | "tournaments" | "events">> {
  const competitors = new Set<string>();
  const tournaments = new Set<string>();
  const events: EventFacts[] = [];
  for (const f of follows) {
    if (
      f.kind === "tournament"
        ? !options.events
        : f.kind === "discipline"
          ? options.games === "off"
          : !options.competitors
    )
      continue;
    switch (f.kind) {
      case "team":
        competitors.add(f.id);
        break;
      case "player": {
        competitors.add(f.id);
        const team = await teamOf(ctx, f.id);
        if (team) competitors.add(team);
        break;
      }
      case "organization": {
        const teams = await ctx.db
          .query("competitors")
          .withIndex("by_doc_orgId", (q) => q.eq("doc.orgId", f.id))
          .take(ORG_TEAMS);
        for (const t of teams) competitors.add(t.key);
        break;
      }
      case "tournament": {
        tournaments.add(f.id);
        const event = await factsBy(ctx, f.id);
        if (event) events.push(event);
        break;
      }
      case "discipline": {
        // The game's events that can have a match in the calendar: those over for longer than
        // it looks back, and a day for an event that ran over its last one, are not read.
        const since = new Date(day - BACK - DAY).toISOString().slice(0, 10);
        // Its big events (`takesIn`), or every match where the calendar says so. A game's own
        // "every tier" is no longer offered, so one saved before is not read.
        for (const minor of options.games === "all" ? [undefined, true] : [undefined]) {
          const rows = await ctx.db
            .query("eventFacts")
            .withIndex("by_facts_discipline_and_minor_and_end", (q) =>
              q
                .eq("facts.discipline", f.id as Infer<typeof disciplineId>)
                .eq("minor", minor)
                .gte("end", since),
            )
            .order("desc")
            .take(GAME_EVENTS);
          for (const row of rows) tournaments.add(row.key);
        }
        break;
      }
    }
  }
  return { competitors: [...competitors], tournaments: [...tournaments], events };
}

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

/**
 * Puts a calendar together from what the queries above read: the matches and the events of the
 * scope. `lookup` is asked for the names it needs.
 */
export async function assemble(
  scope: Scope,
  matches: Fixture[],
  lookup: (
    competitors: string[],
    tournaments: string[],
  ) => Promise<{ names: { id: string; name: string }[]; events: EventFacts[] }>,
  stamp: number,
): Promise<Calendar> {
  const ids = new Set<string>();
  const events = new Set<string>();
  for (const m of matches) {
    events.add(m.tournamentId);
    // A match of more than two is called by its round, not by who is in it (`matchEntry`).
    if (m.sides.length === 2) for (const s of m.sides) if (s.competitorId) ids.add(s.competitorId);
  }
  const known = matches.length ? await lookup([...ids], [...events]) : { names: [], events: [] };
  const names = new Map(known.names.map((n) => [n.id, n.name]));
  const eventsById = new Map([...known.events, ...scope.events].map((e) => [e.id, e]));
  const marks = scope.marks ?? [];
  // A result is said only where the account asked for results, and not where it keeps the
  // match to watch later.
  const said = (m: Fixture) =>
    !!scope.results && !keepsBack(marks, { ...m, status: m.status ?? "scheduled" });
  return {
    name: scope.name,
    description: scope.description,
    stamp,
    reminder: scope.reminder,
    entries: [
      ...matches.map((m) =>
        matchEntry(m, eventsById.get(m.tournamentId), (id) => names.get(id), said(m)),
      ),
      ...scope.events.map(eventEntry),
    ],
  };
}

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
    const row = await ctx.db
      .query("matches")
      .withIndex("by_key", (q) => q.eq("key", id))
      .first();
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

async function caller(ctx: QueryCtx | MutationCtx): Promise<string | null> {
  return (await ctx.auth.getUserIdentity())?.tokenIdentifier ?? null;
}

async function signedIn(ctx: MutationCtx): Promise<string> {
  const user = await caller(ctx);
  if (!user) throw new ConvexError("Sign in to have what you follow in your calendar.");
  return user;
}

/**
 * A new secret: 24 random bytes, written as 48 hexadecimal digits. Made from nothing about
 * the account, so that knowing who someone is says nothing about their calendar's address.
 */
function newToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function rowOf(ctx: QueryCtx | MutationCtx, user: string) {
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
    return (await rowOf(ctx, user))?.token ?? null;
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
    const row = await rowOf(ctx, user);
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
    const user = await signedIn(ctx);
    const row = await rowOf(ctx, user);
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
    const user = await signedIn(ctx);
    const row = await rowOf(ctx, user);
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
    const user = await signedIn(ctx);
    const row = await rowOf(ctx, user);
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
    const user = await signedIn(ctx);
    const row = await rowOf(ctx, user);
    const token = newToken();
    if (row) await ctx.db.patch("calendars", row._id, { token });
    else await ctx.db.insert("calendars", { user, token, options: DEFAULT_OPTIONS, added: false });
    return token;
  },
});
