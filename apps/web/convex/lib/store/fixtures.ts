// The matches of the weeks around now, in short (`fixtures` in the schema): what the jobs, the
// alerts and the calendars ask of many matches at once is who plays whom, when, where and how it
// stands, and never what happened inside a game, which is most of a match. Everything that reads
// many matches to find a few reads them here, and only the few it needs from `matches`.
//
// A row is written in the same step as its match (`changes.ts`), and only when something of what
// it says has changed: a move in a game of chess writes the match and leaves its row alone. A
// match long over has no row; its row is let go once a day (`forget`).
//
// Beside them, kept the same way: who is in which of these matches (`fixtureSides`), and the
// events of these weeks in short (`eventFacts`).
import type { WithoutSystemFields } from "convex/server";
import { seriesScore } from "@bearing/domain";
import type { EventFacts } from "@bearing/domain/calendar";
import { DAY, isoDay } from "@bearing/domain/days";
import type { Doc } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { rowOf } from "../rows";

/** How far back the rows reach: past the two weeks of the calendars, which look back furthest. */
export const KEPT = 17 * DAY;

type Match = WithoutSystemFields<Doc<"matches">>;

type Short = WithoutSystemFields<Doc<"fixtures">>;

type Event = WithoutSystemFields<Doc<"tournaments">>;

/** A match in short, or null where it has no row: over, or given up, since before `since`. */
function short(match: Match | null, since: number): Short | null {
  if (!match || (match.at < since && !match.live)) return null;
  const { doc } = match;
  return {
    key: match.key,
    at: match.at,
    ...(match.minor && { minor: true }),
    ...(doc.withdrawn && { withdrawn: true }),
    tournamentId: doc.tournamentId,
    stageId: doc.stageId,
    roundId: doc.roundId,
    scheduledAt: doc.scheduledAt,
    bestOf: doc.bestOf,
    sides: doc.sides,
    status: doc.status,
    ...(doc.status === "finished" && { score: seriesScore(doc) }),
  };
}

/**
 * Keeps a match's row in step with it, given the match before and after a change (null where
 * there was or is none). The sample, whose weeks lie at its own pinned time, keeps every row.
 */
export async function follow(
  ctx: MutationCtx,
  was: Match | null,
  is: Match | null,
  since = Date.now() - KEPT,
) {
  const fresh = short(is, since);
  // The match before the change had its row however long ago it was, until `forget` came by.
  if (JSON.stringify(short(was, 0)) === JSON.stringify(fresh)) return;
  await write(ctx, (is ?? was)!.key, fresh);
}

/** Puts a match's row right, and with it who is in the match. */
async function write(ctx: MutationCtx, key: string, fresh: Short | null) {
  const row = await rowOf(ctx, "fixtures", key);
  if (!row && !fresh) return;
  if (!fresh) await ctx.db.delete("fixtures", row!._id);
  else if (!row) await ctx.db.insert("fixtures", fresh);
  else {
    const { _id, _creationTime, ...held } = row;
    const fields = Object.keys({ ...held, ...fresh }) as (keyof typeof held)[];
    if (fields.every((f) => JSON.stringify(held[f]) === JSON.stringify(fresh[f]))) return;
    await ctx.db.replace("fixtures", _id, fresh);
  }
  await seat(ctx, key, row, fresh);
}

/** Who is in a match, as far as its sides are known, each once. */
export const inIt = (match: Pick<Short, "sides"> | null) =>
  new Set(match?.sides.flatMap((s) => (s.competitorId ? [s.competitorId] : [])));

/** The row that says a team or player is in a match. */
export const seatOf = (ctx: QueryCtx, competitorId: string, at: number, key: string) =>
  ctx.db
    .query("fixtureSides")
    .withIndex("by_competitorId_and_at_and_key", (q) =>
      q.eq("competitorId", competitorId).eq("at", at).eq("key", key),
    )
    .first();

/** Keeps who is in a match in step with its short row, given that row before and after. */
export async function seat(ctx: MutationCtx, key: string, was: Short | null, is: Short | null) {
  const [had, has] = [inIt(was), inIt(is)];
  const moved = was?.at !== is?.at;
  for (const id of had) {
    if (!moved && has.has(id)) continue;
    const row = await seatOf(ctx, id, was!.at, key);
    if (row) await ctx.db.delete("fixtureSides", row._id);
  }
  for (const competitorId of has)
    if (moved || !had.has(competitorId))
      await ctx.db.insert("fixtureSides", { competitorId, at: is!.at, key });
}

/** What is said of an event beside its matches. */
export function factsOf(doc: Event["doc"]): EventFacts {
  return {
    id: doc.id,
    name: doc.name,
    short: doc.short,
    discipline: doc.discipline,
    start: doc.start,
    end: doc.end,
    stages: doc.stages.map((s) => ({
      id: s.id,
      name: s.name,
      rounds: s.rounds.map((r) => ({ id: r.id, name: r.name })),
    })),
  };
}

/** The first day whose events have a row. */
export const firstDay = () => isoDay(Date.now() - KEPT);

/** An event in short, or null where it has no row: over since before the day `since`. */
function shortEvent(
  event: Event | null,
  since: string,
): WithoutSystemFields<Doc<"eventFacts">> | null {
  const end = event ? (event.end ?? event.doc.end) : "";
  if (!event || end < since) return null;
  return { key: event.key, end, ...(event.minor && { minor: true }), facts: factsOf(event.doc) };
}

/** Keeps an event's row in step with it, as `follow` does a match's. */
export async function followEvent(
  ctx: MutationCtx,
  was: Event | null,
  is: Event | null,
  since = firstDay(),
) {
  const fresh = shortEvent(is, since);
  if (JSON.stringify(shortEvent(was, "")) === JSON.stringify(fresh)) return;
  const key = (is ?? was)!.key;
  const row = await rowOf(ctx, "eventFacts", key);
  if (row && fresh) await ctx.db.replace("eventFacts", row._id, fresh);
  else if (row) await ctx.db.delete("eventFacts", row._id);
  else if (fresh) await ctx.db.insert("eventFacts", fresh);
}

/**
 * What is being played whose id begins with `prefix`, told by one source: of the tiers the
 * screens follow (`minor` undefined) or of the lower ones (true).
 */
export function underWay(ctx: QueryCtx, prefix: string, minor: true | undefined) {
  return ctx.db
    .query("fixtures")
    .withIndex("by_minor_and_status_and_key", (q) =>
      q.eq("minor", minor).eq("status", "live").gte("key", prefix).lt("key", `${prefix}\uffff`),
    );
}

/**
 * The matches of some events from `from` to `to` that are not being played, whole, the latest
 * first, one read after the other as they are asked for. Asked for by hand from further back
 * than the rows reach, they are looked for among the matches themselves.
 */
export async function* matchesOf(
  ctx: QueryCtx,
  events: Set<string>,
  { from, to, now }: { from: number; to: number; now: number },
) {
  if (from < now - KEPT) {
    const rows = await ctx.db
      .query("matches")
      .withIndex("by_minor_and_live_and_at", (q) =>
        q.eq("minor", undefined).eq("live", false).gte("at", from).lte("at", to),
      )
      .order("desc")
      .take(1500);
    for (const row of rows) if (events.has(row.doc.tournamentId)) yield row;
    return;
  }
  const rows: Doc<"fixtures">[] = [];
  for (const event of events)
    rows.push(
      ...(await ctx.db
        .query("fixtures")
        .withIndex("by_tournamentId_and_at", (q) =>
          q.eq("tournamentId", event).gte("at", from).lte("at", to),
        )
        .take(1000)),
    );
  for (const { key } of rows.filter((row) => row.status !== "live").sort((a, b) => b.at - a.at)) {
    const match = await rowOf(ctx, "matches", key);
    if (match) yield match;
  }
}
