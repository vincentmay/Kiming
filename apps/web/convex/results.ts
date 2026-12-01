import { paginationOptsValidator } from "convex/server";
import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { type MutationCtx, internalMutation, internalQuery, query } from "./_generated/server";
import { disciplineId } from "./validators";

/**
 * Every finished series of the six team games, as far back as PandaScore has them
 * (docs/research/HISTORY-PLAN.md, phase 1), and what a team's page reads of them.
 *
 * `results` holds one row per series: what the ratings are worked out from (`ratings.ts`), and
 * the head-to-head of two teams by the pair (`meetings.ts`). A team's page asks by team, which
 * an index on the pair cannot answer, so every series also has a slim row per side in
 * `teamResults` (by team and time), and each team's count per year is kept in `teamYears`, so
 * that a page reads a dozen small rows for a record of ten years, never the series themselves.
 *
 * Every write of a result goes through `writeResult`, which keeps the three in step in one
 * transaction and stamps the row with when it changed (`seen`): the daily ratings read only
 * what changed since their last run (`ratings.changed`), never the whole table.
 */

/** A result as it is written. */
export const result = v.object({
  key: v.string(),
  game: disciplineId,
  at: v.number(),
  teams: v.array(v.string()),
  names: v.array(v.string()),
  winner: v.optional(v.number()),
  score: v.array(v.number()),
  tier: v.optional(v.string()),
  league: v.optional(v.string()),
  event: v.optional(v.string()),
  stage: v.optional(v.string()),
  lan: v.optional(v.boolean()),
  label: v.optional(v.string()),
  source: v.optional(v.literal("start.gg")),
});
export type Fresh = Infer<typeof result>;

type Stored = Doc<"results">;
type Side = Omit<Doc<"teamResults">, "_id" | "_creationTime">;

/** A value as text with its fields in order and `undefined` left out, so that two compare equal. */
function stable(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(stable).join(",")}]`;
  if (x && typeof x === "object")
    return `{${Object.keys(x)
      .filter((k) => (x as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((x as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(x ?? null);
}
export const same = (a: unknown, b: unknown) => stable(a) === stable(b);

/** The calendar year (UTC) of a moment. */
export const yearOf = (at: number) => new Date(at).getUTCFullYear();

/**
 * A series as each of its two teams' pages list it: the team, the other side, the score from
 * the team's side. None for start.gg's sets (a side there may be a team by its players, which
 * has no page) or for a row without two teams.
 */
export function sidesOf(r: Fresh): Side[] {
  if (r.source) return [];
  const [a, b] = r.teams;
  if (!a || !b || a === b) return [];
  return [0, 1].map((i): Side => {
    const own = r.score[i] ?? 0;
    const theirs = r.score[1 - i] ?? 0;
    return {
      team: r.teams[i]!,
      game: r.game,
      at: r.at,
      key: r.key,
      opponent: r.teams[1 - i]!,
      opponentName: r.names[1 - i] ?? "",
      score: [own, theirs],
      ...(r.winner !== undefined && { won: r.winner === i }),
      ...(r.tier && { tier: r.tier }),
      ...(r.label && { label: r.label }),
    };
  });
}

/** A side's part of its team's year: counted in (+1) or out (−1). */
async function count(ctx: MutationCtx, side: Side, sign: 1 | -1) {
  const year = yearOf(side.at);
  const row = await ctx.db
    .query("teamYears")
    .withIndex("by_team_and_year", (q) => q.eq("team", side.team).eq("year", year))
    .first();
  const won = side.won === true ? 1 : 0;
  const lost = side.won === false ? 1 : 0;
  const drawn = side.won === undefined ? 1 : 0;
  if (!row) {
    if (sign > 0)
      await ctx.db.insert("teamYears", {
        team: side.team,
        game: side.game,
        year,
        played: 1,
        won,
        lost,
        drawn,
      });
    return;
  }
  const played = row.played + sign;
  if (played <= 0) {
    await ctx.db.delete("teamYears", row._id);
    return;
  }
  await ctx.db.patch("teamYears", row._id, {
    played,
    won: Math.max(0, row.won + sign * won),
    lost: Math.max(0, row.lost + sign * lost),
    drawn: Math.max(0, row.drawn + sign * drawn),
  });
}

async function addSides(ctx: MutationCtx, r: Fresh) {
  for (const side of sidesOf(r)) {
    await ctx.db.insert("teamResults", side);
    await count(ctx, side, 1);
  }
}

async function removeSides(ctx: MutationCtx, r: Fresh) {
  for (const side of sidesOf(r)) {
    const rows = await ctx.db
      .query("teamResults")
      .withIndex("by_team_and_at", (q) => q.eq("team", side.team).eq("at", side.at))
      .take(10);
    const row = rows.find((x) => x.key === side.key);
    if (!row) continue;
    await ctx.db.delete("teamResults", row._id);
    const { _id, _creationTime, ...was } = row;
    await count(ctx, was, -1);
  }
}

/** A stored result without the fields the database adds, and without when it changed. */
function freshOf(row: Stored): Fresh {
  const { _id, _creationTime, seen: _seen, ...doc } = row;
  return doc;
}

/**
 * Write one result: inserted where new; where kept, replaced only if it says something new
 * (what the events filled in stays where the payload says nothing). The team rows and counts
 * follow in the same transaction. A row kept before team rows existed (no `seen`) gets them
 * now. Returns what happened, for the caller's count.
 */
export async function writeResult(
  ctx: MutationCtx,
  fresh: Fresh,
  now: number,
): Promise<"new" | "changed" | "same"> {
  const row = await ctx.db
    .query("results")
    .withIndex("by_key", (q) => q.eq("key", fresh.key))
    .first();
  if (!row) {
    await ctx.db.insert("results", { ...fresh, seen: now });
    await addSides(ctx, fresh);
    return "new";
  }
  const was = freshOf(row);
  const doc: Fresh = {
    ...fresh,
    ...(fresh.league === undefined && was.league !== undefined && { league: was.league }),
    ...(fresh.event === undefined && was.event !== undefined && { event: was.event }),
    ...(fresh.stage === undefined && was.stage !== undefined && { stage: was.stage }),
    ...(fresh.label === undefined && was.label !== undefined && { label: was.label }),
  };
  const legacy = row.seen === undefined;
  if (!legacy && same(was, doc)) return "same";
  await ctx.db.replace("results", row._id, { ...doc, seen: now });
  if (legacy) await addSides(ctx, doc);
  else if (!same(sidesOf(was), sidesOf(doc))) {
    await removeSides(ctx, was);
    await addSides(ctx, doc);
  }
  return "changed";
}

/** Patch a result's league, event or stage, keeping `seen` and its team rows in step. */
export async function patchResult(
  ctx: MutationCtx,
  row: Stored,
  patch: Partial<Pick<Fresh, "league" | "event" | "stage" | "label">>,
  now: number,
) {
  await ctx.db.patch("results", row._id, { ...patch, seen: now });
  const was = freshOf(row);
  const doc = { ...was, ...patch };
  if (row.seen === undefined) await addSides(ctx, doc);
  else if (!same(sidesOf(was), sidesOf(doc))) {
    await removeSides(ctx, was);
    await addSides(ctx, doc);
  }
}

/**
 * Remove a result, with its team rows. A removal is the one change `seen` cannot carry, so the
 * ratings' copy of the game's results is marked to be read afresh on their next run.
 */
export async function dropResult(ctx: MutationCtx, row: Stored) {
  await ctx.db.delete("results", row._id);
  if (row.seen !== undefined) await removeSides(ctx, freshOf(row));
  const meta = await ctx.db
    .query("ratingMeta")
    .withIndex("by_key", (q) => q.eq("key", `results:${row.game}`))
    .first();
  if (meta) await ctx.db.patch("ratingMeta", meta._id, { at: 0 });
}

// ---------------------------------------------------------------------------------------------
// Once, after the deployment that adds the team rows

/**
 * Results kept before the team rows existed get theirs, a page at a time, each run scheduling
 * the next: `npx convex run results:sideAll`. Safe to run again: a row that has them (`seen`)
 * is left alone. Reads the table once (about 300 bytes a row).
 */
export const sideAll = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  returns: v.object({ done: v.boolean(), sided: v.number() }),
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db
      .query("results")
      .paginate({ numItems: SIDE_BATCH, cursor: cursor ?? null });
    const now = Date.now();
    let sided = 0;
    for (const row of page.page) {
      if (row.seen !== undefined) continue;
      await ctx.db.patch("results", row._id, { seen: now });
      await addSides(ctx, freshOf(row));
      sided++;
    }
    if (!page.isDone)
      await ctx.scheduler.runAfter(0, internal.results.sideAll, { cursor: page.continueCursor });
    return { done: page.isDone, sided };
  },
});
const SIDE_BATCH = 200;

// ---------------------------------------------------------------------------------------------
// What a team's page reads

/** One series as a team's page lists it, from the team's side. */
const series = v.object({
  id: v.string(),
  at: v.string(),
  event: v.string(),
  opponentId: v.string(),
  opponent: v.string(),
  score: v.array(v.number()),
  won: v.optional(v.boolean()),
  tier: v.optional(v.string()),
});
export type TeamSeries = Infer<typeof series>;

export function seriesOfSide(s: Side): TeamSeries {
  return {
    id: s.key,
    at: new Date(s.at).toISOString(),
    event: s.label ?? "",
    opponentId: s.opponent,
    opponent: s.opponentName,
    score: s.score,
    won: s.won,
    ...(s.tier && { tier: s.tier }),
  };
}

/** The most series one year of one team can list: a busy team plays about 150. */
const YEAR_MOST = 400;

/**
 * A team's record year by year, the latest first (from `teamYears`, about a dozen small rows),
 * and how far back Kiming's series of its game reach (`backfill.coverageOf`).
 */
export const record = query({
  args: { team: v.string() },
  returns: v.object({
    years: v.array(
      v.object({
        year: v.number(),
        played: v.number(),
        won: v.number(),
        lost: v.number(),
        drawn: v.number(),
      }),
    ),
    /** The team's first series that Kiming has. */
    first: v.optional(v.string()),
    /** How far back the game's series are in: complete from this year on, or all of them. */
    reach: v.optional(v.object({ from: v.number(), done: v.boolean() })),
  }),
  handler: async (ctx, { team }) => {
    const rows = await ctx.db
      .query("teamYears")
      .withIndex("by_team_and_year", (q) => q.eq("team", team))
      .order("desc")
      .take(40);
    if (!rows.length) return { years: [] };
    const first = await ctx.db
      .query("teamResults")
      .withIndex("by_team_and_at", (q) => q.eq("team", team))
      .first();
    const game = rows[0]!.game;
    const state = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.eq("key", `backfill:${game}`))
      .first();
    const reach = reachOf(state?.hash);
    return {
      years: rows.map(({ year, played, won, lost, drawn }) => ({
        year,
        played,
        won,
        lost,
        drawn,
      })),
      ...(first && { first: new Date(first.at).toISOString() }),
      ...(reach && { reach }),
    };
  },
});

/**
 * How far back a game's series are complete, from the backfill's cursor (`backfill.ts`): every
 * year after the one it is reading, or every year once it is done. Undefined before it began.
 */
export function reachOf(hash: string | undefined): { from: number; done: boolean } | undefined {
  try {
    const c = JSON.parse(hash ?? "") as { year?: number; done?: boolean; first?: number };
    if (typeof c.year !== "number") return undefined;
    if (c.done) return { from: c.first ?? c.year, done: true };
    return { from: c.year + 1, done: false };
  } catch {
    return undefined;
  }
}

/** A team's series of one year, the latest first. */
export const year = query({
  args: { team: v.string(), year: v.number() },
  returns: v.array(series),
  handler: async (ctx, { team, year }) => {
    const rows = await ctx.db
      .query("teamResults")
      .withIndex("by_team_and_at", (q) =>
        q
          .eq("team", team)
          .gte("at", Date.UTC(year, 0, 1))
          .lt("at", Date.UTC(year + 1, 0, 1)),
      )
      .order("desc")
      .take(YEAR_MOST);
    return rows.map(seriesOfSide);
  },
});

/**
 * Every result, a page at a time, for a copy outside the store (the ratings' backtests,
 * `scripts/research/ratings/pull.mjs`): about 300 bytes a row, so all of them once is about
 * 65 MB of database reads.
 */
export const exportPage = internalQuery({
  args: { paginationOpts: paginationOptsValidator },
  returns: v.object({
    rows: v.array(result),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, { paginationOpts }) => {
    const found = await ctx.db.query("results").paginate(paginationOpts);
    return {
      rows: found.page.map(freshOf),
      isDone: found.isDone,
      continueCursor: found.continueCursor,
    };
  },
});
