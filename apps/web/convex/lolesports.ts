import type { GameEvent } from "@bearing/domain";
import {
  type LolDetails,
  type LolEvent,
  type LolFrame,
  type LolMeta,
  between,
  blueSide,
  findEvent,
  lookTimes,
  playersOf,
  readGame,
  recordingsOf,
  stateOf,
} from "@bearing/domain/lolesports";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  type QueryCtx,
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { patchShown } from "./changes";
import { matchesOf, underWay } from "./fixtures";
import { game, recording } from "./validators";

/**
 * What happens inside a League of Legends game: kills, towers, dragons, barons and gold through
 * the game, added to matches the store already has from PandaScore.
 *
 * It reads the feed behind lolesports.com, which is not a documented API (see
 * `packages/domain/src/sources/lolesports.ts`). It needs the key that site sends with its own
 * requests, set on the deployment so that it can be changed or removed without a release:
 *
 *     npx convex env set LOLESPORTS_KEY <the x-api-key lolesports.com uses>
 *
 * Without it nothing here runs, and League matches show their series only.
 *
 * A game in progress is looked at every thirty seconds. A finished game that has no detail yet
 * is read once, a look a minute from start to end, and never again.
 *
 * Since GRID's official record came in (`grid.ts`), this feed is the record for two things
 * only: a game while it is being played, which GRID has five minutes late, and the course of a
 * game (what fell at which minute, the gold lead by the minute), which GRID's Open Access does
 * not have. For the end of a finished game the page about the match shows GRID's figures
 * where GRID has them, over the ones read here.
 *
 * The same details give the recordings of each game, on YouTube, Twitch and SOOP, in every
 * language the match was cast in, with where in the video each game begins. They are put up
 * some hours after a match, so a finished match is asked again, with the half-hourly run, for
 * as long as it is being filled in and has none.
 */

const API = "https://esports-api.lolesports.com/persisted/gw";
const FEED = "https://feed.lolesports.com/livestats/v1";
const DAY = 24 * 60 * 60 * 1000;
/** Finished games are filled in for this long after they were played. */
const BACKFILL = 5 * DAY;
/** Games read whole in one run: each is about forty requests. */
const GAMES_PER_RUN = 3;
/** The feed runs a little behind the game; asking for the very last seconds returns nothing. */
const LAG = 50_000;

function key(): string | undefined {
  return process.env.LOLESPORTS_KEY || undefined;
}

async function api<T>(path: string, k: string): Promise<T | null> {
  const response = await fetch(`${API}/${path}`, { headers: { "x-api-key": k } });
  return response.ok ? ((await response.json()) as T) : null;
}

/** A few seconds of a game from a moment on, and who sits where in it. */
async function look(
  gameId: string,
  startingTime?: string,
): Promise<{ frames: LolFrame[]; meta?: LolMeta }> {
  const query = startingTime ? `?startingTime=${startingTime}` : "";
  const response = await fetch(`${FEED}/window/${gameId}${query}`);
  if (!response.ok || response.status === 204) return { frames: [] };
  const body = (await response.json().catch(() => null)) as {
    frames?: LolFrame[];
    gameMetadata?: LolMeta;
  } | null;
  return { frames: body?.frames ?? [], meta: body?.gameMetadata };
}

async function frames(gameId: string, startingTime?: string): Promise<LolFrame[]> {
  return (await look(gameId, startingTime)).frames;
}

const mark = (ms: number) =>
  new Date(Math.floor(ms / 10_000) * 10_000).toISOString().replace(".000Z", "Z");

/** The day an event's last day must not lie before for its games to be filled in still. */
const lately = (now: number) => new Date(now - BACKFILL - DAY).toISOString().slice(0, 10);

/**
 * Of the matches being played (`underWay`), those of League, by key. Whether an event is one of
 * League's top tiers is told by its id alone (`pandascore.store`): the events themselves are
 * large and are not read. Tiers C and D keep the series and no more.
 */
export async function leagueOf(
  ctx: QueryCtx,
  live: Doc<"fixtures">[],
  now: number,
): Promise<string[]> {
  const since = lately(now);
  const league = new Map<string, boolean>();
  const keys: string[] = [];
  for (const { key, tournamentId, minor } of live) {
    if (minor) continue;
    if (!league.has(tournamentId)) {
      const row = await ctx.db
        .query("digests")
        .withIndex("by_key", (q) => q.eq("key", `league:${tournamentId}`))
        .first();
      league.set(tournamentId, !!row && row.hash >= since);
    }
    if (league.get(tournamentId)) keys.push(key);
  }
  return keys;
}

/** League matches that are being played, or were played lately and still lack their detail. */
export const targets = internalQuery({
  args: {
    now: v.number(),
    /** Only what is being played now; the days behind it are not looked through. */
    live: v.boolean(),
  },
  handler: async (ctx, { now, live: liveOnly }) => {
    const live: Doc<"matches">[] = [];
    const playing = await underWay(ctx, "ps-", undefined).take(500);
    for (const key of await leagueOf(ctx, playing, now)) {
      const row = await ctx.db
        .query("matches")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      if (row) live.push(row);
    }
    // Looking through the days behind is the costly part, and is left to the three-hourly run.
    const recent: Doc<"matches">[] = [];
    if (!liveOnly) {
      const since = lately(now);
      const named = await ctx.db
        .query("digests")
        .withIndex("by_key", (q) => q.gte("key", "league:").lt("key", "league:\uffff"))
        .take(4000);
      const events = named
        .filter((row) => row.hash >= since)
        .map((row) => row.key.slice("league:".length));
      for await (const row of matchesOf(ctx, new Set(events), {
        from: now - BACKFILL,
        to: now,
        now,
      }))
        recent.push(row);
      recent.reverse();
    }
    const wanted = [...live, ...recent];
    const named = wanted.filter(
      (row) => row.doc.sides.length === 2 && row.doc.sides.every((s) => s.competitorId),
    );
    const detail = named.filter(
      (row) =>
        row.doc.status === "live" ||
        row.doc.games.some((g) => g.status === "finished" && (!g.events || !g.lead)),
    );
    // A match only waiting for its recordings comes after those still to be read, the latest
    // first, and a few a run: each costs a request every half hour until they are up.
    const vodsOnly = liveOnly
      ? []
      : named
          .filter(
            (row) =>
              !detail.includes(row) &&
              row.doc.status === "finished" &&
              !row.doc.games.some((g) => g.vods?.length),
          )
          .reverse()
          .slice(0, 12);
    const filled = [...detail, ...vodsOnly];
    const out = [];
    for (const row of filled.slice(0, 40)) {
      const sides = [];
      for (const side of row.doc.sides) {
        const team = await ctx.db
          .query("competitors")
          .withIndex("by_key", (q) => q.eq("key", side.competitorId ?? ""))
          .first();
        sides.push({
          name: team?.doc.kind === "team" ? team.doc.name : "",
          short: team?.doc.kind === "team" ? team.doc.short : "",
        });
      }
      out.push({
        key: row.key,
        scheduledAt: row.doc.scheduledAt,
        /** Over, and without a recording of any of its games yet. */
        wantsVods: row.doc.status === "finished" && !row.doc.games.some((g) => g.vods?.length),
        sides,
        games: row.doc.games.map((g) => ({
          status: g.status,
          startedAt: g.startedAt,
          clock: g.clock,
          // A finished game is known once its course is: what fell when, and the lead in gold.
          known: !!g.events && (g.status !== "finished" || !!g.lead),
          towers: g.objectives?.towers,
          dragons: g.objectives?.dragons,
          barons: g.objectives?.barons,
        })),
      });
    }
    return out;
  },
});

const numbers = v.array(v.number());
const event = v.object({
  at: v.number(),
  side: v.number(),
  kind: v.union(v.literal("goal"), v.literal("tower"), v.literal("dragon"), v.literal("baron")),
});

/**
 * Write the recordings of a match's games, by index, where a game has none yet. Written only if
 * something changed.
 */
export const recordings = internalMutation({
  args: {
    key: v.string(),
    games: v.array(v.object({ index: v.number(), vods: v.array(recording) })),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("matches")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .first();
    if (!row) return null;
    let changed = false;
    const games = row.doc.games.map((g, i) => {
      const read = args.games.find((x) => x.index === i);
      if (!read?.vods.length || g.vods?.length) return g;
      changed = true;
      return { ...g, vods: read.vods };
    });
    if (changed) await patchShown(ctx, "matches", row, { doc: { ...row.doc, games } });
    return null;
  },
});

/** Write what was read of one game into its match. What PandaScore says of the game is kept. */
export const apply = internalMutation({
  args: {
    key: v.string(),
    index: v.number(),
    startedAt: v.optional(v.string()),
    firstSide: v.number(),
    clock: v.number(),
    scores: numbers,
    objectives: v.object({ towers: numbers, dragons: numbers, barons: numbers, gold: numbers }),
    /** The whole list for a game read from its start; only the new ones for a game in progress. */
    events: v.array(event),
    append: v.boolean(),
    /** The lead in gold by the minute, for a game read from its start. */
    lead: v.optional(numbers),
    /** The ten players as the feed has them, by name, and the champions they took. */
    lines: game.fields.lines,
    draft: game.fields.draft,
  },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("matches")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .first();
    const game = row?.doc.games[args.index];
    if (!row || !game) return;
    const events: GameEvent[] = args.append
      ? [...(game.events ?? []), ...args.events]
      : args.events;
    // A game in progress gains the lead of the minute it is in; the minutes not looked at
    // take the lead before them.
    let lead = args.lead ?? game.lead;
    if (args.append) {
      const minute = Math.floor(args.clock / 60);
      const now = (args.objectives.gold[0] ?? 0) - (args.objectives.gold[1] ?? 0);
      lead = [...(game.lead ?? [])];
      while (lead.length < minute) lead.push(lead.at(-1) ?? 0);
      lead[minute] = now;
    }
    const games = row.doc.games.map((g, i) =>
      i === args.index
        ? {
            ...g,
            lead,
            // What the wiki has entered, with players identified and bans, is the fuller record.
            lines: g.lines?.some((l) => l.playerId) ? g.lines : (args.lines ?? g.lines),
            draft: g.draft?.bans.some((b) => b.length) ? g.draft : (args.draft ?? g.draft),
            startedAt: args.startedAt ?? g.startedAt,
            firstSide: args.firstSide,
            // A finished game keeps the length PandaScore gives it, which is the official one.
            clock: g.status === "finished" && g.clock ? g.clock : args.clock,
            scores: args.scores,
            objectives: args.objectives,
            events,
          }
        : g,
    );
    await patchShown(ctx, "matches", row, { doc: { ...row.doc, games } });
  },
});

export const enrich = internalAction({
  args: {
    /** Asked for by the live tick: follow the games under way, and leave the past alone. */
    live: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const k = key();
    // The live tick has seen to it that the store is on real data.
    if (!k || !(args.live || (await ctx.runQuery(internal.ingest.enabled, {})))) return;
    const now = Date.now();
    const wanted = await ctx.runQuery(internal.lolesports.targets, {
      now,
      live: args.live ?? false,
    });
    if (!wanted.length) return;

    // The schedule comes in pages around today; one page back covers the days being filled in.
    type Schedule = { data?: { schedule?: { events?: LolEvent[]; pages?: { older?: string } } } };
    const page = await api<Schedule>("getSchedule?hl=en-US", k);
    const events = [...(page?.data?.schedule?.events ?? [])];
    const older = page?.data?.schedule?.pages?.older;
    if (older) {
      const before = await api<Schedule>(`getSchedule?hl=en-US&pageToken=${older}`, k);
      events.push(...(before?.data?.schedule?.events ?? []));
    }

    let whole = 0;
    for (const match of wanted) {
      const found = findEvent(events, match.sides, match.scheduledAt);
      if (!found?.match) continue;
      const details = (
        await api<{ data?: { event?: LolDetails } }>(
          `getEventDetails?hl=en-US&id=${found.match.id}`,
          k,
        )
      )?.data?.event;
      if (!details) continue;

      if (match.wantsVods) {
        const games = match.games.flatMap((_, index) => {
          const vods = recordingsOf(details, index + 1);
          return vods.length ? [{ index, vods }] : [];
        });
        if (games.length)
          await ctx.runMutation(internal.lolesports.recordings, { key: match.key, games });
      }

      for (const [index, game] of match.games.entries()) {
        const theirs = details.match.games.find((g) => g.number === index + 1);
        const blue = blueSide(details, index + 1, match.sides);
        if (!theirs || blue === undefined) continue;

        if (game.status === "live" && game.known && game.startedAt) {
          // Already being followed: one look, and whatever fell since the last one.
          const seen = await look(theirs.id, mark(now - LAG));
          const latest = seen.frames.at(-1);
          if (!latest) continue;
          const state = stateOf(latest, Date.parse(game.startedAt), blue);
          const before = {
            ...state,
            clock: game.clock ?? state.clock,
            towers: game.towers ?? [0, 0],
            dragons: game.dragons ?? [0, 0],
            barons: game.barons ?? [0, 0],
          };
          await ctx.runMutation(internal.lolesports.apply, {
            key: match.key,
            index,
            firstSide: blue,
            clock: state.clock,
            scores: state.kills,
            objectives: {
              towers: state.towers,
              dragons: state.dragons,
              barons: state.barons,
              gold: state.gold,
            },
            events: between(before, state),
            append: true,
            ...playersOf(latest, seen.meta, blue),
          });
          continue;
        }

        const wantsWhole =
          (game.status === "live" && !game.known) || (game.status === "finished" && !game.known);
        if (!wantsWhole || whole >= GAMES_PER_RUN) continue;
        // Not seen before: read it from its first moment, a look a minute.
        const opening = await look(theirs.id);
        const first = opening.frames;
        if (!first.length) continue;
        whole++;
        const start = Date.parse(first[0]!.rfc460Timestamp);
        const looks: LolFrame[] = [first[0]!];
        for (const time of lookTimes(start, Math.min(now - LAG, start + 90 * 60_000))) {
          const frame = (await frames(theirs.id, time)).at(-1);
          if (!frame) break;
          looks.push(frame);
          if (frame.gameState === "finished") break;
        }
        const read = readGame(looks, blue);
        if (!read?.objectives || !read.scores) continue;
        await ctx.runMutation(internal.lolesports.apply, {
          key: match.key,
          index,
          startedAt: read.startedAt,
          firstSide: blue,
          clock: read.clock ?? 0,
          scores: read.scores,
          objectives: read.objectives,
          events: read.events ?? [],
          append: false,
          lead: read.lead,
          ...playersOf(looks.at(-1)!, opening.meta, blue),
        });
      }
    }
    // More finished games may be waiting; carry on shortly, a few at a time.
    if (whole >= GAMES_PER_RUN)
      await ctx.scheduler.runAfter(20_000, internal.lolesports.enrich, { live: args.live });
  },
});
