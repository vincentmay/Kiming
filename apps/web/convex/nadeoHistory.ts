import {
  type CupType,
  DIVISION,
  type NadeoCup,
  type NadeoLeaderboard,
  type NadeoMatchResults,
  type NadeoRound,
  type NadeoRoundMatch,
  type Race,
  cupId,
  packField,
  raceOf,
} from "@bearing/domain/nadeo";
import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import {
  type ActionCtx,
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import {
  MEET,
  PLATFORMS,
  Refused,
  type Run,
  begin,
  credentials,
  finish,
  get,
  listed,
} from "./nadeo";
import { HOUR, isoDay } from "@bearing/domain/days";

/**
 * Every Trackmania cup since July 2020, for the drivers' rating (RATINGS-V2.md §10.1, build plan
 * phase 7; HISTORY-PLAN.md phase 7): each Cup of the Day and Cup of the Week, the qualifier's 64
 * fastest with their times and Division 1's places, one small row a cup (`races`).
 *
 * Once an hour, at a quarter to (`crons.ts`), a run first looks at the latest cups of both kinds
 * and keeps those over and not yet kept; then it goes on back through Nadeo's list from where
 * the last run stopped, until the list ends. A cup costs four requests (its rounds, Division 1,
 * Division 1's results, the qualifier's fastest) and a page of the list one, at one request a
 * second like every Nadeo job here, at most `BUDGET` a run (five minutes of each hour, half of
 * the two a second Nadeo allows): some 7,200 a day while the history
 * is read (about four days for the ~7,000 cups, the latest years first), then a few a day.
 *
 * The cups' own pages are not written: the store keeps only the latest cups whole (`nadeo.ts`).
 *
 * Pause: `npx convex env set KIMING_TM_HISTORY off --prod`; resume: `env remove`.
 * Watch: `npx convex run nadeoHistory:status --prod`.
 */

/** Requests a run at most: five minutes at one a second. */
const BUDGET = 300;
/** One page of Nadeo's list: six cups, each listed once per platform before the crossplay one. */
const PAGE = 6 * PLATFORMS;
/** What a cup costs. */
const PER_CUP = 4;
/** A cup is kept once its Division 1 has been over for this long. */
const SETTLE = HOUR;
/** After Nadeo turns Kiming away, this long before the next try. */
const PAUSE = 6 * HOUR;
/** Where the run's place in the list is kept. Not under `nadeo:`, which the cup job reads. */
const STATE = "nadeo-history";
const TYPES: CupType[] = ["cotd", "cotw"];

interface State {
  /** The offset in each list to go on from; "done" once its end was reached. */
  cotd?: number | "done";
  cotw?: number | "done";
  /** Rows written, and the earliest cup kept (milliseconds). */
  stored?: number;
  earliest?: number;
  /** No run before this time (Nadeo said no). */
  pause?: number;
}

const raceRow = v.object({
  key: v.string(),
  type: v.union(v.literal("cotd"), v.literal("cotw")),
  edition: v.number(),
  at: v.number(),
  entrants: v.number(),
  field: v.string(),
});

const rowOf = (race: Race) => ({
  key: race.key,
  type: race.type,
  edition: race.edition,
  at: race.at,
  entrants: race.entrants,
  field: packField(race.field),
});

export const state = internalQuery({
  args: {},
  returns: v.union(v.string(), v.null()),
  handler: async (ctx) => {
    const row = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.eq("key", STATE))
      .first();
    return row?.hash ?? null;
  },
});

/** Where the history stands. */
export const status = internalQuery({
  args: {},
  returns: v.any(),
  handler: async (ctx) => {
    const row = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.eq("key", STATE))
      .first();
    const s = parse(row?.hash ?? null);
    return {
      ...s,
      ...(s.earliest && { earliestDay: isoDay(s.earliest) }),
      ...(s.pause && { pausedUntil: new Date(s.pause).toISOString() }),
    };
  },
});

/** Which of these cups are kept already. */
export const known = internalQuery({
  args: { keys: v.array(v.string()) },
  returns: v.array(v.string()),
  handler: async (ctx, { keys }) => {
    const out: string[] = [];
    for (const key of keys.slice(0, 100)) {
      const row = await ctx.db
        .query("races")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      if (row) out.push(key);
    }
    return out;
  },
});

export const put = internalMutation({
  args: { races: v.array(raceRow) },
  returns: v.number(),
  handler: async (ctx, { races }) => {
    let added = 0;
    for (const race of races) {
      const row = await ctx.db
        .query("races")
        .withIndex("by_key", (q) => q.eq("key", race.key))
        .first();
      if (row) continue;
      await ctx.db.insert("races", race);
      added++;
    }
    return added;
  },
});

/** The kept cups in time order, a page at a time: for the rating job and the study's copy. */
export const page = internalQuery({
  args: { from: v.optional(v.number()), paginationOpts: paginationOptsValidator },
  handler: async (ctx, { from, paginationOpts }) =>
    await ctx.db
      .query("races")
      .withIndex("by_at", (q) => q.gte("at", from ?? 0))
      .paginate(paginationOpts),
});

function parse(text: string | null): State {
  try {
    return text ? (JSON.parse(text) as State) : {};
  } catch {
    return {};
  }
}

/**
 * One cup read: null where an answer did not come (it is tried again on a later pass over the
 * latest cups, or left, deep in the list), a record with nobody in it where Nadeo says the cup
 * has no Division 1.
 */
async function raceRead(run: Run, type: CupType, cup: NadeoCup): Promise<Race | null> {
  const cid = cup.competition.id;
  const rounds = await get<NadeoRound[]>(run, `${MEET}/api/competitions/${cid}/rounds`);
  if (!rounds) return null;
  const first = [...rounds].sort((a, b) => a.position - b.position)[0];
  if (!first) return raceOf(type, cup, null, null);
  const divisions = await get<{ matches?: NadeoRoundMatch[] }>(
    run,
    `${MEET}/api/rounds/${first.id}/matches?length=1&offset=0`,
  );
  if (!divisions) return null;
  const d1 = divisions.matches?.find((m) => m.position === 0) ?? divisions.matches?.[0];
  if (!d1) return raceOf(type, cup, null, null);
  const division = await get<NadeoMatchResults>(
    run,
    `${MEET}/api/matches/${d1.id}/results?length=${DIVISION}&offset=0`,
  );
  if (!division) return null;
  const qualifier = await get<NadeoLeaderboard>(
    run,
    `${MEET}/api/challenges/${first.qualifierChallengeId ?? cup.challenge.id}/leaderboard?length=${DIVISION}&offset=0`,
  );
  return raceOf(type, cup, qualifier, division);
}

/** The cups of one page that are over and not kept, read and kept while the budget lasts. */
async function take(
  ctx: ActionCtx,
  run: Run,
  type: CupType,
  cups: NadeoCup[],
  state: State,
): Promise<boolean> {
  const now = Date.now();
  const over = cups.filter((c) => now > c.competition.endDate * 1000 + SETTLE);
  if (!over.length) return true;
  const have = new Set(
    await ctx.runQuery(internal.nadeoHistory.known, {
      keys: over.map((c) => cupId(c.competition.id)),
    }),
  );
  const rows = [];
  let whole = true;
  for (const cup of over) {
    if (have.has(cupId(cup.competition.id))) continue;
    if (BUDGET - run.requests < PER_CUP) {
      whole = false;
      break;
    }
    const race = await raceRead(run, type, cup);
    if (race) rows.push(rowOf(race));
  }
  if (rows.length) {
    state.stored =
      (state.stored ?? 0) + (await ctx.runMutation(internal.nadeoHistory.put, { races: rows }));
    const earliest = Math.min(...rows.map((r) => r.at));
    state.earliest = Math.min(state.earliest ?? earliest, earliest);
  }
  return whole;
}

export const step = internalAction({
  args: {},
  returns: v.object({ requests: v.number(), stored: v.number() }),
  handler: async (ctx) => {
    const account = credentials();
    if (process.env.KIMING_TM_HISTORY === "off" || !account) return { requests: 0, stored: 0 };
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return { requests: 0, stored: 0 };
    const kept: string | null = await ctx.runQuery(internal.nadeoHistory.state, {});
    const state = parse(kept);
    if (state.pause && Date.now() < state.pause) return { requests: 0, stored: 0 };
    delete state.pause;
    const before = state.stored ?? 0;
    const run = await begin(ctx, account.login, account.password);
    const room = () => BUDGET - run.requests > PER_CUP;
    try {
      // The latest cups first: they are what the rating reads next.
      for (const type of TYPES) {
        if (!room()) break;
        const latest = await listed(run, type, PAGE, 0);
        if (latest) await take(ctx, run, type, latest.cups, state);
      }
      // Then on back from where the last run stopped. New cups push the list on, so a page
      // may show cups already kept again; none is skipped.
      for (const type of TYPES) {
        let at = state[type] ?? PAGE;
        while (at !== "done" && room()) {
          const page = await listed(run, type, PAGE, at);
          if (!page) break;
          if (!page.all) {
            at = "done";
            break;
          }
          if (!(await take(ctx, run, type, page.cups, state))) break;
          at += PAGE;
        }
        state[type] = at;
      }
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      console.warn(`Nadeo turned Kiming away (${e.message}); the history waits six hours.`);
      state.pause = Date.now() + PAUSE;
    } finally {
      const next = JSON.stringify(state);
      if (next !== kept)
        await ctx.runMutation(internal.ingest.put, { digest: { key: STATE, hash: next } });
      await finish(ctx, run, "history");
    }
    return { requests: run.requests, stored: (state.stored ?? 0) - before };
  },
});
