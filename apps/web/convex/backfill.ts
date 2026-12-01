import type { DisciplineId } from "@bearing/domain";
import { PANDA_GAMES, type PandaPast, leagueOf, mapResult } from "@bearing/domain/pandascore";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import {
  type ActionCtx,
  type MutationCtx,
  internalAction,
  internalMutation,
  internalQuery,
  query,
} from "./_generated/server";
import { Allowance, Spent } from "./pandascore";
import { leagueRow, putLeagueRows } from "./ratings";
import { type Fresh, reachOf, result, writeResult } from "./results";
import { disciplineId } from "./validators";

/**
 * Every finished series of the six team games PandaScore covers, every year and every tier,
 * back to the start of its records: phase 1 of docs/research/HISTORY-PLAN.md ("Phase 1
 * measured" there has the counts: about 216,000 series, 2,200 pages).
 *
 * How it reads: `/{game}/matches/past`, a hundred finished series a page, one calendar year at
 * a time (`range[begin_at]`), the newest first. Newest first, and every game a year at a time
 * together, because then what Kiming has is always one unbroken stretch from today back to a
 * year, the same for every game: a page can say "since 2019" and be right, where reading the
 * oldest first would leave a hole in the middle for days. It also fills first the years that
 * matter most to the ratings and to the head-to-head of teams playing now. Within a closed year
 * the pages do not move; in the current year a series that ends while the year is read pushes
 * the others a place down, so one is read twice, never one missed.
 *
 * Each game's place is a cursor (`backfill:<game>` in `digests`): the year, the next page, the
 * year's count as PandaScore gave it. A page's results and the cursor after it are written in
 * one transaction (`putPage`), so a run that stops anywhere carries on from the page after the
 * last one written; a page read twice writes nothing new (`results.writeResult`). Two empty
 * years in a row end a game.
 *
 * How fast: in the hourly slot of `pandascore.history` (minute 35), with its share of the hour,
 * 210 requests (`KIMING_BACKFILL_BUDGET`, at most 400), 1.2 s apart, and none once PandaScore
 * says 300 or fewer are left in the hour, so the live jobs always have what they need. While it
 * has work, the editions history (phase 2) waits; once it is done, or switched off
 * (`KIMING_BACKFILL=off`), the slot goes back to that. About eleven hours in all.
 *
 * Watch it with `npx convex run backfill:state`.
 */

const BASE = "https://api.pandascore.co";
const PER_PAGE = 100;
/** The first year asked about; PandaScore's records begin some years later. */
const FLOOR = 2010;
/** Requests an hour, unless `KIMING_BACKFILL_BUDGET` says otherwise, and never more than MOST. */
export const BUDGET = 210;
const MOST = 400;
/** Between two requests: about fifty a minute, under PandaScore's sixty. */
const PACE = 1_200;
/** Below this many requests left in PandaScore's hour, the backfill waits for the next. */
const RESERVE = 300;
/** One action reads for this long, then hands what is left of the hour's share to the next. */
const SPAN = 4 * 60_000;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** A calendar year as PandaScore's range filter takes it. */
export function yearRange(year: number): string {
  return `range[begin_at]=${year}-01-01T00:00:00Z,${year}-12-31T23:59:59Z`;
}

/** Where one game's reading stands. */
export interface Cursor {
  /** The year being read, and its next page. */
  year: number;
  page: number;
  /** The year's count of series, as PandaScore gave it with the first page. */
  total?: number;
  /** The oldest year that had any series. */
  first?: number;
  /** Years in a row that had none: two end the game. */
  empty?: number;
  done?: boolean;
  /** Series new or changed in the store, all years together. */
  written?: number;
  /** Failed answers for the page in a row; three skip it. */
  failed?: number;
  /** When the last page was written. */
  at?: number;
}

export function cursorOf(hash: string | undefined, thisYear: number): Cursor {
  try {
    const c = JSON.parse(hash ?? "") as Partial<Cursor>;
    if (typeof c.year === "number" && typeof c.page === "number") return c as Cursor;
  } catch {
    // Nothing kept yet: begin with this year.
  }
  return { year: thisYear, page: 1 };
}

/**
 * The cursor after a page: the next page of the year, or the year before once this one is
 * read (a short page, or as many as the year's count), or the end after two empty years.
 */
export function nextCursor(c: Cursor, listed: number, total: number | undefined): Cursor {
  const count = total ?? c.total;
  const more = listed >= PER_PAGE && (count === undefined || c.page * PER_PAGE < count);
  if (more) return { ...c, page: c.page + 1, total: count, failed: undefined };
  const had = (count ?? 0) > 0 || listed > 0 || c.page > 1;
  const first = had ? c.year : c.first;
  const empty = had ? 0 : (c.empty ?? 0) + 1;
  const base = { ...c, first, empty, total: undefined, failed: undefined };
  if (empty >= 2 || c.year - 1 < FLOOR) return { ...base, page: 1, done: true };
  return { ...base, year: c.year - 1, page: 1 };
}

/** The game to read next: the one whose cursor is at the newest year, so they go together. */
export function nextGame(cursors: Map<string, Cursor>): string | undefined {
  let best: string | undefined;
  for (const { discipline } of PANDA_GAMES) {
    const c = cursors.get(discipline);
    if (!c || c.done) continue;
    if (best === undefined || c.year > cursors.get(best)!.year) best = discipline;
  }
  return best;
}

/** Every game's cursor, and the census if one was kept. */
export const cursors = internalQuery({
  args: {},
  returns: v.object({ cursors: v.record(v.string(), v.string()), census: v.optional(v.string()) }),
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", "backfill:").lt("key", "backfill:￿"))
      .take(20);
    const out: Record<string, string> = {};
    let census: string | undefined;
    for (const r of rows) {
      const name = r.key.slice("backfill:".length);
      if (name === "census") census = r.hash;
      else out[name] = r.hash;
    }
    return { cursors: out, ...(census && { census }) };
  },
});

async function note(ctx: MutationCtx, key: string, hash: string) {
  const row = await ctx.db
    .query("digests")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first();
  if (!row) await ctx.db.insert("digests", { key, hash });
  else if (row.hash !== hash) await ctx.db.patch("digests", row._id, { hash });
}

/**
 * One page of results, and the game's cursor after it, in one transaction. Without a cursor
 * (`team`), only the results. Returns how many were new and how many changed.
 */
export const putPage = internalMutation({
  args: {
    game: disciplineId,
    results: v.array(result),
    leagues: v.array(leagueRow),
    cursor: v.optional(v.string()),
  },
  returns: v.object({ added: v.number(), changed: v.number() }),
  handler: async (ctx, { game, results, leagues, cursor }) => {
    const now = Date.now();
    let added = 0;
    let changed = 0;
    for (const r of results) {
      const what = await writeResult(ctx, r, now);
      if (what === "new") added++;
      else if (what === "changed") changed++;
    }
    if (leagues.length) await putLeagueRows(ctx, leagues);
    if (cursor !== undefined) {
      const key = `backfill:${game}`;
      const row = await ctx.db
        .query("digests")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      const was = cursorOf(row?.hash, new Date(now).getUTCFullYear());
      const c: Cursor = {
        ...(JSON.parse(cursor) as Cursor),
        written: (was.written ?? 0) + added + changed,
        at: now,
      };
      await note(ctx, key, JSON.stringify(c));
    }
    return { added, changed };
  },
});

/** A failed answer for a game's page, counted on its cursor; the third skips the page. */
export const putFailed = internalMutation({
  args: { game: disciplineId, cursor: v.string() },
  returns: v.null(),
  handler: async (ctx, { game, cursor }) => {
    const key = `backfill:${game}`;
    const row = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first();
    const was = cursorOf(row?.hash, new Date().getUTCFullYear());
    const c = JSON.parse(cursor) as Cursor;
    await note(ctx, key, JSON.stringify({ ...c, written: was.written, at: was.at }));
    return null;
  },
});

/** What one page of PandaScore's past matches gives the store. */
function pageOf(list: PandaPast[], game: DisciplineId) {
  const results: Fresh[] = list.flatMap((m) => mapResult(m, game) ?? []);
  const leagues = [
    ...new Map(
      list.flatMap((m) => {
        const l = leagueOf(m);
        return l ? [[l.key, { ...l, game }] as const] : [];
      }),
    ).values(),
  ];
  return { results, leagues };
}

async function ask(path: string, token: string, allowance: Allowance) {
  if (allowance.left <= 0) throw new Spent();
  await allowance.take();
  const response = await fetch(`${BASE}${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  }).catch(() => null);
  const left = response?.headers.get("X-Rate-Limit-Remaining");
  if (left != null && Number.isFinite(Number(left))) allowance.remaining = Number(left);
  return response;
}

/** The hour's share: `KIMING_BACKFILL_BUDGET` where set, never more than MOST. */
function budgetOf(asked?: number): number {
  const set = Number(process.env.KIMING_BACKFILL_BUDGET);
  const hour = Number.isFinite(set) && set > 0 ? set : BUDGET;
  return Math.max(0, Math.min(asked ?? hour, hour, MOST));
}

/** Hand what is left of the hour's slot to the editions history (`pandascore.history`). */
async function handOver(ctx: ActionCtx, left: number) {
  if (left >= 20)
    await ctx.scheduler.runAfter(0, internal.pandascore.history, { budget: Math.min(left, 210) });
}

/**
 * Every hour at minute 35 (`crons.ts`), and on from there in runs of four minutes: pages of
 * finished series, as many as the hour's share allows. Stops for the hour at a refusal (429),
 * at an answer that is not a page, or when PandaScore says 300 or fewer are left.
 */
export const run = internalAction({
  args: {
    /** What is left of this hour's share, when a run carries on from another. */
    budget: v.optional(v.number()),
    /** Read even on a deployment on sample data: for trying it on the development deployment. */
    force: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const token = process.env.PANDASCORE_TOKEN;
    if (!token) return null;
    if (!args.force && !(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const allowance = new Allowance(budgetOf(args.budget), PACE, RESERVE);
    if (process.env.KIMING_BACKFILL === "off") {
      // Switched off: the slot is the editions history's again, as before phase 1.
      if (args.budget === undefined) await handOver(ctx, 210);
      return null;
    }
    const began = Date.now();
    const thisYear = new Date(began).getUTCFullYear();
    const kept: { cursors: Record<string, string> } = await ctx.runQuery(
      internal.backfill.cursors,
      {},
    );
    const cursors = new Map(
      PANDA_GAMES.map((g) => [g.discipline, cursorOf(kept.cursors[g.discipline], thisYear)]),
    );
    try {
      for (;;) {
        const game = nextGame(cursors) as DisciplineId | undefined;
        if (!game) {
          // Every game is in: the rest of the slot goes to the editions history.
          await handOver(ctx, allowance.left);
          return null;
        }
        if (Date.now() - began > SPAN) {
          await ctx.scheduler.runAfter(0, internal.backfill.run, {
            budget: allowance.left,
            ...(args.force && { force: true }),
          });
          return null;
        }
        const c = cursors.get(game)!;
        const slug = PANDA_GAMES.find((g) => g.discipline === game)!.slug;
        const response = await ask(
          `/${slug}/matches/past?filter[status]=finished&${yearRange(c.year)}&sort=-begin_at&per_page=${PER_PAGE}&page=${c.page}`,
          token,
          allowance,
        );
        if (response?.status === 429) {
          console.log("PandaScore refused the backfill; it carries on next hour.");
          return null;
        }
        const list = response?.ok
          ? ((await response.json().catch(() => null)) as PandaPast[] | null)
          : null;
        if (!Array.isArray(list)) {
          // No answer, or one that is not a page: try again next hour; the third time, skip it.
          const failed = (c.failed ?? 0) + 1;
          const next = failed >= 3 ? { ...c, page: c.page + 1, failed: 0 } : { ...c, failed };
          await ctx.runMutation(internal.backfill.putFailed, {
            game,
            cursor: JSON.stringify(next),
          });
          console.log(`Backfill ${game} ${c.year} page ${c.page}: ${response?.status ?? "none"}`);
          return null;
        }
        const total = Number(response!.headers.get("X-Total") ?? Number.NaN);
        const next = nextCursor(c, list.length, Number.isFinite(total) ? total : undefined);
        await ctx.runMutation(internal.backfill.putPage, {
          game,
          ...pageOf(list, game),
          cursor: JSON.stringify(next),
        });
        cursors.set(game, next);
      }
    } catch (error) {
      if (error instanceof Spent) return null;
      throw error;
    }
  },
});

/**
 * One team's finished series, every one PandaScore lists, a hundred a page: to check a team's
 * page before the backfill has reached its years, without moving any cursor. About ten
 * requests for a team of ten years. `npx convex run backfill:team '{"team":"ps-team-3455"}'`.
 */
export const team = internalAction({
  args: { team: v.string(), pages: v.optional(v.number()) },
  returns: v.object({ added: v.number(), changed: v.number(), pages: v.number() }),
  handler: async (ctx, { team, pages = 20 }) => {
    const token = process.env.PANDASCORE_TOKEN;
    const id = Number(team.replace("ps-team-", ""));
    const out = { added: 0, changed: 0, pages: 0 };
    if (!token || !Number.isFinite(id)) return out;
    const allowance = new Allowance(Math.min(pages, 40), PACE, RESERVE);
    try {
      for (let page = 1; page <= pages; page++) {
        const response = await ask(
          `/teams/${id}/matches?filter[status]=finished&sort=-begin_at&per_page=${PER_PAGE}&page=${page}`,
          token,
          allowance,
        );
        if (!response?.ok) break;
        const list = (await response.json()) as (PandaPast & { videogame?: { slug?: string } })[];
        out.pages++;
        const games = new Map<DisciplineId, PandaPast[]>();
        for (const m of list) {
          const g = PANDA_GAMES.find((x) => x.videogame === m.videogame?.slug);
          if (g) games.set(g.discipline, [...(games.get(g.discipline) ?? []), m]);
        }
        for (const [game, matches] of games) {
          const done: { added: number; changed: number } = await ctx.runMutation(
            internal.backfill.putPage,
            { game, ...pageOf(matches, game) },
          );
          out.added += done.added;
          out.changed += done.changed;
        }
        if (list.length < PER_PAGE) break;
      }
    } catch (error) {
      if (!(error instanceof Spent)) throw error;
    }
    return out;
  },
});

/**
 * Where the backfill stands, game by game: the year and page it is at, series written, and the
 * pages left by the census (`census` with `save`). `npx convex run backfill:state`.
 */
export const state = internalQuery({
  args: {},
  returns: v.object({
    games: v.array(
      v.object({
        game: v.string(),
        year: v.number(),
        page: v.number(),
        done: v.boolean(),
        written: v.number(),
        pagesLeft: v.optional(v.number()),
        at: v.optional(v.string()),
      }),
    ),
    pagesLeft: v.optional(v.number()),
    hoursLeft: v.optional(v.number()),
  }),
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", "backfill:").lt("key", "backfill:￿"))
      .take(20);
    const census = parseCensus(rows.find((r) => r.key === "backfill:census")?.hash);
    const thisYear = new Date().getUTCFullYear();
    let sum = 0;
    let known = !!census;
    const games = PANDA_GAMES.map(({ discipline }) => {
      const c = cursorOf(rows.find((r) => r.key === `backfill:${discipline}`)?.hash, thisYear);
      const left = census ? pagesLeft(c, census[discipline] ?? {}) : undefined;
      if (left === undefined) known = false;
      else sum += left;
      return {
        game: discipline,
        year: c.year,
        page: c.page,
        done: !!c.done,
        written: c.written ?? 0,
        ...(left !== undefined && { pagesLeft: left }),
        ...(c.at && { at: new Date(c.at).toISOString() }),
      };
    });
    return {
      games,
      ...(known && { pagesLeft: sum, hoursLeft: Math.round((sum / BUDGET) * 10) / 10 }),
    };
  },
});

type Census = Record<string, Record<string, number>>;

function parseCensus(hash: string | undefined): Census | undefined {
  try {
    const c = JSON.parse(hash ?? "") as Census;
    return c && typeof c === "object" ? c : undefined;
  } catch {
    return undefined;
  }
}

/** Pages a game has left to read, from the census's count per year. */
export function pagesLeft(c: Cursor, years: Record<string, number>): number {
  if (c.done) return 0;
  let left = 0;
  for (const [y, n] of Object.entries(years)) {
    const year = Number(y);
    const pages = Math.ceil(n / PER_PAGE);
    if (year < c.year) left += pages;
    else if (year === c.year) left += Math.max(0, pages - (c.page - 1));
  }
  return left;
}

/** How far back a game's series are complete, for a page that says so. */
export const coverage = query({
  args: { game: disciplineId },
  returns: v.union(v.null(), v.object({ from: v.number(), done: v.boolean() })),
  handler: async (ctx, { game }) => {
    const row = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.eq("key", `backfill:${game}`))
      .first();
    return reachOf(row?.hash) ?? null;
  },
});

/** The census kept, for `state`'s count of pages left. */
export const putCensus = internalMutation({
  args: { census: v.string() },
  returns: v.null(),
  handler: async (ctx, { census }) => {
    await note(ctx, "backfill:census", census);
    return null;
  },
});

/**
 * How many finished series each game has each year, as PandaScore counts them (`X-Total` of a
 * page of one): one request a game and year, about seventy in all, a breath apart. With `save`,
 * kept for `state`. With `probe`, one full page of a game's year besides, to measure what a page
 * weighs (and with `only`, nothing else). Run by hand: `npx convex run backfill:census`.
 */
export const census = internalAction({
  args: {
    save: v.optional(v.boolean()),
    probe: v.optional(
      v.object({ game: v.string(), year: v.number(), page: v.optional(v.number()) }),
    ),
    only: v.optional(v.boolean()),
  },
  returns: v.object({
    years: v.array(v.object({ game: v.string(), year: v.number(), series: v.number() })),
    probe: v.optional(
      v.object({ listed: v.number(), kept: v.number(), bytes: v.number(), keptBytes: v.number() }),
    ),
  }),
  handler: async (ctx, { save, probe, only }) => {
    const token = process.env.PANDASCORE_TOKEN;
    if (!token) return { years: [] };
    const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
    const years: { game: string; year: number; series: number }[] = [];
    let measured;
    if (probe) {
      const game = PANDA_GAMES.find((g) => g.slug === probe.game);
      const response = await fetch(
        `${BASE}/${probe.game}/matches/past?filter[status]=finished&${yearRange(probe.year)}&sort=-begin_at&per_page=${PER_PAGE}&page=${probe.page ?? 1}`,
        { headers },
      );
      const text = await response.text();
      const list = JSON.parse(text) as PandaPast[];
      const kept = game ? list.flatMap((m) => mapResult(m, game.discipline) ?? []) : [];
      measured = {
        listed: list.length,
        kept: kept.length,
        bytes: text.length,
        keptBytes: JSON.stringify(kept).length,
      };
      await pause(PACE);
      if (only) return { years, probe: measured };
    }
    const thisYear = new Date().getUTCFullYear();
    for (const game of PANDA_GAMES) {
      let empty = 0;
      for (let year = thisYear; year >= FLOOR; year--) {
        await pause(PACE);
        const response = await fetch(
          `${BASE}/${game.slug}/matches/past?filter[status]=finished&${yearRange(year)}&per_page=1`,
          { headers },
        );
        if (response.status === 429) return { years, ...(measured && { probe: measured }) };
        const series = Number(response.headers.get("X-Total") ?? 0);
        if (response.ok && series) {
          years.push({ game: game.slug, year, series });
          empty = 0;
        } else if (++empty >= 2) break;
      }
    }
    if (save) {
      const census: Census = {};
      for (const y of years) {
        const game = PANDA_GAMES.find((g) => g.slug === y.game)!.discipline;
        (census[game] ??= {})[y.year] = y.series;
      }
      await ctx.runMutation(internal.backfill.putCensus, { census: JSON.stringify(census) });
    }
    return { years, ...(measured && { probe: measured }) };
  },
});
