import type { IndexRangeBuilder, NamedIndex, NamedTableInfo } from "convex/server";
import { v } from "convex/values";
import type { Match } from "@bearing/domain";
import { DAY } from "@bearing/domain/days";
import type { DataModel, Doc } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { digestOf, setDigest } from "../digests";

// ---- Sitemaps ----

/**
 * How many addresses one list holds: well under what a sitemap may (50,000), and under what an
 * array in the store may (8,192 values).
 */
export const SHARD = 5000;

/**
 * Matches looked at in one step of the daily job. Each step that finds some writes the last list
 * anew, with up to `SHARD` ids in it, so a day's matches (some 1,500) are few steps. A match with
 * all its games is up to 14 kB: were they all that large, a step would still read a sixth of what
 * one may.
 */
export const STEP = 200;

/** A match is listed for good once it is this long past: by then it is over or never was. */
export const SETTLED = 14 * DAY;

export const KINDS = ["match", "team", "player", "tournament"] as const;

type Kind = (typeof KINDS)[number];

export const kind = v.union(
  v.literal("match"),
  v.literal("team"),
  v.literal("player"),
  v.literal("tournament"),
);

/**
 * How far the daily job has read. `created`: per table, the moment of creation of the last row
 * it has seen. `at`: the scheduled time up to which matches are listed. `lists`: how many lists
 * each kind has. `generation`: the store's, so that a reloaded store starts its lists anew.
 */
interface Progress {
  generation: number;
  created: { competitors: number; tournaments: number; matches: number };
  at: number;
  /** Within the moment `at`, the moment of creation of the last match read. */
  tie?: number;
  lists: Record<Kind, number>;
}

const STATE = "sitemap";

export async function progress(ctx: QueryCtx): Promise<Progress | null> {
  const kept = await digestOf(ctx, STATE);
  try {
    return kept ? (JSON.parse(kept) as Progress) : null;
  } catch {
    return null;
  }
}

export const setProgress = (ctx: MutationCtx, next: Progress) =>
  setDigest(ctx, STATE, JSON.stringify(next));

/** Add ids to a kind's lists: the last one until it is full, then a new one. */
export async function list(ctx: MutationCtx, state: Progress, what: Kind, ids: string[]) {
  let rest = ids;
  while (rest.length) {
    const n = Math.max(0, state.lists[what] - 1);
    const row = await ctx.db
      .query("sitemaps")
      .withIndex("by_kind_and_n", (q) => q.eq("kind", what).eq("n", n))
      .first();
    const room = SHARD - (row?.ids.length ?? 0);
    if (row && room <= 0) {
      await ctx.db.insert("sitemaps", { kind: what, n: n + 1, ids: rest.slice(0, SHARD) });
      state.lists[what] = n + 2;
      rest = rest.slice(SHARD);
      continue;
    }
    const take = rest.slice(0, room);
    if (row) await ctx.db.patch("sitemaps", row._id, { ids: [...row.ids, ...take] });
    else await ctx.db.insert("sitemaps", { kind: what, n, ids: take });
    state.lists[what] = Math.max(state.lists[what], n + 1);
    rest = rest.slice(room);
  }
}

/**
 * Rows of a table made after `cursor`, the oldest first: `most` of them, and with them any made
 * at the very moment of the last, so that the next step, which begins after that moment, misses
 * none. `more` says whether there may be others.
 */
export async function made<T extends "competitors" | "tournaments" | "matches">(
  ctx: QueryCtx,
  table: T,
  cursor: number,
  most: number,
): Promise<{ rows: Doc<T>[]; more: boolean }> {
  const rows = (await ctx.db
    .query(table as "competitors" | "tournaments" | "matches")
    .withIndex("by_creation_time", (q) => q.gt("_creationTime", cursor))
    .take(most)) as unknown as Doc<T>[];
  if (rows.length < most) return { rows, more: false };
  const last = rows.at(-1)!._creationTime;
  const same = (await ctx.db
    .query(table as "competitors" | "tournaments" | "matches")
    .withIndex("by_creation_time", (q) => q.eq("_creationTime", last))
    .take(500)) as unknown as Doc<T>[];
  const had = new Set(rows.map((r) => r._id));
  return { rows: [...rows, ...same.filter((r) => !had.has(r._id))], more: true };
}

export type Matches = Doc<"matches">[];

export type AtRange = IndexRangeBuilder<
  Doc<"matches">,
  NamedIndex<NamedTableInfo<DataModel, "matches">, "by_minor_and_live_and_at">,
  2
>;

/** A match with a page of its own worth finding: over, and between two that are known. */
export function listed(doc: Match): boolean {
  return (
    doc.status === "finished" &&
    !doc.withdrawn &&
    doc.sides.length >= 2 &&
    doc.sides.every((s) => !!s.competitorId)
  );
}
