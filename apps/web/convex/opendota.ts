import {
  type OdHero,
  type OdMatch,
  type OdPro,
  findMaps,
  heroesOf,
  heroesUrl,
  matchUrl,
  perfPlayersOf,
  proMatchesUrl,
  readMatch,
} from "@bearing/domain/opendota";
import { type PerfMap, dotaPerfMap, levelOf } from "@bearing/domain/performance";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { patchShown } from "./changes";
import { keepPerfMaps } from "./performance";
import { game, perfMap } from "./validators";

/**
 * What happened in each finished Dota 2 game of the top tiers, from OpenDota
 * (`packages/domain/src/sources/opendota.ts`): the heroes each side picked and banned, every
 * player's line (kills, deaths, assists, net worth, last hits, damage), the kills of each side
 * and the length. Added to matches PandaScore gave; nothing is made twice.
 *
 * OpenDota asks for no key up to 60 requests a minute and 3,000 a day. Every three hours, for
 * the finished series of the last four days that still lack their lines (tiers S to B, as
 * `pandascore.store` names their events): its list of professional maps, a hundred a page,
 * back to the oldest of those series (two to five pages); then each map of a series found whole
 * (`findMaps`), once. About 10 to 40 requests a run, at most `PER_RUN`, a little over a second
 * apart; a refusal ends the run, and what is left waits for the next.
 *
 * `npx convex run opendota:enrich '{"days":30}'` fills in further back.
 *
 * The same answer gives the performance statistics their map (`perfMaps`, `performance.ts`): each
 * player's lane and minute-10 values, which the match itself does not keep. No request of its own.
 */

const DAY = 24 * 60 * 60 * 1000;
/** Series looked at in one run. */
const SERIES_PER_RUN = 12;
/** Requests one run may make, all told. */
const PER_RUN = 60;
/** Pages of the list of professional maps one run may read. */
const PAGES = 12;
/** Between two requests: OpenDota allows sixty a minute without a key. */
const BREATH = 1100;
const AGENT = { "User-Agent": "Kiming/1.0 (https://kiming.vincentmay.com; non-commercial)" };
/** What a match names when OpenDota filled in its games, for the page's credit. */
export const SOURCE = "OpenDota";

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Finished Dota 2 series of the top tiers that still lack OpenDota's record, the latest first. */
export const targets = internalQuery({
  args: { from: v.number(), to: v.number() },
  returns: v.array(
    v.object({
      key: v.string(),
      at: v.number(),
      scheduledAt: v.string(),
      sides: v.array(
        v.object({
          name: v.string(),
          short: v.string(),
          players: v.array(v.object({ id: v.string(), handle: v.string() })),
        }),
      ),
      winners: v.array(v.union(v.number(), v.null())),
      /** The event's tier, for the performance statistics' level. */
      tier: v.optional(v.string()),
    }),
  ),
  handler: async (ctx, { from, to }) => {
    // Dota 2 events of the top tiers, by id (`pandascore.store`); tiers C and D are left alone.
    const named = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", "dota:").lt("key", "dota:￿"))
      .take(2000);
    const since = new Date(from).toISOString().slice(0, 10);
    const events = new Set(
      named.filter((row) => row.hash >= since).map((row) => row.key.slice("dota:".length)),
    );
    if (!events.size) return [];
    const rows = await ctx.db
      .query("matches")
      .withIndex("by_minor_and_live_and_at", (q) =>
        q.eq("minor", undefined).eq("live", false).gte("at", from).lte("at", to),
      )
      .order("desc")
      .take(1500);
    const wanted = rows
      .filter(
        (row) =>
          events.has(row.doc.tournamentId) &&
          row.doc.status === "finished" &&
          row.doc.sides.length === 2 &&
          row.doc.sides.every((s) => s.competitorId) &&
          row.doc.games.some((g) => g.status === "finished" && !g.lines?.length),
      )
      .slice(0, SERIES_PER_RUN);
    if (!wanted.length) return [];
    // The two sides of each series and who plays for them now, to link the lines.
    const byId = new Map<string, Doc<"competitors">["doc"]>();
    const read = async (key: string) => {
      if (byId.has(key)) return;
      const row = await ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      if (row) byId.set(key, row.doc);
    };
    const rosters = new Map<string, string[]>();
    for (const team of new Set(
      wanted.flatMap((row) => row.doc.sides.map((s) => s.competitorId!)),
    )) {
      await read(team);
      const stints = await ctx.db
        .query("stints")
        .withIndex("by_doc_teamId", (q) => q.eq("doc.teamId", team))
        .take(30);
      for (const s of stints) await read(s.doc.playerId);
      rosters.set(
        team,
        stints.map((s) => s.doc.playerId),
      );
    }
    const tiers = new Map<string, string>();
    for (const id of new Set(wanted.map((row) => row.doc.tournamentId))) {
      const event = await ctx.db
        .query("tournaments")
        .withIndex("by_key", (q) => q.eq("key", id))
        .first();
      if (event) tiers.set(id, event.doc.tier);
    }
    return wanted.map((row) => ({
      key: row.key,
      at: row.at,
      scheduledAt: row.doc.scheduledAt,
      ...(tiers.has(row.doc.tournamentId) && { tier: tiers.get(row.doc.tournamentId) }),
      sides: row.doc.sides.map((side) => {
        const team = byId.get(side.competitorId!);
        return {
          name: team?.kind === "team" ? team.name : "",
          short: team?.kind === "team" ? team.short : "",
          players: (rosters.get(side.competitorId!) ?? []).flatMap((id) => {
            const p = byId.get(id);
            return p?.kind === "player" ? [{ id: p.id, handle: p.handle }] : [];
          }),
        };
      }),
      winners: row.doc.games
        .filter((g) => g.status === "finished")
        .map((g) => (typeof g.winner === "number" ? g.winner : null)),
    }));
  },
});

type Target = {
  key: string;
  at: number;
  scheduledAt: string;
  sides: { name: string; short: string; players: { id: string; handle: string }[] }[];
  winners: (number | null)[];
  tier?: string;
};

/**
 * Write what OpenDota says of a series' finished games into the match, game by game in the
 * order they were played, and name OpenDota among its sources. A game that already has lines
 * keeps them; a game whose winner the store has otherwise is left as it is.
 */
export const apply = internalMutation({
  args: {
    key: v.string(),
    games: v.array(
      v.object({
        firstSide: v.number(),
        scores: v.optional(v.array(v.number())),
        clock: v.optional(v.number()),
        draft: game.fields.draft,
        lines: game.fields.lines,
        winner: v.optional(v.number()),
        ref: v.optional(v.string()),
      }),
    ),
    /** The maps for the performance statistics, where OpenDota parsed them (`dotaPerfMap`). */
    perf: v.optional(v.array(perfMap)),
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("matches")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .first();
    if (!row) return false;
    let n = 0;
    let changed = false;
    const games = row.doc.games.map((g) => {
      if (g.status !== "finished") return g;
      const read = args.games[n++];
      if (!read || g.lines?.length || read.winner !== g.winner) return g;
      changed = true;
      return {
        ...g,
        firstSide: read.firstSide,
        scores: g.scores ?? read.scores,
        clock: g.clock ?? read.clock,
        draft: read.draft ?? g.draft,
        lines: read.lines,
        ref: g.ref ?? read.ref,
      };
    });
    if (!changed) return false;
    const also = row.doc.also?.includes(SOURCE) ? row.doc.also : [...(row.doc.also ?? []), SOURCE];
    await patchShown(ctx, "matches", row, { doc: { ...row.doc, games, also } });
    if (args.perf?.length) await keepPerfMaps(ctx, args.perf);
    return true;
  },
});

/** OpenDota has said: not now. */
class Refused extends Error {}

export const enrich = internalAction({
  args: {
    /** How far back to look, in days. A longer look is asked for by hand, to fill in the past. */
    days: v.optional(v.number()),
  },
  returns: v.object({ series: v.number(), filled: v.number(), requests: v.number() }),
  handler: async (ctx, args) => {
    const none = { series: 0, filled: 0, requests: 0 };
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return none;
    const now = Date.now();
    const days = Math.min(Math.max(args.days ?? 4, 1), 60);
    const wanted: Target[] = await ctx.runQuery(internal.opendota.targets, {
      from: now - days * DAY,
      to: now,
    });
    if (!wanted.length) return none;

    let requests = 0;
    const ask = async <T>(url: string): Promise<T | null> => {
      if (requests >= PER_RUN) return null;
      if (requests) await pause(BREATH);
      requests++;
      const response = await fetch(url, { headers: AGENT }).catch(() => null);
      if (response?.status === 429) throw new Refused();
      if (!response?.ok) return null;
      return (await response.json().catch(() => null)) as T | null;
    };

    let filled = 0;
    try {
      // The professional maps back to a day before the oldest series waiting.
      const oldest = Math.min(...wanted.map((t) => t.at)) - DAY;
      const pro: OdPro[] = [];
      for (let page = 0; page < PAGES; page++) {
        const before = pro.at(-1)?.match_id;
        const list = await ask<OdPro[]>(proMatchesUrl(before));
        if (!Array.isArray(list) || !list.length) break;
        pro.push(...list);
        if (list.at(-1)!.start_time * 1000 < oldest) break;
      }
      if (!pro.length) return { series: wanted.length, filled, requests };
      const list = await ask<OdHero[]>(heroesUrl());
      const heroes = heroesOf(Array.isArray(list) ? list : []);

      for (const target of wanted) {
        const winners = target.winners.map((w) => w ?? undefined);
        const maps = findMaps(pro, target.sides, target.scheduledAt, winners);
        if (!maps) continue;
        const rosters = target.sides.map((s) => s.players);
        // Only the tiers the job follows anyway (S to B) are compared; Dota 2 has one level.
        const compared = !!levelOf(target.tier);
        const games = [];
        const perf: PerfMap[] = [];
        for (const { map, radiant } of maps) {
          const detail = await ask<OdMatch>(matchUrl(map.match_id));
          // A map not yet parsed, or a run out of requests: the series waits for the next run.
          if (!detail?.players?.length) break;
          const read = readMatch(detail, radiant, heroes, rosters);
          const one =
            compared &&
            dotaPerfMap({
              matchId: detail.match_id,
              at: detail.start_time * 1000,
              seconds: detail.duration ?? undefined,
              players: perfPlayersOf(detail, read.lines ?? []),
            });
          if (one) perf.push(one);
          games.push({
            firstSide: read.firstSide ?? radiant,
            ...(read.scores && { scores: read.scores }),
            ...(read.clock !== undefined && { clock: read.clock }),
            draft: read.draft,
            lines: read.lines,
            ...(typeof read.winner === "number" && { winner: read.winner }),
            ...(read.ref && { ref: read.ref }),
          });
        }
        if (games.length !== maps.length) continue;
        if (await ctx.runMutation(internal.opendota.apply, { key: target.key, games, perf }))
          filled++;
      }
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      console.log("OpenDota refused; the rest waits for the next run.");
    }
    return { series: wanted.length, filled, requests };
  },
});
