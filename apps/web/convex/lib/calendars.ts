import { type Infer, v } from "convex/values";
import { type Follow, keepsBack } from "@bearing/domain";
import {
  type Calendar,
  eventEntry,
  type EventFacts,
  type Fixture,
  matchEntry,
} from "@bearing/domain/calendar";
import { DAY, isoDay } from "@bearing/domain/days";
import { SAMPLE_NOW } from "@bearing/domain/sample";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { rowOf } from "./rows";
import { factsOf } from "./store/fixtures";
import { calendarOptions, disciplineId, eventFacts, mark, match } from "./validators";

/** How far back a calendar reaches: last week's matches stay where they were. */
export const BACK = 14 * DAY;

/** How far ahead: a schedule is seldom known further than this. */
export const AHEAD = 60 * DAY;

/** The most matches one calendar holds: a busy game followed whole, over three months. */
export const ENTRIES = 600;

/** The most teams, players and events a calendar asks for: each is two reads of the 4,096 there are. */
export const ASKED = 1500;

export const fixture = match
  .pick("id", "tournamentId", "stageId", "roundId", "scheduledAt", "bestOf", "sides", "status")
  .extend({ score: v.optional(v.array(v.number())) });

/** A match of the weeks around now, as its short row has it (`fixtures.ts`). */
export function kept(row: Doc<"fixtures">): Infer<typeof fixture> {
  const { _id, _creationTime, key: id, at: _at, minor: _m, withdrawn: _w, ...rest } = row;
  // Its score is for the calendars whose owners asked for results, and read by no other.
  return { id, ...rest };
}

/** One match, however long ago, without its score. */
export function fixtureOf(doc: Doc<"matches">["doc"]): Infer<typeof fixture> {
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
export function dayOf(source: Doc<"source"> | null, today: number): number {
  const now =
    source?.kind === "sample" ? Date.parse(SAMPLE_NOW) + (today - source.loadedAt) : today;
  return Math.floor(now / DAY) * DAY;
}

/** The rows of several queries, each in the order of time, as one; read no further than asked. */
export async function* merged<T extends { at: number }>(queries: AsyncIterable<T>[], order: Order) {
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

export const reach = v.object({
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
export const FOLLOWS = 500;

export async function competitorByKey(ctx: QueryCtx, id: string) {
  return rowOf(ctx, "competitors", id);
}

/** What is said of an event: from its short row, or from the event itself once it is long over. */
export async function factsBy(ctx: QueryCtx, id: string): Promise<EventFacts | null> {
  const row = await rowOf(ctx, "eventFacts", id);
  if (row) return row.facts;
  const event = await rowOf(ctx, "tournaments", id);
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
export async function scopeOf(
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
        const since = isoDay(day - BACK - DAY);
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
