import { isMinor } from "@bearing/domain";
import {
  API,
  ENTRANTS_QUERY,
  type KnownMatch,
  type KnownTeam,
  type Picked,
  type RosterTeam,
  SETS_QUERY,
  type SggEntrant,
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
  phasesWithout,
  pickEvents,
  readWatch,
  resultsOf,
  type Watch,
  sameEvent,
  scoresOf,
  sideKeyOf,
  threeAside,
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
import { deleteShown, patchShown } from "./changes";
import { fingerprint, readDigests } from "./ingest";
import { followWatch } from "./looks";
import { dropResult, result, writeResult } from "./results";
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
 * - Once an event it follows is over, its sets go into `results` for the ratings (`rate`), with
 *   each entrant's players read once (`ENTRANTS_QUERY`): the sets of an event PandaScore lacks,
 *   and of an event PandaScore has, only the phases PandaScore has none of. The daily fit counts
 *   them only with `STARTGG_RATINGS=on` (docs/research/RATINGS.md §15). `history` does the same
 *   once for the RLCS events of a stretch of the past, run by hand.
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
/** The RLCS events `history` has looked at, one key each. */
const HISTORY = "sgg-history:";
/** Pages of entrants read for one event: fifty entrants a page. */
const ENTRANT_PAGES = 20;
/** Results written at once. */
const RESULTS_AT_ONCE = 200;
/** How far back a player's stretch in a team may have ended and still say who the team is. */
const ROSTER_REACH = 180 * DAY;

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
      await patchShown(ctx, "matches", row, { doc });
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
    await followWatch(ctx, hash);
    return null;
  },
});

/** A digest of `history`'s, written as it is given. */
export const mark = internalMutation({
  args: { key: v.string(), hash: v.string() },
  returns: v.null(),
  handler: async (ctx, { key, hash }) => {
    await upsert(ctx, key, hash);
    return null;
  },
});

const rosterTeam = v.object({
  id: v.string(),
  name: v.string(),
  short: v.string(),
  handles: v.array(v.string()),
});

/**
 * Kiming's Rocket League teams of some days with the handles of their players then: every
 * player's stretch in a team (`tenures`, from PandaScore's line-ups) that had begun by `to` and
 * had not ended before `from`. What an entrant is matched against (`teamOfEntrant`): a few
 * hundred stretches, their players and their teams.
 */
export const rosters = internalQuery({
  args: { from: v.string(), to: v.string() },
  returns: v.array(rosterTeam),
  handler: async (ctx, { from, to }) => {
    const stretches = [];
    for (const minor of [undefined, true]) {
      // Stretches still running have no end; the others ended on their last day played.
      stretches.push(
        ...(await ctx.db
          .query("tenures")
          .withIndex("by_game_and_minor_and_to", (q) =>
            q.eq("game", "rocket-league").eq("minor", minor).eq("to", undefined),
          )
          .take(800)),
        ...(await ctx.db
          .query("tenures")
          .withIndex("by_game_and_minor_and_to", (q) =>
            q.eq("game", "rocket-league").eq("minor", minor).gte("to", from),
          )
          .take(800)),
      );
    }
    const handles = new Map<string, string[]>();
    const doc = async (key: string) =>
      (
        await ctx.db
          .query("competitors")
          .withIndex("by_key", (q) => q.eq("key", key))
          .first()
      )?.doc;
    const players = new Map<string, string | undefined>();
    for (const s of stretches) {
      if ((s.first ?? s.from ?? "") > to) continue;
      // A stretch still running counts only if the player has played in it lately.
      if (!s.to && s.last && s.last < from) continue;
      if (!players.has(s.player)) {
        const found = await doc(s.player);
        players.set(s.player, found?.kind === "player" ? found.handle : undefined);
      }
      const handle = players.get(s.player);
      if (!handle) continue;
      handles.set(s.team, [...(handles.get(s.team) ?? []), handle]);
    }
    const out = [];
    for (const [id, list] of handles) {
      const team = await doc(id);
      if (team?.kind !== "team") continue;
      out.push({ id, name: team.name, short: team.short, handles: [...new Set(list)] });
    }
    return out;
  },
});

/**
 * start.gg's finished sets for the ratings, each written only where it is new or changed. A set
 * between two PandaScore teams that PandaScore already lists, within a day either way, is that
 * series and is not written a second time. Returns how many were written.
 */
export const putResults = internalMutation({
  args: {
    results: v.array(result),
    digest: v.optional(v.object({ key: v.string(), hash: v.string() })),
  },
  returns: v.number(),
  handler: async (ctx, { results, digest }) => {
    let written = 0;
    for (const fresh of results) {
      const [a, b] = fresh.teams;
      if (a?.startsWith("ps-") && b?.startsWith("ps-")) {
        let twin = false;
        for (const teams of [
          [a, b],
          [b, a],
        ]) {
          const rows = await ctx.db
            .query("results")
            .withIndex("by_teams_and_at", (q) =>
              q
                .eq("teams", teams)
                .gte("at", fresh.at - DAY)
                .lte("at", fresh.at + DAY),
            )
            .take(10);
          if (rows.some((row) => row.source !== SOURCE)) twin = true;
        }
        if (twin) continue;
      }
      if ((await writeResult(ctx, fresh, Date.now())) === "same") continue;
      written++;
    }
    if (digest) await upsert(ctx, digest.key, digest.hash);
    return written;
  },
});

/**
 * An event once made from start.gg that PandaScore now has too: start.gg's copy steps aside,
 * a few hundred matches at a time, with the results its sets gave the ratings. Returns how many
 * rows went; none once it is all gone.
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
      if (doc) {
        await deleteShown(ctx, "matches", doc);
        gone++;
      }
      // The ratings' copy of the set: PandaScore's own result of the series takes its place.
      const counted = await ctx.db
        .query("results")
        .withIndex("by_key", (q) => q.eq("key", id))
        .first();
      if (counted?.source === SOURCE) {
        await dropResult(ctx, counted);
        gone++;
      }
    }
    // The event's sets may still give the ratings the phases PandaScore has none of.
    const rated = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.eq("key", `sgg:${key.replace("sgg-event-", "")}:results`))
      .first();
    if (rated) await ctx.db.delete("digests", rated._id);
    const pieces = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", `${key}:`).lt("key", `${key}:￿`))
      .take(300);
    for (const piece of pieces) await ctx.db.delete("digests", piece._id);
    await deleteShown(ctx, "tournaments", row);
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
  const known: Record<string, string> = await readDigests(ctx, scope);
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
    const retired = known.events.some((e) => e.key === id) || before?.mode === "make";
    if (retired) while ((await ctx.runMutation(internal.startgg.retire, { key: id })) > 0);
    // Only where it is known which phases PandaScore has: those with a set found among its matches.
    if (event.state === "COMPLETED" && pairs.length)
      await rate(ctx, key, budget, event, sets, picked, retired ? {} : held, {
        phases: phasesWithout(
          event,
          pairs.map((p) => p.set),
        ),
      });
    const keys = [
      ...new Set([...pairs.map((p) => p.match.tournamentId), ...named.map((e) => e.key)]),
    ];
    return { ...watch, mode: "fill", keys, done: event.state === "COMPLETED" };
  }

  const mapped = mapEvent(event, sets, picked, known.teams, now);
  if (!mapped) return watch;
  await make(ctx, plain(mapped));
  if (event.state === "COMPLETED") await rate(ctx, key, budget, event, sets, picked, held);
  const links: Record<string, string> = {};
  for (const set of sets)
    for (const slot of set.slots ?? []) {
      const name = slot.entrant?.name;
      const team = name ? knownTeam(name, known.teams) : undefined;
      if (name && team) links[name] = team.id;
    }
  return { ...watch, mode: "make", links, done: event.state === "COMPLETED" };
}

/** Every page of an event's entrants with their players. Null where start.gg failed. */
async function readEntrants(key: string, budget: Budget, id: number): Promise<SggEntrant[] | null> {
  const out: SggEntrant[] = [];
  for (let page = 1; page <= ENTRANT_PAGES; page++) {
    const data = await ask<{
      event: {
        entrants?: { pageInfo?: { totalPages?: number }; nodes?: SggEntrant[] } | null;
      } | null;
    }>(key, budget, ENTRANTS_QUERY, { id, page });
    if (!data?.event?.entrants) return null;
    out.push(...(data.event.entrants.nodes ?? []));
    if (page >= (data.event.entrants.pageInfo?.totalPages ?? 1)) break;
  }
  return out;
}

/**
 * An event that is over, into `results` for the ratings, once (`sgg:<id>:results`): its entrants'
 * players are read, each entrant is matched to Kiming's teams of those days or keyed by its
 * players, and its finished sets written (`resultsOf`), only those of `phases` where given. An
 * event not played three against three gives nothing and costs no request.
 */
async function rate(
  ctx: ActionCtx,
  key: string,
  budget: Budget,
  event: SggEvent,
  sets: SggSet[],
  picked: Pick<Picked, "rlcs">,
  held: Record<string, string>,
  { phases }: { phases?: Set<number> } = {},
) {
  const done = `sgg:${event.id}:results`;
  if (held[done] !== undefined) return;
  const tournament = event.tournament;
  let results: ReturnType<typeof resultsOf> = [];
  if (tournament && threeAside(tournament, event) && (!phases || phases.size)) {
    const entrants = await readEntrants(key, budget, event.id);
    // No answer: tried again the next time the event is read.
    if (!entrants) return;
    const startMs = (tournament.startAt ?? event.startAt ?? 0) * 1000;
    const endMs = Math.max((tournament.endAt ?? 0) * 1000, startMs);
    const teams: RosterTeam[] = await ctx.runQuery(internal.startgg.rosters, {
      from: dayOf(startMs - ROSTER_REACH),
      to: dayOf(endMs),
    });
    const sides = new Map<number, string>();
    for (const entrant of entrants) {
      const side = sideKeyOf(entrant, teams);
      if (side) sides.set(entrant.id, side);
    }
    results = resultsOf(event, sets, picked, sides, phases);
  }
  const digest = { key: done, hash: fingerprint(results) };
  for (let i = 0; i < results.length; i += RESULTS_AT_ONCE)
    await ctx.runMutation(internal.startgg.putResults, {
      results: results.slice(i, i + RESULTS_AT_ONCE),
    });
  await ctx.runMutation(internal.startgg.putResults, { results: [], digest });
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
      ...(await readDigests(ctx, "sgg")),
      ...(await readDigests(ctx, "sgg-watch")),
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
 * One event read whole again, over or not: after a change to how events are read, for those
 * the daily run follows no more (`npx convex run startgg:reread '{"id": 1749372}'`). False
 * where start.gg did not answer.
 */
export const reread = internalAction({
  args: { id: v.number() },
  returns: v.boolean(),
  handler: async (ctx, { id }) => {
    const key = token();
    if (!key || !(await ctx.runQuery(internal.ingest.enabled, {}))) return false;
    const held: Record<string, string> = {
      ...(await readDigests(ctx, "sgg")),
      ...(await readDigests(ctx, "sgg-watch")),
    };
    const before = readWatch(held[`${WATCH}${id}`]);
    const picked = { id, rlcs: before?.rlcs ?? false };
    const watch = await follow(ctx, key, new Budget(), picked, held, knownReader(ctx), before);
    if (!watch) return false;
    await noteWatch(ctx, held, { ...watch, done: watch.done || watch.until < Date.now() });
    return true;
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
      ...(await readDigests(ctx, "sgg")),
      ...(await readDigests(ctx, "sgg-watch")),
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
      ...(await readDigests(ctx, "sgg")),
      ...(await readDigests(ctx, "sgg-watch")),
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

/**
 * Once, by hand: the RLCS events of a stretch of the past into `results`, as `rate` does for an
 * event the daily run follows, so that the backtest of RATINGS.md §15 has more than the weeks
 * since start.gg was first read. Nothing is shown from it: no event, match or team is made.
 *
 *     npx convex run startgg:history '{"from":"2025-11-01","to":"2026-09-30"}' --prod
 *
 * Each run reads at most `EVENTS_PER_RUN` events within its share of requests and goes on in
 * another two minutes later, until every RLCS event of the stretch has been looked at once
 * (`sgg-history:<id>`). An event PandaScore has gives only the phases PandaScore has none of.
 */
export const history = internalAction({
  args: { from: v.string(), to: v.string() },
  returns: v.number(),
  handler: async (ctx, { from, to }) => {
    const key = token();
    if (!key || !(await ctx.runQuery(internal.ingest.enabled, {}))) return 0;
    const budget = new Budget();
    const held: Record<string, string> = {
      ...(await readDigests(ctx, "sgg")),
      ...(await readDigests(ctx, "sgg-history")),
    };
    const knownOf = knownReader(ctx);
    let looked = 0;
    let more = false;
    try {
      const listed: SggTournament[] = [];
      const window = {
        after: Math.floor(Date.parse(`${from}T00:00:00Z`) / 1000),
        before: Math.floor(Date.parse(`${to}T00:00:00Z`) / 1000),
      };
      for (let page = 1; page <= 10; page++) {
        const data = await ask<{
          tournaments: { pageInfo?: { totalPages?: number }; nodes?: SggTournament[] } | null;
        }>(key, budget, TOURNAMENTS_QUERY, { page, ...window, name: "RLCS" });
        listed.push(...(data?.tournaments?.nodes ?? []));
        if (!data || page >= (data.tournaments?.pageInfo?.totalPages ?? 1)) break;
      }
      const todo = pickEvents(listed).filter(
        (p) => p.rlcs && p.event.state === "COMPLETED" && !held[`${HISTORY}${p.event.id}`],
      );
      for (const p of todo.slice(0, EVENTS_PER_RUN)) {
        const read = await readSets(key, budget, p.event.id);
        if (read) {
          const { event, sets } = read;
          const startMs = (p.tournament.startAt ?? event.startAt ?? 0) * 1000;
          const endMs = Math.max((p.tournament.endAt ?? 0) * 1000, startMs + DAY);
          const known = await knownOf(dayOf(startMs - DAY), dayOf(endMs + DAY));
          const pairs = pairSets(sets, known.matches);
          const span = { name: p.tournament.name, start: dayOf(startMs), end: dayOf(endMs) };
          const named = known.events.some((e) => !e.key.startsWith("sgg-") && sameEvent(span, e));
          // As the daily run does: PandaScore's phases are its own; an event it has under the
          // same name but in which no set was found gives nothing, its coverage not being known.
          if (pairs.length)
            await rate(ctx, key, budget, event, sets, p, held, {
              phases: phasesWithout(
                event,
                pairs.map((x) => x.set),
              ),
            });
          else if (!named) await rate(ctx, key, budget, event, sets, p, held);
        }
        // Looked at once, answered or not, so that a run cannot ask for the same event for ever.
        await ctx.runMutation(internal.startgg.mark, {
          key: `${HISTORY}${p.event.id}`,
          hash: read ? "read" : "unanswered",
        });
        looked++;
      }
      more = todo.length > looked;
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      console.log(`${error.message} The rest waits for the next run.`);
      more = true;
    }
    console.log(`start.gg history: ${looked} events, ${budget.spent} requests.`);
    if (more) await ctx.scheduler.runAfter(2 * 60_000, internal.startgg.history, { from, to });
    return looked;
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
