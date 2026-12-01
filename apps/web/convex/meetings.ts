import { type Match, seriesScore, winnerOf } from "@bearing/domain";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import {
  type MutationCtx,
  type QueryCtx,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { type TeamSeries, seriesOfSide } from "./results";

/**
 * How two sides have done against each other before, for any two the screens ask about: two
 * teams, or two chess players.
 *
 * Read from what the store holds first, which costs no request to anyone (`between`):
 * - every game and match of the two the store has (`matches`, by the pair of sides): chess
 *   above all, whose players no source is asked about;
 * - what was looked up for the pair before (`meetings`), which reaches back years;
 * - each team's latest hundred series (`histories`);
 * - every series of the six team games PandaScore has, back to the start of its records
 *   (`results`, by the pair; filled in by `backfill.ts`, HISTORY-PLAN.md phase 1).
 *
 * For two teams the store has not looked up within a week, a screen asks for them (`want`):
 * one request to PandaScore for the pair, a breath apart from any other, within a budget a
 * day, and kept. Pairs that meet around now are looked up every three hours besides (`sync`).
 */

const BASE = "https://api.pandascore.co";
const DAY = 24 * 60 * 60 * 1000;
/** Pairs looked up in one run. */
const PAIRS_PER_RUN = 8;
/** A pair's history is asked for again after this long, so that a new meeting gets in. */
const FRESH = 3 * DAY;
/** How far back one team's matches are read: a hundred a page. */
const PAGES = 3;
/** Pairs screens may have looked up in one day, every viewer together. */
export const WANTS_A_DAY = 60;
/** A pair a screen asked for is not looked up again within this long. */
const WANT_FRESH = 7 * DAY;
/** Pairs looked up by one run of `drain`, a breath apart. */
const DRAIN = 10;
/** Rows read from each layer for one pair, at most. */
const LAYER = 200;

const meeting = v.object({
  /** The match as the store would name it, so that one it has can be linked. */
  id: v.string(),
  at: v.string(),
  /** The event's name where it is known, else empty. */
  event: v.string(),
  /** The event's id in the store, where the match is one the store has. */
  eventId: v.optional(v.string()),
  /** Series score, in the order of the pair's two ids. */
  score: v.array(v.number()),
  /** Which of the two won: 0 or 1; absent for a draw or an unknown end. */
  winner: v.optional(v.number()),
});
export type Meeting = typeof meeting.type;
/** A meeting as kept for a pair that was looked up (`meetings`). */
const looked = meeting.omit("eventId");

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The two ids in a fixed order, so that a pair has one name whoever is named first. */
export function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * Meetings from several layers as one list, the latest first: one entry per match, taken from
 * the first layer that has it (the layers go from the most to the least detailed), with the
 * event's name filled in from a later layer where the first lacks it.
 */
export function mergeMeetings(...layers: Meeting[][]): Meeting[] {
  const out = new Map<string, Meeting>();
  for (const layer of layers)
    for (const m of layer) {
      const had = out.get(m.id);
      if (!had) out.set(m.id, m);
      else if (!had.event && m.event) out.set(m.id, { ...had, event: m.event });
    }
  return [...out.values()].sort((x, y) => y.at.localeCompare(x.at));
}

/** A stored match between `a` and another as a meeting, told from `a`'s side; null if not over. */
export function meetingOfMatch(m: Match, a: string): Meeting | null {
  if (m.status !== "finished" || m.sides.length !== 2 || m.withdrawn) return null;
  const first = m.sides[0]?.competitorId === a ? 0 : 1;
  const score = seriesScore(m);
  const won = winnerOf(m);
  return {
    id: m.id,
    at: m.scheduledAt,
    event: "",
    eventId: m.tournamentId,
    score: first === 0 ? score : [...score].reverse(),
    winner: typeof won === "number" ? (won === first ? 0 : 1) : undefined,
  };
}

/** Everything the store holds on the pair, told from `a`'s side. */
export async function stored(
  ctx: QueryCtx,
  a: string,
  b: string,
  /** How many matches of each layer are read at most. */
  most = LAYER,
): Promise<Meeting[]> {
  const played: Meeting[] = [];
  for (const sides of [
    [{ competitorId: a }, { competitorId: b }],
    [{ competitorId: b }, { competitorId: a }],
  ]) {
    const rows = await ctx.db
      .query("matches")
      .withIndex("by_doc_sides_and_at", (q) => q.eq("doc.sides", sides))
      .order("desc")
      .take(most);
    for (const row of rows) {
      const m = meetingOfMatch(row.doc, a);
      if (m) played.push(m);
    }
  }
  const row = await ctx.db
    .query("meetings")
    .withIndex("by_key", (q) => q.eq("key", pairKey(a, b)))
    .first();
  const turned = a > b;
  const cached: Meeting[] = (row?.games ?? []).map((g) =>
    turned
      ? {
          ...g,
          score: [...g.score].reverse(),
          winner: g.winner === undefined ? undefined : 1 - g.winner,
        }
      : g,
  );
  const own: Meeting[] = [];
  for (const [team, other, flip] of [
    [a, b, false],
    [b, a, true],
  ] as const) {
    const history = await ctx.db
      .query("histories")
      .withIndex("by_key", (q) => q.eq("key", team))
      .first();
    for (const g of history?.games ?? []) {
      if (g.opponentId !== other) continue;
      const won = g.won === undefined ? undefined : g.won !== flip;
      own.push({
        id: g.id,
        at: g.at,
        event: g.event,
        score: flip ? [...g.score].reverse() : g.score,
        winner: won === undefined ? undefined : won ? 0 : 1,
      });
    }
  }
  // The rated games' series, by the pair as PandaScore listed it, either way round.
  const results: Meeting[] = [];
  for (const [teams, flip] of [
    [[a, b], false],
    [[b, a], true],
  ] as const) {
    const rows = await ctx.db
      .query("results")
      .withIndex("by_teams_and_at", (q) => q.eq("teams", [...teams]))
      .order("desc")
      .take(most);
    for (const r of rows)
      results.push({
        id: r.key,
        at: new Date(r.at).toISOString(),
        event: r.label ?? "",
        score: flip ? [...r.score].reverse() : r.score,
        winner: r.winner === undefined ? undefined : flip ? 1 - r.winner : r.winner,
      });
  }
  return mergeMeetings(played, cached, own, results);
}

/**
 * What is on record between two competitors, the latest first, as `a` and `b` were given;
 * null where the store holds nothing on them. Reads only the store.
 */
export const between = query({
  args: { a: v.string(), b: v.string() },
  returns: v.union(v.null(), v.array(meeting)),
  handler: async (ctx, { a, b }) => {
    if (!a || !b || a === b) return null;
    const found = await stored(ctx, a, b);
    return found.length ? found : null;
  },
});

const isTeam = (id: string) => /^ps-team-\d+$/.test(id);

/**
 * A screen showing two teams asks for their record to be looked up, where it has not been
 * within a week. At most `WANTS_A_DAY` pairs a day for everyone together; a pair already
 * waiting is not counted twice; both must be teams the store has. Nothing is asked of any
 * source here: the pair waits for `drain`, which asks one at a time. True if it now waits.
 */
export const want = mutation({
  args: { a: v.string(), b: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { a, b }) => {
    if (a === b || !isTeam(a) || !isTeam(b)) return false;
    const key = pairKey(a, b);
    const now = Date.now();
    const held = await ctx.db
      .query("meetings")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first();
    if (held && now - held.checkedAt < WANT_FRESH) return false;
    const note = (k: string) =>
      ctx.db
        .query("digests")
        .withIndex("by_key", (q) => q.eq("key", k))
        .first();
    if (await note(`h2h-q:${key}`)) return false;
    for (const id of [a, b]) {
      const row = await ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", id))
        .first();
      if (row?.doc.kind !== "team") return false;
    }
    const day = `h2h-day:${new Date(now).toISOString().slice(0, 10)}`;
    const spent = await note(day);
    const count = Number(spent?.hash ?? 0);
    if (count >= WANTS_A_DAY) return false;
    if (spent) await ctx.db.patch("digests", spent._id, { hash: String(count + 1) });
    else await ctx.db.insert("digests", { key: day, hash: "1" });
    await ctx.db.insert("digests", { key: `h2h-q:${key}`, hash: String(now) });
    // One run at a time works through what waits (`h2h-drain`: when the run booked began, or 0
    // for none). A run that never said it was done is taken as gone after ten minutes.
    const drain = await note("h2h-drain");
    const booked = Number(drain?.hash ?? 0);
    if (!booked || booked < now - 10 * 60_000) await book(ctx, 0);
    return true;
  },
});

/** Book the next run of `drain`, and note that one is booked. */
async function book(ctx: MutationCtx, after: number) {
  const row = await ctx.db
    .query("digests")
    .withIndex("by_key", (q) => q.eq("key", "h2h-drain"))
    .first();
  const hash = String(Date.now() + after);
  if (row) await ctx.db.patch("digests", row._id, { hash });
  else await ctx.db.insert("digests", { key: "h2h-drain", hash });
  await ctx.scheduler.runAfter(after, internal.meetings.drain, {});
}

/**
 * A run of `drain` is over: another is booked if pairs still wait (a while later if the source
 * asked for a pause), else none is noted as booked. In one transaction with `want`'s check, so
 * a pair asked for meanwhile is never left without a run.
 */
export const drained = internalMutation({
  args: { pause: v.optional(v.boolean()) },
  returns: v.null(),
  handler: async (ctx, { pause }) => {
    const left = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", "h2h-q:").lt("key", "h2h-q:\uffff"))
      .first();
    if (left) {
      await book(ctx, pause ? 15 * 60_000 : 5_000);
      return null;
    }
    const row = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.eq("key", "h2h-drain"))
      .first();
    if (row) await ctx.db.patch("digests", row._id, { hash: "0" });
    return null;
  },
});

/** Pairs waiting to be looked up, the longest waiting first. */
export const waiting = internalQuery({
  args: {},
  returns: v.array(v.string()),
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", "h2h-q:").lt("key", "h2h-q:\uffff"))
      .take(200);
    return rows
      .sort((x, y) => Number(x.hash) - Number(y.hash))
      .slice(0, DRAIN)
      .map((r) => r.key.slice("h2h-q:".length));
  },
});

/** A pair looked up: it no longer waits. */
export const unqueue = internalMutation({
  args: { key: v.string() },
  returns: v.null(),
  handler: async (ctx, { key }) => {
    const row = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.eq("key", `h2h-q:${key}`))
      .first();
    if (row) await ctx.db.delete("digests", row._id);
    return null;
  },
});

/** The series of a page that are between the two teams, in the order of `idA`, `idB`. */
export function meetingsOfPage(list: Listed[], idA: number, idB: number): Meeting[] {
  return list.flatMap((m) => {
    const ids = (m.opponents ?? []).map((o) => o.opponent?.id);
    if (!ids.includes(idA) || !ids.includes(idB)) return [];
    const at = m.begin_at ?? m.scheduled_at;
    if (!at) return [];
    return [
      {
        id: `ps-match-${m.id}`,
        at,
        event: [m.league?.name, m.serie?.full_name ?? m.serie?.name].filter(Boolean).join(" "),
        score: [idA, idB].map((id) => m.results?.find((r) => r.team_id === id)?.score ?? 0),
        winner: m.winner_id === idA ? 0 : m.winner_id === idB ? 1 : undefined,
      },
    ];
  });
}

/**
 * The pairs screens asked for, one request each, a second apart: the first team's finished
 * series against the second (`filter[opponent_id]`), a hundred at most, the newest first.
 * What comes back is checked to be between the two, whatever the filter did, so a page of the
 * team's other series is never taken for meetings. Up to `DRAIN` pairs a run, and another run
 * while more wait (`drained`). No answer, or "too many", ends the run; the pairs wait a quarter
 * of an hour.
 */
export const drain = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const token = process.env.PANDASCORE_TOKEN;
    if (!token || !(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const pairs: string[] = await ctx.runQuery(internal.meetings.waiting, {});
    for (const key of pairs) {
      const [a, b] = key.split("|") as [string, string];
      const [idA, idB] = [a, b].map((id) => Number(id.slice("ps-team-".length))) as [
        number,
        number,
      ];
      await pause(1000);
      const response = await fetch(
        `${BASE}/teams/${idA}/matches?filter[status]=finished&filter[opponent_id]=${idB}&sort=-begin_at&per_page=100`,
        { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } },
      ).catch(() => null);
      if (!response || response.status === 429) {
        await ctx.runMutation(internal.meetings.drained, { pause: true });
        return null;
      }
      if (response.ok) {
        const list = (await response.json().catch(() => null)) as Listed[] | null;
        if (Array.isArray(list))
          await ctx.runMutation(internal.meetings.put, {
            a,
            b,
            games: meetingsOfPage(list, idA, idB),
          });
      }
      // Answered, or refused for good (a team PandaScore no longer has): it waits no more.
      await ctx.runMutation(internal.meetings.unqueue, { key });
    }
    await ctx.runMutation(internal.meetings.drained, {});
    return null;
  },
});

/** Pairs of teams that meet around now and whose history is missing or has gone stale. */
export const wanted = internalQuery({
  args: { now: v.number() },
  returns: v.array(v.object({ a: v.string(), b: v.string() })),
  handler: async (ctx, { now }) => {
    const live = await ctx.db
      .query("matches")
      .withIndex("by_live_and_at", (q) => q.eq("live", true))
      .take(200);
    const near = await ctx.db
      .query("matches")
      .withIndex("by_live_and_at", (q) =>
        q
          .eq("live", false)
          .gte("at", now - 7 * DAY)
          .lte("at", now + 7 * DAY),
      )
      .take(600);
    const out: { a: string; b: string }[] = [];
    const seen = new Set<string>();
    // What is on now first, then what is nearest to now, before or after.
    near.sort((x, y) => Math.abs(x.at - now) - Math.abs(y.at - now));
    for (const row of [...live, ...near]) {
      const [x, y] = row.doc.sides.map((s) => s.competitorId);
      if (row.doc.sides.length !== 2 || !x || !y) continue;
      if (!x.startsWith("ps-team-") || !y.startsWith("ps-team-")) continue;
      const key = pairKey(x, y);
      if (seen.has(key)) continue;
      seen.add(key);
      const held = await ctx.db
        .query("meetings")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      // A pair is settled once their meetings are fresh and each has its own history.
      const known = async (team: string) =>
        !!(await ctx.db
          .query("histories")
          .withIndex("by_key", (q) => q.eq("key", team))
          .first());
      if (held && now - held.checkedAt < FRESH && (await known(x)) && (await known(y))) continue;
      const [a, b] = key.split("|") as [string, string];
      out.push({ a, b });
      if (out.length >= PAIRS_PER_RUN) break;
    }
    return out;
  },
});

const past = v.object({
  id: v.string(),
  at: v.string(),
  event: v.string(),
  opponentId: v.string(),
  opponent: v.string(),
  image: v.optional(v.string()),
  score: v.array(v.number()),
  won: v.optional(v.boolean()),
});
type Past = typeof past.type;

/** Series a team's latest history holds at most. */
const LATEST = 100;

/**
 * A team's latest finished series, the newest first, or null where the store has none: those
 * looked up for it (`histories`, with the opponents' marks) and its series in `results`
 * (`teamResults`), which every team of the six games has, as far back as Kiming has them.
 */
export const history = query({
  args: { team: v.string() },
  returns: v.union(v.null(), v.array(past)),
  handler: async (ctx, { team }) => {
    const row = await ctx.db
      .query("histories")
      .withIndex("by_key", (q) => q.eq("key", team))
      .first();
    const sides = await ctx.db
      .query("teamResults")
      .withIndex("by_team_and_at", (q) => q.eq("team", team))
      .order("desc")
      .take(LATEST);
    if (!row && !sides.length) return null;
    return mergeHistory(row?.games ?? [], sides.map(seriesOfSide)).slice(0, LATEST);
  },
});

/**
 * A team's looked-up history and its series from `results` as one list, the newest first: one
 * entry per match, the looked-up one where both have it (it carries the opponent's mark).
 */
export function mergeHistory(looked: Past[], kept: TeamSeries[]): Past[] {
  const out = new Map<string, Past>();
  for (const g of looked) out.set(g.id, g);
  for (const s of kept) {
    if (out.has(s.id)) continue;
    out.set(s.id, {
      id: s.id,
      at: s.at,
      event: s.event,
      opponentId: s.opponentId,
      opponent: s.opponent,
      score: s.score,
      won: s.won,
    });
  }
  return [...out.values()].sort((x, y) => y.at.localeCompare(x.at));
}

/** Whether a team's history is there and recent enough to leave alone. */
export const historyFresh = internalQuery({
  args: { team: v.string(), now: v.number() },
  returns: v.boolean(),
  handler: async (ctx, { team, now }) => {
    const row = await ctx.db
      .query("histories")
      .withIndex("by_key", (q) => q.eq("key", team))
      .first();
    return !!row && now - row.checkedAt < DAY;
  },
});

export const putHistory = internalMutation({
  args: { team: v.string(), games: v.array(past) },
  returns: v.null(),
  handler: async (ctx, { team, games }) => {
    const row = await ctx.db
      .query("histories")
      .withIndex("by_key", (q) => q.eq("key", team))
      .first();
    const doc = { key: team, checkedAt: Date.now(), games };
    if (row) await ctx.db.replace("histories", row._id, doc);
    else await ctx.db.insert("histories", doc);
    return null;
  },
});

export const put = internalMutation({
  args: { a: v.string(), b: v.string(), games: v.array(looked) },
  returns: v.null(),
  handler: async (ctx, { a, b, games }) => {
    const key = pairKey(a, b);
    const row = await ctx.db
      .query("meetings")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first();
    const doc = { key, checkedAt: Date.now(), games };
    if (row) await ctx.db.replace("meetings", row._id, doc);
    else await ctx.db.insert("meetings", doc);
    return null;
  },
});

interface Listed {
  id: number;
  begin_at?: string | null;
  scheduled_at?: string | null;
  league?: { name?: string };
  serie?: { full_name?: string; name?: string | null };
  opponents?: { opponent?: { id?: number; name?: string; image_url?: string | null } }[];
  results?: { team_id?: number; score?: number }[];
  winner_id?: number | null;
}

export const sync = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const token = process.env.PANDASCORE_TOKEN;
    if (!token || !(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const pairs: { a: string; b: string }[] = await ctx.runQuery(internal.meetings.wanted, {
      now: Date.now(),
    });
    for (const { a, b } of pairs) {
      const [idA, idB] = [a, b].map((id) => Number(id.slice("ps-team-".length))) as [
        number,
        number,
      ];
      const games: Meeting[] = [];
      /** One page of a team's finished series, the newest first; null when PandaScore says stop. */
      const pageOf = async (team: number, page: number): Promise<Listed[] | null> => {
        await pause(700);
        const response = await fetch(
          `${BASE}/teams/${team}/matches?filter[status]=finished&sort=-begin_at&per_page=100&page=${page}`,
          { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } },
        ).catch(() => null);
        if (!response || response.status === 429) return null;
        return response.ok ? ((await response.json().catch(() => [])) as Listed[]) : [];
      };
      /** A team's own history out of its first page. */
      const keep = async (id: string, team: number, list: Listed[]) => {
        const past = list.slice(0, 100).flatMap((m) => {
          const other = m.opponents?.find((o) => o.opponent?.id !== team)?.opponent;
          const at = m.begin_at ?? m.scheduled_at;
          if (!other?.id || !at) return [];
          const own = m.results?.find((r) => r.team_id === team)?.score ?? 0;
          const theirs = m.results?.find((r) => r.team_id === other.id)?.score ?? 0;
          return [
            {
              id: `ps-match-${m.id}`,
              at,
              event: [m.league?.name, m.serie?.full_name ?? m.serie?.name]
                .filter(Boolean)
                .join(" "),
              opponentId: `ps-team-${other.id}`,
              opponent: other.name ?? "",
              image: other.image_url ?? undefined,
              score: [own, theirs],
              won: m.winner_id === team ? true : m.winner_id === other.id ? false : undefined,
            },
          ];
        });
        await ctx.runMutation(internal.meetings.putHistory, { team: id, games: past });
      };
      if (!(await ctx.runQuery(internal.meetings.historyFresh, { team: b, now: Date.now() }))) {
        const theirs = await pageOf(idB, 1);
        // The hour's allowance is used up, or no answer: stop, and carry on next time.
        if (!theirs) return null;
        await keep(b, idB, theirs);
      }
      for (let page = 1; page <= PAGES; page++) {
        const list = await pageOf(idA, page);
        if (!list) return null;
        if (page === 1) await keep(a, idA, list);
        games.push(...meetingsOfPage(list, idA, idB));
        if (list.length < 100) break;
      }
      await ctx.runMutation(internal.meetings.put, { a, b, games });
    }
    return null;
  },
});
