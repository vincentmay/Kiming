import { isMinor } from "@bearing/domain";
import {
  API,
  type KnownMatch,
  type KnownTeam,
  type Picked,
  SETS_QUERY,
  type SggEvent,
  type SggSet,
  type SggTournament,
  TOURNAMENTS_QUERY,
  begun,
  dataOf,
  eventId,
  knownTeam,
  mapEvent,
  pairSets,
  pickEvents,
  readWatch,
  type Watch,
  sameEvent,
  scoresOf,
} from "@bearing/domain/startgg";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import {
  type ActionCtx,
  type MutationCtx,
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { fingerprint } from "./ingest";
import { recording } from "./validators";

/**
 * Rocket League from start.gg: the RLCS open qualifiers and the largest community events, read
 * through start.gg's GraphQL API (`packages/domain/src/sources/startgg.ts`).
 *
 * It runs only on real data, and only when the deployment has a token:
 *
 *     npx convex env set STARTGG_TOKEN <token>
 *
 * - Once a day `daily` lists the Rocket League tournaments of the days around now (two to four
 *   requests), picks the events worth following and reads each whole. An event Kiming already
 *   has from PandaScore keeps PandaScore's matches, and start.gg adds the goals of each game
 *   ("fill"); an event Kiming does not have is made from start.gg ("make"), its large brackets
 *   as tier C or D, which the screens that read the last weeks at once leave out.
 * - While an event made from start.gg is on, `ingest.tick` books `live`: every five minutes
 *   while one of its matches is under way or due, every fifteen otherwise, one request for
 *   the sets changed in the last minutes.
 * - When PandaScore sees a Rocket League match end (`rocket.ended`), `fill` reads the events it
 *   fills again, at most every four hours, for the goals of the games just played.
 *
 * What it spends of start.gg's allowance of eighty requests a minute: one request at a time,
 * 0.8 s apart, and at most `PER_RUN` in one run. Every piece it hands over is fingerprinted
 * (`digests`) and handed over only when it changed.
 */

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
/** Between two requests: start.gg allows about eighty a minute. */
const BREATH = 800;
/** Requests one run may spend. */
const PER_RUN = 150;
/** Pages of sets read for one event: thirty sets a page. */
const PAGES = 30;
/** Events read whole in one run. */
const EVENTS_PER_RUN = 10;
/** Who the goals are credited to on a match's page, and the start of every key of this job. */
const SOURCE = "start.gg";
const WATCH = "sgg-watch:";

function token(): string | undefined {
  return process.env.STARTGG_TOKEN || undefined;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** start.gg has said: not now. */
class Refused extends Error {}

/** What one run may ask of start.gg, a request at a time. */
class Budget {
  spent = 0;
  last = 0;
  constructor(readonly limit = PER_RUN) {}
}

/** A GraphQL answer's data; null where start.gg did not give it. */
async function ask<T>(
  key: string,
  budget: Budget,
  query: string,
  variables: Record<string, unknown>,
): Promise<T | null> {
  if (budget.spent >= budget.limit) throw new Refused("This run's share of start.gg is spent.");
  const wait = budget.last + BREATH - Date.now();
  if (wait > 0) await pause(wait);
  budget.spent++;
  const response = await fetch(API, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  }).catch(() => null);
  budget.last = Date.now();
  if (response?.status === 429) throw new Refused("start.gg asked Kiming to wait (429).");
  if (!response?.ok) return null;
  return dataOf<T>(await response.json().catch(() => null));
}

/** Every event followed, by its watch. */
export const watches = internalQuery({
  args: {},
  returns: v.array(v.string()),
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", WATCH).lt("key", `${WATCH}￿`))
      .take(200);
    return rows.map((r) => r.hash);
  },
});

const knownMatch = v.object({
  key: v.string(),
  tournamentId: v.string(),
  scheduledAt: v.string(),
  sides: v.array(v.object({ name: v.string(), short: v.string() })),
  games: v.array(
    v.object({
      status: v.string(),
      winner: v.optional(v.number()),
      scores: v.optional(v.array(v.number())),
    }),
  ),
});

/**
 * Kiming's Rocket League events of some days, or the events named, with their matches of those
 * days and the names of the teams in them: what start.gg's sets are matched against. Only the
 * Rocket League events are read, by their own index, and their matches by key.
 */
export const known = internalQuery({
  args: { from: v.string(), to: v.string(), keys: v.optional(v.array(v.string())) },
  returns: v.object({
    events: v.array(
      v.object({ key: v.string(), name: v.string(), start: v.string(), end: v.string() }),
    ),
    matches: v.array(knownMatch),
    teams: v.array(v.object({ id: v.string(), name: v.string(), short: v.string() })),
  }),
  handler: async (ctx, { from, to, keys }) => {
    const rows = keys
      ? (
          await Promise.all(
            keys.slice(0, 10).map((key) =>
              ctx.db
                .query("tournaments")
                .withIndex("by_key", (q) => q.eq("key", key))
                .first(),
            ),
          )
        ).flatMap((row) => (row ? [row] : []))
      : (
          await ctx.db
            .query("tournaments")
            .withIndex("by_doc_discipline_and_end", (q) =>
              q.eq("doc.discipline", "rocket-league").gte("end", from),
            )
            .take(80)
        ).filter((row) => row.doc.start <= to);
    const teams = new Map<string, KnownTeam>();
    const team = async (id: string | null) => {
      if (!id) return undefined;
      const had = teams.get(id);
      if (had) return had;
      const row = await ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", id))
        .first();
      if (row?.doc.kind !== "team") return undefined;
      const found = { id, name: row.doc.name, short: row.doc.short };
      teams.set(id, found);
      return found;
    };
    const lo = Date.parse(`${from}T00:00:00Z`) - DAY;
    const hi = Date.parse(`${to}T00:00:00Z`) + 2 * DAY;
    const matches: KnownMatch[] = [];
    let read = 0;
    for (const event of rows) {
      // Events made from start.gg are start.gg's own: nothing in them is matched again.
      if (event.key.startsWith("sgg-")) continue;
      for (const id of event.doc.stages.flatMap((s) => s.rounds.flatMap((r) => r.matchIds))) {
        if (read++ >= 2500) break;
        const row = await ctx.db
          .query("matches")
          .withIndex("by_key", (q) => q.eq("key", id))
          .first();
        if (!row || row.at < lo || row.at > hi || row.doc.sides.length !== 2) continue;
        const sides = [];
        for (const side of row.doc.sides) {
          const found = await team(side.competitorId);
          if (found) sides.push({ name: found.name, short: found.short });
        }
        if (sides.length !== 2) continue;
        matches.push({
          key: row.key,
          tournamentId: row.doc.tournamentId,
          scheduledAt: row.doc.scheduledAt,
          sides,
          games: row.doc.games.map((g) => ({
            status: g.status,
            winner: typeof g.winner === "number" ? g.winner : undefined,
            scores: g.scores,
          })),
        });
      }
    }
    if (!keys)
      for (const event of rows)
        for (const id of event.doc.participantIds.slice(0, 300)) {
          if (teams.size >= 1500) break;
          await team(id);
        }
    return {
      events: rows.map((row) => ({
        key: row.key,
        name: row.doc.name,
        start: row.doc.start,
        end: row.doc.end,
      })),
      matches,
      teams: [...teams.values()],
    };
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
 * The goals of games of matches Kiming already has. A game keeps the goals it has; a game the
 * store has finished with another winner is left alone. A match is rewritten only if it
 * changed, and then credits start.gg. Returns how many matches were rewritten.
 */
export const scores = internalMutation({
  args: {
    fills: v.array(
      v.object({
        key: v.string(),
        games: v.array(
          v.object({ index: v.number(), winner: v.number(), scores: v.array(v.number()) }),
        ),
        vod: v.optional(recording),
      }),
    ),
    digest: v.object({ key: v.string(), hash: v.string() }),
  },
  returns: v.number(),
  handler: async (ctx, { fills, digest }) => {
    let written = 0;
    for (const fill of fills) {
      const row = await ctx.db
        .query("matches")
        .withIndex("by_key", (q) => q.eq("key", fill.key))
        .first();
      if (!row) continue;
      let shown = false;
      const games = row.doc.games.map((game, i) => {
        // The set's recording begins with its first game, once that game has been played.
        if (i === 0 && fill.vod && !game.vods?.length && game.status === "finished") {
          shown = true;
          game = { ...game, vods: [fill.vod] };
        }
        const read = fill.games.find((g) => g.index === i);
        if (!read || game.status !== "finished" || game.winner !== read.winner) return game;
        if (game.scores) {
          if (JSON.stringify(game.scores) === JSON.stringify(read.scores)) shown = true;
          return game;
        }
        shown = true;
        return { ...game, scores: read.scores };
      });
      const also =
        shown && !row.doc.also?.includes(SOURCE) ? [...(row.doc.also ?? []), SOURCE] : row.doc.also;
      const doc = { ...row.doc, games, also };
      if (JSON.stringify(doc) === JSON.stringify(row.doc)) continue;
      await ctx.db.patch("matches", row._id, { doc });
      written++;
    }
    await upsert(ctx, digest.key, digest.hash);
    return written;
  },
});

/** A watch, written only if it changed. */
export const watch = internalMutation({
  args: { id: v.number(), hash: v.string() },
  returns: v.null(),
  handler: async (ctx, { id, hash }) => {
    await upsert(ctx, `${WATCH}${id}`, hash);
    return null;
  },
});

/**
 * An event once made from start.gg that PandaScore now has too: start.gg's copy steps aside,
 * a few hundred matches at a time. Returns how many rows went; none once it is all gone.
 */
export const retire = internalMutation({
  args: { key: v.string() },
  returns: v.number(),
  handler: async (ctx, { key }) => {
    const row = await ctx.db
      .query("tournaments")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first();
    if (!row) return 0;
    let gone = 0;
    for (const id of row.doc.stages.flatMap((s) => s.rounds.flatMap((r) => r.matchIds))) {
      if (gone >= 300) return gone;
      const doc = await ctx.db
        .query("matches")
        .withIndex("by_key", (q) => q.eq("key", id))
        .first();
      if (!doc) continue;
      await ctx.db.delete("matches", doc._id);
      gone++;
    }
    const pieces = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", `${key}:`).lt("key", `${key}:￿`))
      .take(300);
    for (const piece of pieces) await ctx.db.delete("digests", piece._id);
    await ctx.db.delete("tournaments", row._id);
    return gone + pieces.length + 1;
  },
});

/** Drop `undefined` fields, which the database has no word for. */
function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Every page of an event's sets, or of those changed since a moment. Null where start.gg failed. */
async function readSets(
  key: string,
  budget: Budget,
  id: number,
  since?: number,
): Promise<{ event: SggEvent; sets: SggSet[] } | null> {
  const sets: SggSet[] = [];
  let event: SggEvent | undefined;
  // Sets still waiting for their teams are wanted too: they are the rest of the bracket.
  const filters = since ? { hideEmpty: false, updatedAfter: since } : { hideEmpty: false };
  for (let page = 1; page <= PAGES; page++) {
    const data = await ask<{ event: SggEvent | null }>(key, budget, SETS_QUERY, {
      id,
      page,
      filters,
    });
    if (!data?.event) return null;
    event = data.event;
    sets.push(...(data.event.sets?.nodes ?? []));
    if (page >= (data.event.sets?.pageInfo?.totalPages ?? 1)) break;
  }
  return event ? { event, sets } : null;
}

/** Hand an event made from start.gg to the store, each piece only if it changed. */
async function make(ctx: ActionCtx, mapped: NonNullable<ReturnType<typeof mapEvent>>) {
  const scope = mapped.tournament.id;
  const minor = isMinor(mapped.tournament.tier);
  const known: Record<string, string> = await ctx.runQuery(internal.ingest.digests, { scope });
  const pieces = <T>(kind: string, all: T[], size: number) =>
    Array.from({ length: Math.ceil(all.length / size) }, (_, i) => {
      const piece = all.slice(i * size, (i + 1) * size);
      return { piece, digest: { key: `${scope}:${kind}:${i}`, hash: fingerprint(piece) } };
    }).filter(({ digest }) => known[digest.key] !== digest.hash);
  let written = 0;
  for (const { piece, digest } of pieces("competitors", mapped.competitors, 60)) {
    await ctx.runMutation(internal.ingest.put, { competitors: piece, digest });
    written++;
  }
  for (const { piece, digest } of pieces("matches", mapped.matches, 30)) {
    await ctx.runMutation(internal.ingest.put, { matches: piece, minor, digest });
    written++;
  }
  // The event itself: its checking time alone is no reason to write (`ingest.put`).
  const { provenance: _, ...rest } = mapped.tournament;
  const digest = { key: `${scope}:event`, hash: fingerprint(rest) };
  if (known[digest.key] !== digest.hash) {
    await ctx.runMutation(internal.ingest.put, { tournament: mapped.tournament, digest });
    written++;
  }
  return written;
}

/** Days as the store writes them. */
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * One event read whole and handed over: its goals into Kiming's own matches where Kiming has
 * the event, the event itself where it does not. Returns the event's watch as it now stands,
 * or null where start.gg did not answer.
 */
async function follow(
  ctx: ActionCtx,
  key: string,
  budget: Budget,
  picked: Pick<Picked, "rlcs"> & { id: number },
  held: Record<string, string>,
  knownOf: (from: string, to: string, keys?: string[]) => Promise<Known>,
  before?: Watch,
): Promise<Watch | null> {
  const now = Date.now();
  const read = await readSets(key, budget, picked.id);
  if (!read) return null;
  const { event, sets } = read;
  const tournament = event.tournament as SggTournament | null | undefined;
  const startMs = (tournament?.startAt ?? event.startAt ?? now / 1000) * 1000;
  const endMs = Math.max((tournament?.endAt ?? 0) * 1000, startMs + DAY);
  const watch: Watch = {
    id: event.id,
    from: startMs - HOUR,
    until: endMs + 6 * HOUR,
    mode: "wait",
    rlcs: picked.rlcs,
  };
  if (!begun(event, now)) return watch;

  const span = { name: tournament?.name ?? event.name, start: dayOf(startMs), end: dayOf(endMs) };
  const known = await knownOf(dayOf(startMs - DAY), dayOf(endMs + DAY));
  const pairs = pairSets(sets, known.matches);
  const ours = known.events.filter((e) => !e.key.startsWith("sgg-"));
  const named = ours.filter((e) => sameEvent(span, e));
  const id = eventId(event.id);

  if (pairs.length || named.length) {
    // Kiming has this event: start.gg adds the goals of each game, and any copy of its own steps aside.
    const fills = pairs.flatMap(({ set, match, flip }) => scoresOf(set, match, flip) ?? []);
    const digest = { key: `sgg:${event.id}:fill`, hash: fingerprint(fills) };
    if (held[digest.key] !== digest.hash)
      await ctx.runMutation(internal.startgg.scores, { fills, digest });
    if (known.events.some((e) => e.key === id) || before?.mode === "make")
      while ((await ctx.runMutation(internal.startgg.retire, { key: id })) > 0);
    const keys = [
      ...new Set([...pairs.map((p) => p.match.tournamentId), ...named.map((e) => e.key)]),
    ];
    return { ...watch, mode: "fill", keys, done: event.state === "COMPLETED" };
  }

  const mapped = mapEvent(event, sets, picked, known.teams, now);
  if (!mapped) return watch;
  await make(ctx, plain(mapped));
  const links: Record<string, string> = {};
  for (const set of sets)
    for (const slot of set.slots ?? []) {
      const name = slot.entrant?.name;
      const team = name ? knownTeam(name, known.teams) : undefined;
      if (name && team) links[name] = team.id;
    }
  return { ...watch, mode: "make", links, done: event.state === "COMPLETED" };
}

interface Known {
  events: { key: string; name: string; start: string; end: string }[];
  matches: KnownMatch[];
  teams: KnownTeam[];
}

/** Kiming's events of some days, read at most once a run for the same days. */
function knownReader(ctx: ActionCtx) {
  const asked = new Map<string, Promise<Known>>();
  return (from: string, to: string, keys?: string[]) => {
    const name = `${from}|${to}|${keys?.join(",") ?? ""}`;
    let answer = asked.get(name);
    if (!answer) {
      answer = ctx.runQuery(internal.startgg.known, { from, to, keys });
      asked.set(name, answer);
    }
    return answer;
  };
}

async function noteWatch(ctx: ActionCtx, held: Record<string, string>, watch: Watch) {
  const hash = JSON.stringify(watch);
  if (held[`${WATCH}${watch.id}`] !== hash)
    await ctx.runMutation(internal.startgg.watch, { id: watch.id, hash });
}

/** Once a day: the events worth following, each read whole. */
export const daily = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const key = token();
    if (!key || !(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const now = Date.now();
    const budget = new Budget();
    const held: Record<string, string> = {
      ...(await ctx.runQuery(internal.ingest.digests, { scope: "sgg" })),
      ...(await ctx.runQuery(internal.ingest.digests, { scope: "sgg-watch" })),
    };
    try {
      // The tournaments of the last two days and the next, and the RLCS's of the same days.
      const listed: SggTournament[] = [];
      const window = {
        after: Math.floor((now - 2 * DAY) / 1000),
        before: Math.floor((now + DAY) / 1000),
      };
      for (const name of ["RLCS", null]) {
        for (let page = 1; page <= 3; page++) {
          const data = await ask<{
            tournaments: { pageInfo?: { totalPages?: number }; nodes?: SggTournament[] } | null;
          }>(key, budget, TOURNAMENTS_QUERY, { page, ...window, name });
          listed.push(...(data?.tournaments?.nodes ?? []));
          if (!data || page >= (data.tournaments?.pageInfo?.totalPages ?? 1)) break;
        }
      }
      const picked = pickEvents(listed);
      // Events followed before and not yet over are read too, whether listed again or not.
      const following = Object.entries(held)
        .filter(([k]) => k.startsWith(WATCH))
        .flatMap(([, hash]) => readWatch(hash) ?? [])
        .filter((w) => !w.done);
      const todo = new Map<number, { id: number; rlcs: boolean; before?: Watch }>();
      for (const w of following) todo.set(w.id, { id: w.id, rlcs: w.rlcs, before: w });
      for (const p of picked)
        if (!todo.has(p.event.id)) todo.set(p.event.id, { id: p.event.id, rlcs: p.rlcs });
      const knownOf = knownReader(ctx);
      for (const item of [...todo.values()].slice(0, EVENTS_PER_RUN)) {
        const watch = await follow(ctx, key, budget, item, held, knownOf, item.before);
        if (!watch) continue;
        // An event long over is followed no more.
        await noteWatch(ctx, held, { ...watch, done: watch.done || watch.until < now });
      }
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      console.log(`${error.message} The rest waits for the next run.`);
    }
    console.log(`start.gg: ${budget.spent} requests.`);
    return null;
  },
});

/**
 * Between the daily runs, while an event made from start.gg is on (`ingest.tick`): the sets
 * changed in the last minutes, written into the matches the store has. An event not yet begun
 * is read whole once it has, as the daily run would.
 */
export const live = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const key = token();
    if (!key || !(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const now = Date.now();
    const budget = new Budget(40);
    const held: Record<string, string> = {
      ...(await ctx.runQuery(internal.ingest.digests, { scope: "sgg" })),
      ...(await ctx.runQuery(internal.ingest.digests, { scope: "sgg-watch" })),
    };
    const on = Object.entries(held)
      .filter(([k]) => k.startsWith(WATCH))
      .flatMap(([, hash]) => readWatch(hash) ?? [])
      .filter((w) => !w.done && w.mode !== "fill" && w.from <= now && now <= w.until)
      .slice(0, 4);
    const knownOf = knownReader(ctx);
    try {
      for (const w of on) {
        if (w.mode === "wait") {
          const watch = await follow(ctx, key, budget, w, held, knownOf, w);
          if (watch) await noteWatch(ctx, held, watch);
          continue;
        }
        // What changed in the last twenty minutes: the looks overlap, so nothing falls between.
        const read = await readSets(key, budget, w.id, Math.floor((now - 20 * 60_000) / 1000));
        if (!read) continue;
        if (read.event.state === "COMPLETED") {
          const watch = await follow(ctx, key, budget, w, held, knownOf, w);
          if (watch) await noteWatch(ctx, held, { ...watch, done: true });
          continue;
        }
        if (!read.sets.length) continue;
        const links = Object.entries(w.links ?? {}).map(([name, id]) => ({ id, name, short: "" }));
        const mapped = mapEvent(read.event, read.sets, w, links, now);
        if (!mapped?.matches.length) continue;
        const teams = { key: `sgg:${w.id}:teams`, hash: fingerprint(mapped.competitors) };
        if (mapped.competitors.length && held[teams.key] !== teams.hash)
          await ctx.runMutation(internal.ingest.put, {
            competitors: plain(mapped.competitors),
            digest: teams,
          });
        await ctx.runMutation(internal.ingest.refreshMatches, { matches: plain(mapped.matches) });
      }
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      console.log(error.message);
    }
    return null;
  },
});

/**
 * After a Rocket League match of PandaScore's has ended (`rocket.ended`): the events whose games
 * start.gg fills in are read again for the goals of the games just played.
 */
export const fill = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const key = token();
    if (!key || !(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const now = Date.now();
    const budget = new Budget(80);
    const held: Record<string, string> = {
      ...(await ctx.runQuery(internal.ingest.digests, { scope: "sgg" })),
      ...(await ctx.runQuery(internal.ingest.digests, { scope: "sgg-watch" })),
    };
    const on = Object.entries(held)
      .filter(([k]) => k.startsWith(WATCH))
      .flatMap(([, hash]) => readWatch(hash) ?? [])
      .filter((w) => !w.done && w.mode === "fill" && w.from <= now && now <= w.until)
      .slice(0, 4);
    // Only the events already found are read, not every Rocket League event of the days.
    const knownOf = knownReader(ctx);
    try {
      for (const w of on) {
        const narrow = (from: string, to: string) => knownOf(from, to, w.keys);
        const watch = await follow(ctx, key, budget, w, held, narrow, w);
        if (watch) await noteWatch(ctx, held, watch);
      }
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      console.log(error.message);
    }
    return null;
  },
});

/** Where the job stands: every event followed, as `sgg-watch:` keeps it. Run by hand. */
export const state = internalQuery({
  args: {},
  returns: v.array(
    v.object({
      id: v.number(),
      mode: v.string(),
      from: v.string(),
      until: v.string(),
      done: v.boolean(),
      keys: v.array(v.string()),
    }),
  ),
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", WATCH).lt("key", `${WATCH}￿`))
      .take(200);
    return rows.flatMap((row) => {
      const w = readWatch(row.hash);
      return w
        ? [
            {
              id: w.id,
              mode: w.mode,
              from: new Date(w.from).toISOString(),
              until: new Date(w.until).toISOString(),
              done: !!w.done,
              keys: w.keys ?? [],
            },
          ]
        : [];
    });
  },
});
