import {
  type BcGroup,
  type BcReplay,
  type BcReplaySummary,
  type Lineup,
  alignReplays,
  childGroupsUrl,
  groupsUrl,
  readReplay,
  replayUrl,
  replaysUrl,
  searchTerms,
  seriesGroup,
} from "@bearing/domain/ballchasing";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  type MutationCtx,
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { patchShown } from "./changes";
import { game } from "./validators";

/**
 * Every player's line of the Rocket League games Kiming shows, from the replays uploaded to
 * ballchasing.com (`packages/domain/src/sources/ballchasing.ts`): goals, assists, saves,
 * shots, score, boost and demolitions.
 *
 * It runs only on real data, and only when the deployment has a key:
 *
 *     npx convex env set BALLCHASING_KEY <key>
 *
 * Once a day, and three hours after PandaScore has seen a Rocket League match end
 * (`rocket.ended`), `enrich` looks at the finished series of the last days of events of tiers
 * S to B that still lack their lines. For each it searches the groups made around its day for
 * one that names both teams, lists that group's replays and reads each game's replay, but only
 * where the replays tell the same story as Kiming: as many games, each won by the same team.
 *
 * ballchasing's terms ask that its archive is read through the API and not copied: only the
 * series Kiming shows are looked for, and only the lines the page shows are kept. A series
 * whose group is not found is looked for again on later runs, four times at most.
 *
 * What it asks of ballchasing's free allowance (two a second, 500 lists and 1,000 replays an
 * hour): one request at a time, 0.6 s apart, at most `LISTS` lists and `REPLAYS` replays a run.
 * A 429 is waited out as its `Retry-After` says, once; a second ends the run.
 */

const DAY = 24 * 60 * 60_000;
const HOUR = 60 * 60_000;
/** Series looked at in one run. */
const SERIES_PER_RUN = 10;
/** Lists (group searches, a group's replays) and single replays one run may ask for. */
const LISTS = 50;
const REPLAYS = 80;
/** Between two requests: ballchasing allows two a second. */
const BREATH = 600;
/** Times a series' group is looked for before it is given up. */
const TRIES = 4;
/** Who the lines are credited to on a match's page. */
const SOURCE = "ballchasing.com";
const KEY = "bc:";

function token(): string | undefined {
  return process.env.BALLCHASING_KEY || undefined;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** ballchasing has said: not now, or the run has spent its share. */
class Stop extends Error {}

class Budget {
  lists = 0;
  replays = 0;
  last = 0;
}

/** ballchasing's answer as JSON; null where it did not give one. */
async function ask<T>(key: string, budget: Budget, url: string, kind: "list" | "replay") {
  if (kind === "list" ? budget.lists >= LISTS : budget.replays >= REPLAYS)
    throw new Stop("This run's share of ballchasing is spent.");
  for (let attempt = 0; attempt < 2; attempt++) {
    const wait = budget.last + BREATH - Date.now();
    if (wait > 0) await pause(wait);
    if (kind === "list") budget.lists++;
    else budget.replays++;
    const response = await fetch(url, { headers: { Authorization: key } }).catch(() => null);
    budget.last = Date.now();
    if (response?.status === 429) {
      const after = Number(response.headers.get("Retry-After") ?? "");
      if (attempt === 0 && Number.isFinite(after) && after >= 0 && after <= 60) {
        await pause(after * 1000 + 250);
        continue;
      }
      throw new Stop("ballchasing asked Kiming to wait (429).");
    }
    if (!response?.ok) return null;
    return (await response.json().catch(() => null)) as T | null;
  }
  return null;
}

/** Whether a game already has the lines a replay gives. */
const lined = (g: { lines?: { goals?: number }[] }) =>
  !!g.lines?.some((l) => l.goals !== undefined);

/**
 * Finished Rocket League series of events of tiers S to B, of the last days, that still lack
 * their lines and are not given up: with the names of their teams and everyone who has played
 * for them. Only the Rocket League events are read, by their own index, and their matches by key.
 */
export const targets = internalQuery({
  args: { now: v.number(), days: v.number() },
  returns: v.array(
    v.object({
      key: v.string(),
      at: v.number(),
      tries: v.number(),
      sides: v.array(
        v.object({
          name: v.string(),
          short: v.string(),
          players: v.array(v.object({ id: v.string(), handle: v.string() })),
        }),
      ),
      games: v.array(v.object({ status: v.string(), winner: v.optional(v.number()) })),
    }),
  ),
  handler: async (ctx, { now, days }) => {
    const from = now - days * DAY;
    const events = await ctx.db
      .query("tournaments")
      .withIndex("by_doc_discipline_and_end", (q) =>
        q
          .eq("doc.discipline", "rocket-league")
          .gte("end", new Date(from).toISOString().slice(0, 10)),
      )
      .take(60);
    const wanted: Doc<"matches">[] = [];
    const tries = new Map<string, number>();
    let read = 0;
    for (const event of events) {
      if (event.minor) continue;
      for (const id of event.doc.stages.flatMap((s) => s.rounds.flatMap((r) => r.matchIds))) {
        if (wanted.length >= SERIES_PER_RUN || read++ >= 1500) break;
        const row = await ctx.db
          .query("matches")
          .withIndex("by_key", (q) => q.eq("key", id))
          .first();
        if (!row || row.live || row.at < from || row.at > now) continue;
        if (row.doc.status !== "finished" || row.doc.sides.length !== 2) continue;
        if (!row.doc.sides.every((s) => s.competitorId)) continue;
        const games = row.doc.games.filter((g) => g.status === "finished");
        if (!games.length || games.every(lined)) continue;
        // Looked for before and not found: again only after a while, and only a few times.
        const said = await ctx.db
          .query("digests")
          .withIndex("by_key", (q) => q.eq("key", `${KEY}${row.key}`))
          .first();
        const [, n, at] = (said?.hash ?? "").split(":");
        const count = Number(n ?? 0) || 0;
        if (said?.hash === "found" || count >= TRIES || now - (Number(at) || 0) < 6 * HOUR)
          continue;
        tries.set(row.key, count);
        wanted.push(row);
      }
    }
    const byId = new Map<string, Doc<"competitors">["doc"]>();
    const competitor = async (key: string) => {
      if (byId.has(key)) return byId.get(key);
      const row = await ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      if (row) byId.set(key, row.doc);
      return row?.doc;
    };
    const rosters = new Map<string, { id: string; handle: string }[]>();
    for (const teamId of new Set(wanted.flatMap((m) => m.doc.sides.map((s) => s.competitorId!)))) {
      const stints = await ctx.db
        .query("stints")
        .withIndex("by_doc_teamId", (q) => q.eq("doc.teamId", teamId))
        .take(60);
      const players = [];
      for (const s of stints) {
        const player = await competitor(s.doc.playerId);
        if (player?.kind === "player") players.push({ id: player.id, handle: player.handle });
      }
      rosters.set(teamId, players);
    }
    const out = [];
    for (const row of wanted) {
      const sides = [];
      for (const side of row.doc.sides) {
        const team = await competitor(side.competitorId!);
        sides.push({
          name: team?.kind === "team" ? team.name : "",
          short: team?.kind === "team" ? team.short : "",
          players: rosters.get(side.competitorId!) ?? [],
        });
      }
      out.push({
        key: row.key,
        at: row.at,
        tries: tries.get(row.key) ?? 0,
        sides,
        games: row.doc.games.map((g) => ({
          status: g.status,
          winner: typeof g.winner === "number" ? g.winner : undefined,
        })),
      });
    }
    return out;
  },
});

async function upsert(ctx: MutationCtx, key: string, hash: string) {
  const row = await ctx.db
    .query("digests")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first();
  if (!row) await ctx.db.insert("digests", { key, hash });
  else if (row.hash !== hash) await ctx.db.patch("digests", row._id, { hash });
}

/**
 * The lines of a series' games, written into the match. A game the store has finished with
 * another winner is left alone; the goals, the clock and whether it went to overtime are kept
 * where another source already said them. The match is rewritten only if it changed, and then
 * credits ballchasing.com. Returns whether it was rewritten.
 */
export const apply = internalMutation({
  args: {
    key: v.string(),
    games: v.array(
      v.object({
        index: v.number(),
        winner: v.number(),
        scores: v.array(v.number()),
        clock: v.number(),
        detail: v.optional(v.string()),
        lines: game.fields.lines,
      }),
    ),
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    await upsert(ctx, `${KEY}${args.key}`, "found");
    const row = await ctx.db
      .query("matches")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .first();
    if (!row) return false;
    let shown = false;
    const games = row.doc.games.map((g, i) => {
      const read = args.games.find((x) => x.index === i);
      if (!read || g.status !== "finished") return g;
      if (g.winner !== undefined && g.winner !== read.winner) return g;
      if (read.lines) shown = true;
      return {
        ...g,
        winner: g.winner ?? read.winner,
        scores: g.scores ?? read.scores,
        clock: g.clock ?? read.clock,
        detail: g.detail ?? read.detail,
        lines: lined(g) ? g.lines : (read.lines ?? g.lines),
      };
    });
    const also =
      shown && !row.doc.also?.includes(SOURCE) ? [...(row.doc.also ?? []), SOURCE] : row.doc.also;
    const doc = { ...row.doc, games, also };
    if (JSON.stringify(doc) === JSON.stringify(row.doc)) return false;
    await patchShown(ctx, "matches", row, { doc });
    return true;
  },
});

/** A series whose group was not found, or whose replays did not agree: looked for again later. */
export const missed = internalMutation({
  args: { key: v.string(), tries: v.number(), at: v.number() },
  returns: v.null(),
  handler: async (ctx, { key, tries, at }) => {
    await upsert(ctx, `${KEY}${key}`, `miss:${tries}:${at}`);
    return null;
  },
});

interface Target {
  key: string;
  at: number;
  tries: number;
  sides: Lineup[];
  games: { status: string; winner?: number }[];
}

/** The group of one series: searched for by the teams' names, among groups of its days. */
async function findGroup(key: string, budget: Budget, target: Target): Promise<BcGroup | null> {
  const from = target.at - 12 * HOUR;
  const to = target.at + 4 * DAY;
  for (const term of searchTerms(target.sides).slice(0, 3)) {
    const found = await ask<{ list?: BcGroup[] }>(key, budget, groupsUrl(term, from, to), "list");
    const group = seriesGroup(found?.list ?? [], target.sides);
    if (group) return group;
  }
  return null;
}

/** The replays of a group; where it holds groups and no replays, those of the series' own group. */
async function replaysOf(
  key: string,
  budget: Budget,
  group: BcGroup,
  target: Target,
): Promise<BcReplaySummary[]> {
  const listed = await ask<{ list?: BcReplaySummary[] }>(key, budget, replaysUrl(group.id), "list");
  if (listed?.list?.length) return listed.list;
  const children = await ask<{ list?: BcGroup[] }>(key, budget, childGroupsUrl(group.id), "list");
  const inner = seriesGroup(children?.list ?? [], target.sides);
  if (!inner) return [];
  const again = await ask<{ list?: BcReplaySummary[] }>(key, budget, replaysUrl(inner.id), "list");
  return again?.list ?? [];
}

export const enrich = internalAction({
  args: { days: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const key = token();
    if (!key || !(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const now = Date.now();
    const days = Math.min(Math.max(args.days ?? 4, 1), 30);
    const wanted: Target[] = await ctx.runQuery(internal.ballchasing.targets, { now, days });
    const budget = new Budget();
    let found = 0;
    try {
      for (const target of wanted) {
        const group = await findGroup(key, budget, target);
        const replays = group ? await replaysOf(key, budget, group, target) : [];
        const order = alignReplays(replays, target.sides, target.games);
        if (!order) {
          await ctx.runMutation(internal.ballchasing.missed, {
            key: target.key,
            tries: target.tries + 1,
            at: now,
          });
          continue;
        }
        const games = [];
        for (const { index, id, blue } of order) {
          const replay = await ask<BcReplay>(key, budget, replayUrl(id), "replay");
          const read = replay ? readReplay(replay, blue, target.sides) : null;
          if (!read?.lines || !read.scores) continue;
          const winner = read.scores[0]! > read.scores[1]! ? 0 : 1;
          games.push({
            index,
            winner,
            scores: read.scores,
            clock: read.clock ?? 300,
            ...(read.detail && { detail: read.detail }),
            lines: read.lines,
          });
        }
        // A replay ballchasing has not read yet: the series waits for the next run.
        if (games.length !== order.length) {
          await ctx.runMutation(internal.ballchasing.missed, {
            key: target.key,
            tries: target.tries,
            at: now,
          });
          continue;
        }
        if (await ctx.runMutation(internal.ballchasing.apply, { key: target.key, games })) found++;
      }
    } catch (error) {
      if (!(error instanceof Stop)) throw error;
      console.log(`${error.message} The rest waits for the next run.`);
    }
    console.log(
      `ballchasing: ${wanted.length} series looked at, ${found} filled in, ${budget.lists} lists and ${budget.replays} replays asked for.`,
    );
    return null;
  },
});
