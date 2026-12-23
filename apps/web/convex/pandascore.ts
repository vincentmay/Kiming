import { v } from "convex/values";
import type { Match } from "@bearing/domain";
import { DAY } from "@bearing/domain/days";
import { mapLiveMatch, PANDA_GAMES } from "@bearing/domain/pandascore";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { plain } from "./lib/compare";
import { digestOf, digestsUnder, setDigest } from "./lib/digests";
import { followGame, followOf, type Listed, readSerie, startsOf } from "./lib/pandascore/editions";
import { Allowance, ask, get, Refused, Spent, token } from "./lib/pandascore/requests";
import { FLOOR, listYear, nextUp, parseYear, type Year } from "./lib/pandascore/years";
import { rowOf } from "./lib/rows";

/**
 * Counter-Strike 2, League of Legends, Rocket League, Valorant, Dota 2 and Rainbow Six Siege
 * from PandaScore.
 *
 * It runs only on real data, and only when the deployment has a token:
 *
 *     npx convex env set PANDASCORE_TOKEN <token>
 *
 * Three jobs read whole editions ("series") the same way (`readSerie`): stages, matches,
 * brackets, rosters.
 *
 * - Every hour `sync` reads, for each game, the editions of tiers S to B with the most matches
 *   around now (`FOLLOW`: ten for the first three games, five for the three added on
 *   2026-11-30), and for the first three a sixth of the editions of tiers C and D, in turn, so
 *   that each of those is read every six hours. Between those runs `ingest.tick` asks for the
 *   matches under way, of every tier.
 * - Every hour `history` reads editions that are over, from this year back as far as the plan
 *   answers, the top tier of each year first (`HISTORY_BUDGET`).
 *
 * The free plan allows 1,000 requests an hour and 60 a minute, and refuses bursts. An edition
 * read whole costs about eight requests (its stages, one or two pages of matches, a bracket and
 * a roster per stage). What each job spends in an hour:
 *
 *     sync, tiers S-B, CS2, League, Rocket League       about 250 (3 lists + 10 editions, each)
 *     sync, tiers C-D, the same three                    at most about 90 (4 editions each)
 *     sync, tiers S-B, Valorant, Dota 2, Siege           about 130 (3 lists + 5 editions, each,
 *                                                        at most 50 a game, a second apart)
 *     refresh, while live                                at most 140 (two a minute, and the
 *                                                        matches just over: about 10 more with
 *                                                        three more games)
 *     ratings                                            at most 120, shared by all six games
 *                                                        (`ratings.ts`)
 *     head to head                                       about 10 (`meetings.ts`)
 *     history                                            at most 210 (was 350), and none once
 *                                                        PandaScore says 250 or fewer are left
 *                                                        -----
 *                                                        about 950
 *
 * The three new games took their 130 from the history, which therefore reads about 40% fewer
 * old editions an hour; nothing the first three games follow now is read less often. The
 * history also stops for whatever the hour's other jobs still need: it is the one that waits.
 */

/** One game: find the editions worth following and read each of them whole. */
export const sync = internalAction({
  args: { game: v.string() },
  returns: v.null(),
  handler: async (ctx, { game }) => {
    const key = token();
    const entry = PANDA_GAMES.find((g) => g.slug === game);
    if (!key || !entry || !(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const follow = followOf(game);
    // The first three games are unlimited: only what PandaScore says is left is noted, for
    // tiers C and D. A game with a budget of its own keeps to it, at its pace.
    const allowance = new Allowance(follow.budget, follow.pace);
    try {
      await followGame(ctx, key, game, entry.discipline, follow, allowance);
    } catch (error) {
      // A paced game's share is spent, or PandaScore's hour is: what it did not reach waits for
      // the next hour. The editions it read before are stored already.
      if (!(error instanceof Spent) && !(error instanceof Refused)) throw error;
      if (error instanceof Refused) console.warn(`pandascore ${game}: ${error.message}`);
    }
    return null;
  },
});

/** Every hour: each game in turn, a little apart, so that the requests are spread out. */
export const syncAll = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (!token() || !(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    // A game added to Kiming since the store was loaded is offered from now on.
    await ctx.runMutation(internal.ingest.games, {});
    const starts = startsOf(PANDA_GAMES.map((g) => g.slug));
    for (const [i, game] of PANDA_GAMES.entries())
      await ctx.scheduler.runAfter(starts[i]!, internal.pandascore.sync, { game: game.slug });
    return null;
  },
});

/** The matches under way, and those the store still thinks are under way but are not. */
export const refresh = internalAction({
  /**
   * The matches the store has as under way, as `ingest.tick` read them. One that ends at the
   * first of a minute's two looks is asked about once more by the second.
   */
  args: { live: v.array(v.string()) },
  returns: v.null(),
  handler: async (ctx, { live }) => {
    const key = token();
    if (!key) return null;
    const running = (await get<Listed[]>("/matches/running?per_page=100", key)) ?? [];
    const fresh: Match[] = [];
    const seen = new Set<string>();
    let rocket = false;
    const take = (m: Listed) => {
      const game = PANDA_GAMES.find((g) => g.videogame === m.videogame?.slug);
      const mapped = game ? mapLiveMatch(m, game.discipline) : null;
      if (!mapped) return;
      fresh.push(mapped);
      seen.add(mapped.id);
      if (game?.discipline === "rocket-league" && mapped.status === "finished") rocket = true;
    };
    for (const m of running) take(m);
    // A match that has dropped out of the running list has ended: read its result.
    const before = live.filter((k) => k.startsWith("ps-match-"));
    for (const id of before.filter((k) => !seen.has(k)).slice(0, 20)) {
      const m = await get<Listed>(`/matches/${id.slice("ps-match-".length)}`, key);
      if (m) take(m);
    }
    if (fresh.length)
      await ctx.runMutation(internal.ingest.refreshMatches, { matches: plain(fresh) });
    // A Rocket League match has just ended: start.gg and ballchasing.com fill in its games later.
    if (rocket) await ctx.runMutation(internal.rocket.ended, {});
    return null;
  },
});

// ---------------------------------------------------------------------------------------------
// History

/**
 * Requests one hour's run of the history may spend, across every game: 350 until 2026-11-30,
 * when Valorant, Dota 2 and Rainbow Six Siege took 130 of them for their hourly sync and 10 for
 * the matches they finish (see the sums at the top).
 */
export const HISTORY_BUDGET = 210;

/** Between two of its requests: PandaScore refuses bursts. */
const HISTORY_PACE = 1_200;

/** Below this many requests left in the hour, as PandaScore counts them, the history waits. */
const HISTORY_RESERVE = 250;

/** One action reads for this long, then hands what is left of the hour's share to the next. */
const HISTORY_SPAN = 4 * 60_000;

/**
 * How much the history may write into the store, in characters of what it hands over, before
 * it stops: the free plan holds half a gigabyte, and live data must always have room. Raised
 * with `KIMING_HISTORY_MB` on a plan that holds more.
 */
const HISTORY_MB = 200;

/** Where the history stands: each game's years, what the sync follows, what was written. */
export const historyState = internalQuery({
  args: {},
  returns: v.object({
    years: v.record(v.string(), v.string()),
    followed: v.array(v.number()),
    written: v.number(),
  }),
  handler: async (ctx) => {
    const rows = await digestsUnder(ctx, "historyq:", 200);
    const followed = await digestsUnder(ctx, "followed:", 20);
    const written = await digestOf(ctx, "historybytes");
    return {
      years: Object.fromEntries(rows.map((r) => [r.key.slice("historyq:".length), r.hash])),
      followed: followed.flatMap((r) => r.hash.split(",").filter(Boolean).map(Number)),
      written: Number(written ?? 0),
    };
  },
});

/** Which of these editions the history has read already. */
export const historyRead = internalQuery({
  args: { ids: v.array(v.number()) },
  returns: v.array(v.number()),
  handler: async (ctx, { ids }) => {
    const out: number[] = [];
    for (const id of ids.slice(0, 4000)) {
      const row = await rowOf(ctx, "digests", `history:${id}`);
      if (row) out.push(id);
    }
    return out;
  },
});

/** A game's year, as listed afresh. */
export const setYear = internalMutation({
  args: { year: v.string(), hash: v.string() },
  returns: v.null(),
  handler: async (ctx, { year, hash }) => {
    await setDigest(ctx, `historyq:${year}`, hash);
    return null;
  },
});

/** One edition read: off its year's list, remembered as read, and its size counted. */
export const historyDone = internalMutation({
  args: { year: v.string(), id: v.number(), size: v.number() },
  returns: v.null(),
  handler: async (ctx, { year, id, size }) => {
    const list = parseYear(await digestOf(ctx, `historyq:${year}`));
    if (list) {
      const items = list.items.filter(([x]) => x !== id);
      await setDigest(ctx, `historyq:${year}`, JSON.stringify({ ...list, items }));
    }
    await setDigest(ctx, `history:${id}`, "read");
    const written = Number((await digestOf(ctx, "historybytes")) ?? 0);
    await setDigest(ctx, "historybytes", String(written + size));
    return null;
  },
});

/**
 * Every hour: editions that are over, read whole, as far back as PandaScore answers. This year
 * first, then the year before, and so on; within a year the top tier first, every game
 * together. Each is read once. A run spends at most `HISTORY_BUDGET` requests, a breath apart,
 * and stops at a refusal; it carries on next hour where it stopped.
 *
 * How far it has got: `npx convex run pandascore:historyState`.
 */
export const history = internalAction({
  args: {
    /** What is left of this hour's share, when a run carries on from another. */
    budget: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const key = token();
    if (!key || !(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const began = Date.now();
    const allowance = new Allowance(
      Math.min(args.budget ?? HISTORY_BUDGET, HISTORY_BUDGET),
      HISTORY_PACE,
      HISTORY_RESERVE,
    );
    const state = await ctx.runQuery(internal.pandascore.historyState, {});
    const cap = Number(process.env.KIMING_HISTORY_MB || HISTORY_MB) * 1_000_000;
    let written = state.written;
    const followed = new Set(state.followed);
    const years = new Map<string, Year>();
    for (const [name, hash] of Object.entries(state.years)) {
      const year = parseYear(hash);
      if (year) years.set(name, year);
    }
    const now = new Date(began);
    const thisYear = now.getUTCFullYear();
    // The oldest year a game has, once a year has been found empty.
    const reach = (game: string) =>
      Math.max(
        FLOOR - 1,
        ...[...years.entries()]
          .filter(([name, y]) => y.end && name.startsWith(`${game}:`))
          .map(([name]) => Number(name.split(":")[1])),
      );
    try {
      for (let year = thisYear; year >= FLOOR; year--) {
        for (const game of PANDA_GAMES) {
          if (year <= reach(game.slug)) continue;
          const name = `${game.slug}:${year}`;
          const had = years.get(name);
          // This year's list grows as editions end; it is made afresh once a day.
          if (had && !(year === thisYear && began - had.at > DAY)) continue;
          const fresh = await listYear(ctx, key, game.slug, year, allowance);
          years.set(name, fresh);
          await ctx.runMutation(internal.pandascore.setYear, {
            year: name,
            hash: JSON.stringify(fresh),
          });
        }
        for (const next of nextUp(years, followed, year)) {
          if (written >= cap) {
            console.log(`The history has written ${written} characters, its limit; it stops.`);
            return null;
          }
          // Not enough left for this one: next hour.
          if (next.cost > allowance.left) return null;
          if (Date.now() - began > HISTORY_SPAN) {
            await ctx.scheduler.runAfter(0, internal.pandascore.history, {
              budget: allowance.left,
            });
            return null;
          }
          const game = PANDA_GAMES.find((g) => g.slug === next.game)!;
          const size = await readSerie(ctx, key, next.id, game.discipline, {
            allowance,
            past: true,
          });
          written += size ?? 0;
          const name = `${next.game}:${year}`;
          await ctx.runMutation(internal.pandascore.historyDone, {
            year: name,
            id: next.id,
            size: size ?? 0,
          });
          const list = years.get(name);
          if (list) list.items = list.items.filter(([id]) => id !== next.id);
        }
      }
    } catch (error) {
      if (error instanceof Spent) return null;
      if (error instanceof Refused) {
        console.log("PandaScore refused the history; it carries on next hour.");
        return null;
      }
      throw error;
    }
    return null;
  },
});

/**
 * How many editions each game has each year, as PandaScore counts them: one request a year
 * and game. Run by hand, to see how long the history has to go:
 * `npx convex run pandascore:census`.
 */
export const census = internalAction({
  args: {},
  returns: v.array(v.object({ game: v.string(), year: v.number(), series: v.number() })),
  handler: async () => {
    const key = token();
    if (!key) return [];
    const out: { game: string; year: number; series: number }[] = [];
    const allowance = new Allowance(120, HISTORY_PACE, HISTORY_RESERVE);
    try {
      for (const game of PANDA_GAMES)
        for (let year = new Date().getUTCFullYear(); year >= FLOOR; year--) {
          const response = await ask(
            `/${game.slug}/series/past?filter[year]=${year}&per_page=1`,
            key,
            allowance,
          );
          const series = Number(response.headers.get("X-Total") ?? 0);
          if (!response.ok || !series) break;
          out.push({ game: game.slug, year, series });
        }
    } catch (error) {
      if (!(error instanceof Spent) && !(error instanceof Refused)) throw error;
    }
    return out;
  },
});
