import {
  CENTRAL,
  type Candidate,
  LOL_TITLE,
  type GridSeries,
  type GridSeriesPage,
  type GridSeriesState,
  NEAR,
  SERIES_QUERY,
  STATE,
  STATE_QUERY,
  TITLES_QUERY,
  VALORANT_STATE_QUERY,
  dataOf,
  lightOfficial,
  pickMatch,
  readState,
  seriesOf,
  seriesQuery,
  titleOf,
} from "@bearing/domain/grid";
import { championKeys } from "@bearing/domain/leaguepedia";
import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  type MutationCtx,
  type QueryCtx,
  internalAction,
  internalMutation,
  internalQuery,
  query,
} from "./_generated/server";
import { fingerprint, sameShape } from "./ingest";
import { game } from "./validators";
import { DAY, HOUR } from "@bearing/domain/days";

/**
 * Riot's official League of Legends esports data, served by GRID under its Open Access
 * programme: the official start time and result of each series, and once a series is over,
 * every game of it. What GRID is the record for, and what it is not, is written in
 * `packages/domain/src/sources/grid.ts`.
 *
 * It needs the key GRID gave the owner, set on the deployment:
 *
 *     npx convex env set GRID_API_KEY <key>
 *
 * Without it nothing here runs. The key stays on the backend; GRID's terms (3.3) forbid it in
 * anything a browser sees.
 *
 * Once an hour (`sync`):
 *
 * 1. GRID's series of League from twelve hours ago to three days ahead, and every sixth hour
 *    to two weeks ahead: a request per fifty series.
 * 2. A series that is the same as last time, by its fingerprint in `digests`, goes no further.
 *    A new or changed one is matched to the match the store has from PandaScore (`link`): the
 *    same two teams at about the same time. Nothing is made: a series with no match yet is
 *    tried again every six hours, or as soon as GRID changes it.
 * 3. Each series that is over, by the store or by the clock, is read once from Series State
 *    (`settle`) and never again.
 *
 * GRID's record goes into its own table (`official`), never into the matches, events or teams:
 * the snapshot of the world at Cloudflare's edge is rebuilt from those whenever one is written
 * (`edge.ts`), and GRID's terms keep its data out of anything served outside the app. So a run
 * of this job wakes no screen but the page of a match GRID has just said something new about.
 *
 * What it asks for, per day, with about thirty League series a day across the leagues GRID
 * covers (more on the busiest weekends):
 *
 *     Central Data   24 runs x 2-4 pages, plus 4 x 2-6 more for the two weeks: about 100
 *     Series State   one per finished series, and once more where GRID was not done: about 40
 *
 * Never more than one request per series in an hour, where GRID allows 120; and a breath
 * between requests, as Central Data allows 20 a minute.
 *
 * And of Convex, per day: 24 runs, each one query for the fingerprints, one for what is over,
 * the mutations for what changed (a handful) and one per finished series: about 150 calls.
 *
 * Valorant (added 2026-11-30, behind `GRID_VALORANT=on`): the same run does the same for
 * Valorant's series, matched to the Valorant matches PandaScore gave, and read with the
 * Valorant question (`VALORANT_STATE_QUERY`: each map's name and round score, the players'
 * lines with their agents). GRID's id of the title is found once by its name (`grid-title:` in
 * `digests`). About as many requests again as League's; Central Data stays under 20 a minute,
 * as the run is one request at a time, 3.5 s apart. **Not tried against GRID's real API**: the
 * key is only on the deployment. Before switching it on, run
 * `npx convex run grid:probe '{"title":"valorant"}' --prod` and check that the answer has maps,
 * scores and lines.
 */

/** The games GRID's Open Access gives Kiming: League always, Valorant once switched on. */
const TITLES: { game: "lol" | "valorant"; title?: string; name?: RegExp; on: () => boolean }[] = [
  { game: "lol", title: LOL_TITLE, on: () => true },
  { game: "valorant", name: /^valorant$/i, on: () => process.env.GRID_VALORANT === "on" },
];

/** Central Data allows twenty requests a minute: one every three seconds and a bit. */
const BREATH = 3_500;
/** A run reads at most this many pages of series. */
const MAX_PAGES = 12;
/** Series handed to one mutation. */
const CHUNK = 25;
/** A series not matched is tried again after this long, unless GRID changes it first. */
const RETRY = 6 * HOUR;
/** Finished series read in one run. */
const STATES_PER_RUN = 15;
/** A series GRID has not finished this long after its time is not asked about again. */
const GIVE_UP = 3 * DAY;

const AGENT = "Kiming (esports schedule viewer)";

function key(): string | undefined {
  return process.env.GRID_API_KEY || undefined;
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** GRID has refused: a wrong key, or too many requests. The run ends where it is. */
class Refused extends Error {}

/** One GraphQL question. Null where GRID did not answer it; `Refused` where it would not. */
async function ask<T>(
  url: string,
  text: string,
  variables: Record<string, unknown>,
  k: string,
): Promise<T | null> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": k, "User-Agent": AGENT },
    body: JSON.stringify({ query: text, variables }),
  }).catch(() => null);
  if (!response) return null;
  if (response.status === 401 || response.status === 403 || response.status === 429)
    throw new Refused(`GRID answered ${response.status}`);
  if (!response.ok) return null;
  const body: unknown = await response.json().catch(() => null);
  // A refusal comes back as 200 with errors that say why.
  const kinds = (
    (body as { errors?: { extensions?: { errorType?: string } }[] } | null)?.errors ?? []
  ).map((e) => e.extensions?.errorType);
  if (kinds.includes("UNAUTHENTICATED") || kinds.includes("PERMISSION_DENIED"))
    throw new Refused(`GRID refused: ${kinds.join(", ")}`);
  return dataOf<T>(body);
}

/** The store's matches of a game, with their teams, scheduled between two moments. */
async function candidates(
  ctx: QueryCtx,
  from: number,
  to: number,
  teams: Map<string, Doc<"competitors">["doc"] | null>,
  game: "lol" | "valorant" = "lol",
): Promise<(Candidate & { event: string })[]> {
  const out: (Candidate & { event: string })[] = [];
  for (const minor of [undefined, true] as const)
    for (const live of [false, true]) {
      const rows = await ctx.db
        .query("matches")
        .withIndex("by_minor_and_live_and_at", (q) =>
          q.eq("minor", minor).eq("live", live).gte("at", from).lte("at", to),
        )
        .take(300);
      for (const row of rows) {
        // League and Valorant matches come from PandaScore; chess and the sample are not looked at.
        if (!row.key.startsWith("ps-match-") || row.doc.sides.length !== 2) continue;
        const sides = [];
        for (const side of row.doc.sides) {
          const id = side.competitorId;
          if (!id) break;
          if (!teams.has(id)) {
            const found = await ctx.db
              .query("competitors")
              .withIndex("by_key", (q) => q.eq("key", id))
              .first();
            teams.set(id, found?.doc ?? null);
          }
          const team = teams.get(id);
          if (team?.kind !== "team" || team.discipline !== game) break;
          sides.push({ id, name: team.name, short: team.short });
        }
        if (sides.length === 2)
          out.push({ key: row.key, at: row.at, sides, event: row.doc.tournamentId });
      }
    }
  return out;
}

/** The fingerprints the store has of these series, by key. */
export const prints = internalQuery({
  args: { keys: v.array(v.string()) },
  returns: v.record(v.string(), v.string()),
  handler: async (ctx, { keys }) => {
    const out: Record<string, string> = {};
    for (const k of keys.slice(0, 1000)) {
      const row = await ctx.db
        .query("digests")
        .withIndex("by_key", (q) => q.eq("key", k))
        .first();
      if (row) out[k] = row.hash;
    }
    return out;
  },
});

const series = v.object({
  id: v.string(),
  tournament: v.object({ id: v.string(), name: v.string(), short: v.string() }),
  scheduledAt: v.string(),
  bestOf: v.number(),
  teams: v.array(
    v.object({
      id: v.string(),
      name: v.string(),
      short: v.string(),
      image: v.optional(v.string()),
    }),
  ),
  hash: v.string(),
});

/** One digest, kept: GRID's id of a title (`grid-title:` in `digests`). */
export const keep = internalMutation({
  args: { key: v.string(), hash: v.string() },
  returns: v.null(),
  handler: async (ctx, { key: k, hash }) => {
    await put(ctx, k, hash);
    return null;
  },
});

/** A digest, written only where it says something new. */
async function put(ctx: MutationCtx, k: string, hash: string) {
  const row = await ctx.db
    .query("digests")
    .withIndex("by_key", (q) => q.eq("key", k))
    .first();
  if (!row) await ctx.db.insert("digests", { key: k, hash });
  else if (row.hash !== hash) await ctx.db.patch("digests", row._id, { hash });
}

/**
 * New or changed series of GRID's, matched to the matches the store has. A series already
 * matched has its start time brought up to date; one not yet matched is looked for among the
 * League matches of the store scheduled around it, by its two teams. A GRID team once matched
 * is known by its id from then on (`grid-team:` in `digests`), and so is the event a GRID
 * tournament is part of (`grid-event:`).
 */
export const link = internalMutation({
  args: {
    series: v.array(series),
    now: v.number(),
    /** League where not said. */
    game: v.optional(v.literal("valorant")),
  },
  returns: v.object({ linked: v.number(), missed: v.number() }),
  handler: async (ctx, { series: list, now, game }) => {
    // A team of Valorant is linked apart from League's, in case GRID gives both one id.
    const teamKey = (id: string) => (game ? `grid-team:${game}:${id}` : `grid-team:${id}`);
    let linked = 0;
    let missed = 0;
    const waiting: Infer<typeof series>[] = [];
    for (const s of list) {
      const row = await ctx.db
        .query("official")
        .withIndex("by_series", (q) => q.eq("series", s.id))
        .first();
      if (!row) {
        waiting.push(s);
        continue;
      }
      const at = Date.parse(s.scheduledAt);
      if (row.scheduledAt !== s.scheduledAt)
        await ctx.db.patch("official", row._id, { at, scheduledAt: s.scheduledAt });
      await put(ctx, `grid:${s.id}`, s.hash);
      linked++;
    }
    if (!waiting.length) return { linked, missed };

    // The store's League matches around the waiting series, read once per stretch of time.
    const times = waiting.map((s) => Date.parse(s.scheduledAt)).sort((a, b) => a - b);
    const stretches: [number, number][] = [];
    for (const at of times) {
      const last = stretches.at(-1);
      if (last && at - NEAR <= last[1]) last[1] = at + NEAR;
      else stretches.push([at - NEAR, at + NEAR]);
    }
    const teams = new Map<string, Doc<"competitors">["doc"] | null>();
    const pool: (Candidate & { event: string })[] = [];
    for (const [from, to] of stretches)
      pool.push(...(await candidates(ctx, from, to, teams, game ?? "lol")));

    const links: Record<string, string> = {};
    for (const s of waiting)
      for (const t of s.teams) {
        if (t.id in links) continue;
        const row = await ctx.db
          .query("digests")
          .withIndex("by_key", (q) => q.eq("key", teamKey(t.id)))
          .first();
        if (row) links[t.id] = row.hash;
      }

    for (const s of waiting) {
      const found = pickMatch(s as GridSeries, pool, links);
      const taken =
        found &&
        (await ctx.db
          .query("official")
          .withIndex("by_key", (q) => q.eq("key", found.key))
          .first());
      if (!found || taken) {
        // Tried again in six hours, or as soon as GRID changes the series.
        await put(ctx, `grid:${s.id}`, `miss:${Math.floor(now / RETRY)}:${s.hash}`);
        missed++;
        continue;
      }
      const match = pool.find((c) => c.key === found.key)!;
      await ctx.db.insert("official", {
        key: found.key,
        series: s.id,
        tournament: s.tournament.id,
        teams: found.order.map((i) => s.teams[i]!.id),
        event: match.event,
        at: Date.parse(s.scheduledAt),
        scheduledAt: s.scheduledAt,
        status: "scheduled",
        ...(game && { game }),
        done: false,
        checkedAt: now,
      });
      for (const [side, i] of found.order.entries()) {
        const theirs = s.teams[i]!.id;
        links[theirs] = match.sides[side]!.id;
        await put(ctx, teamKey(theirs), match.sides[side]!.id);
      }
      await put(ctx, `grid-event:${s.tournament.id}`, match.event);
      await put(ctx, `grid:${s.id}`, s.hash);
      linked++;
    }
    return { linked, missed };
  },
});

/**
 * Matched series that are over and not yet read: over by the store (PandaScore has the match
 * finished), or by the clock (long enough after their time for every game to have been played).
 * `last` marks those GRID has had long enough: asked once more, then left.
 */
export const due = internalQuery({
  args: { now: v.number() },
  returns: v.array(
    v.object({
      key: v.string(),
      series: v.string(),
      teams: v.array(v.string()),
      scheduledAt: v.string(),
      last: v.boolean(),
      game: v.optional(v.literal("valorant")),
    }),
  ),
  handler: async (ctx, { now }) => {
    const rows = await ctx.db
      .query("official")
      .withIndex("by_done_and_at", (q) => q.eq("done", false).lt("at", now - 30 * 60_000))
      .take(60);
    const out = [];
    for (const row of rows) {
      const match = await ctx.db
        .query("matches")
        .withIndex("by_key", (q) => q.eq("key", row.key))
        .first();
      const last = !match || row.at < now - GIVE_UP;
      // An hour and a quarter a game, and an hour more for pauses.
      const played = row.at + (match?.doc.bestOf ?? 1) * 75 * 60_000 + HOUR < now;
      // Asked at most once an hour while it is not over.
      const asked = row.checkedAt > now - 55 * 60_000 && row.status !== "scheduled";
      if (asked && !last) continue;
      if (last || match?.doc.status === "finished" || played)
        out.push({
          key: row.key,
          series: row.series,
          teams: row.teams,
          scheduledAt: row.scheduledAt,
          last,
          ...(row.game && { game: row.game }),
        });
      if (out.length >= STATES_PER_RUN) break;
    }
    return out;
  },
});

/** A series as GRID has it now. Written only where it differs from what is kept. */
export const settle = internalMutation({
  args: {
    key: v.string(),
    status: v.union(v.literal("scheduled"), v.literal("live"), v.literal("finished")),
    score: v.optional(v.array(v.number())),
    games: v.optional(v.array(game)),
    done: v.boolean(),
    now: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, { key: k, status, score, games, done, now }) => {
    const row = await ctx.db
      .query("official")
      .withIndex("by_key", (q) => q.eq("key", k))
      .first();
    if (!row) return null;
    const fresh = { status, score, games: games ?? row.games, done };
    const before = { status: row.status, score: row.score, games: row.games, done: row.done };
    if (!sameShape(fresh, before))
      await ctx.db.patch("official", row._id, { ...fresh, checkedAt: now });
    // Unchanged and not yet over: when it was asked is kept, so it is not asked again this hour.
    else if (!done) await ctx.db.patch("official", row._id, { checkedAt: now });
    return null;
  },
});

/** Where the pictures of the champions are filed, by the game's current version. */
async function art(): Promise<{ patch: string; keys: Map<string, string> } | undefined> {
  const versions = (await fetch("https://ddragon.leagueoflegends.com/api/versions.json")
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)) as string[] | null;
  const patch = Array.isArray(versions) ? versions[0] : undefined;
  if (!patch) return undefined;
  const list: unknown = await fetch(
    `https://ddragon.leagueoflegends.com/cdn/${patch}/data/en_US/champion.json`,
  )
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  return list ? { patch, keys: championKeys(list) } : undefined;
}

/** Drop `undefined` fields, which the database has no word for. */
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

export const sync = internalAction({
  args: {},
  returns: v.object({ asked: v.number(), changed: v.number(), settled: v.number() }),
  handler: async (ctx) => {
    const none = { asked: 0, changed: 0, settled: 0 };
    const k = key();
    if (!k || !(await ctx.runQuery(internal.ingest.enabled, {}))) return none;
    const now = Date.now();
    let asked = 0;

    // 1. The series of the days around now; every sixth hour, two weeks ahead.
    const far = new Date(now).getUTCHours() % 6 === 0;
    const from = new Date(now - 12 * HOUR).toISOString();
    const to = new Date(now + (far ? 14 : 3) * DAY).toISOString();
    let changes = 0;
    for (const title of TITLES) {
      if (!title.on()) continue;
      const listed: GridSeries[] = [];
      let after: string | null = null;
      try {
        // Valorant's id among GRID's titles, found once by its name and kept.
        let id = title.title;
        if (!id) {
          const kept: Record<string, string> = await ctx.runQuery(internal.grid.prints, {
            keys: [`grid-title:${title.game}`],
          });
          id = kept[`grid-title:${title.game}`];
          if (!id) {
            await pause(BREATH);
            const titles = await ask<Parameters<typeof titleOf>[0]>(CENTRAL, TITLES_QUERY, {}, k);
            asked++;
            id = titleOf(titles, title.name!);
            if (!id) {
              console.warn(`grid: no title named ${title.name} among GRID's titles`);
              continue;
            }
            await ctx.runMutation(internal.grid.keep, {
              key: `grid-title:${title.game}`,
              hash: id,
            });
          }
        }
        const text = title.game === "lol" ? SERIES_QUERY : seriesQuery(id);
        for (let page = 0; page < MAX_PAGES; page++) {
          if (page || asked) await pause(BREATH);
          const data: GridSeriesPage | null = await ask<GridSeriesPage>(
            CENTRAL,
            text,
            { after, from, to },
            k,
          );
          asked++;
          if (!data) break;
          listed.push(...seriesOf(data));
          const info: { hasNextPage?: boolean; endCursor?: string | null } | undefined =
            data.allSeries?.pageInfo;
          if (!info?.hasNextPage || !info.endCursor) break;
          after = info.endCursor;
        }
      } catch (error) {
        console.warn(`grid: ${(error as Error).message}`);
        return { ...none, asked };
      }

      // 2. Only what changed since last time is handed over.
      const keys = listed.map((s) => `grid:${s.id}`);
      const known: Record<string, string> = await ctx.runQuery(internal.grid.prints, { keys });
      const turn = Math.floor(now / RETRY);
      const changed = listed
        .map((s) => ({ ...plain(s), hash: fingerprint(s) }))
        .filter((s) => {
          const was = known[`grid:${s.id}`];
          return was !== s.hash && was !== `miss:${turn}:${s.hash}`;
        });
      const game = title.game === "valorant" ? { game: title.game } : {};
      for (let i = 0; i < changed.length; i += CHUNK)
        await ctx.runMutation(internal.grid.link, {
          series: changed.slice(i, i + CHUNK),
          now,
          ...game,
        });
      changes += changed.length;
    }

    // 3. Each series that is over, read once.
    const over = await ctx.runQuery(internal.grid.due, { now });
    let settled = 0;
    let pictures: Awaited<ReturnType<typeof art>> | null = null;
    try {
      for (const row of over) {
        await pause(1_000);
        const data = await ask<{ seriesState?: GridSeriesState | null }>(
          STATE,
          row.game === "valorant" ? VALORANT_STATE_QUERY : STATE_QUERY,
          { id: row.series },
          k,
        );
        asked++;
        const state = data?.seriesState;
        if (!state) {
          // GRID has nothing for it: after long enough, it is not asked about again.
          if (row.last)
            await ctx.runMutation(internal.grid.settle, {
              key: row.key,
              status: "scheduled",
              done: true,
              now,
            });
          continue;
        }
        // Champions' pictures are League's alone.
        if (state.finished && pictures === null && !row.game) pictures = await art();
        const read = readState(
          state,
          row.teams,
          row.scheduledAt,
          row.game ? undefined : (pictures ?? undefined),
          row.game,
        );
        const done = read.status === "finished" || row.last;
        await ctx.runMutation(internal.grid.settle, {
          key: row.key,
          status: read.status,
          score: read.score,
          games: plain(read.games),
          done,
          now,
        });
        if (done) settled++;
      }
    } catch (error) {
      console.warn(`grid: ${(error as Error).message}`);
    }
    return { asked, changed: changes, settled };
  },
});

/**
 * A check by hand, once the key is set, that GRID answers the questions this file asks the way
 * its reference says: the titles, one page of League series, and one series as it stands (the
 * first of that page that has begun, or the one named). It writes nothing, and says what GRID
 * said where it refused a question, so a field that has a different name shows up at once:
 *
 *     npx convex run grid:probe --prod
 *     npx convex run grid:probe '{"series":"<id>"}' --prod
 *     npx convex run grid:probe '{"title":"valorant"}' --prod
 *
 * With "valorant", the same for Valorant: its id among the titles, a page of its series and one
 * series asked with the Valorant question. Three requests at most.
 */
export const probe = internalAction({
  args: { series: v.optional(v.string()), title: v.optional(v.literal("valorant")) },
  returns: v.any(),
  handler: async (_ctx, args) => {
    const k = key();
    if (!k) return { error: "GRID_API_KEY is not set on this deployment." };
    const raw = async (url: string, text: string, variables: Record<string, unknown> = {}) => {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-key": k, "User-Agent": AGENT },
        body: JSON.stringify({ query: text, variables }),
      });
      const body = (await response.json().catch(() => null)) as {
        data?: unknown;
        errors?: { message?: string }[];
      } | null;
      return { status: response.status, errors: body?.errors?.map((e) => e.message), body };
    };
    const now = Date.now();
    const titles = await raw(CENTRAL, TITLES_QUERY);
    const valorant = args.title
      ? titleOf(titles.body?.data as Parameters<typeof titleOf>[0], /^valorant$/i)
      : undefined;
    if (args.title && !valorant) return { titles: titles.body, error: "No title named Valorant." };
    await pause(BREATH);
    const page = await raw(CENTRAL, valorant ? seriesQuery(valorant) : SERIES_QUERY, {
      after: null,
      from: new Date(now - 3 * DAY).toISOString(),
      to: new Date(now + 3 * DAY).toISOString(),
    });
    const listed = seriesOf(dataOf<GridSeriesPage>(page.body));
    const id =
      args.series ?? listed.find((s) => Date.parse(s.scheduledAt) < now - 3 * HOUR)?.id ?? null;
    await pause(BREATH);
    const state = id
      ? await raw(STATE, valorant ? VALORANT_STATE_QUERY : STATE_QUERY, { id })
      : null;
    const read = state ? dataOf<{ seriesState?: GridSeriesState | null }>(state.body) : null;
    const series = read?.seriesState;
    return {
      titles: { status: titles.status, errors: titles.errors, data: titles.body?.data },
      series: {
        status: page.status,
        errors: page.errors,
        count: listed.length,
        first: listed.slice(0, 3),
      },
      state: state && {
        id,
        status: state.status,
        errors: state.errors,
        finished: series?.finished,
        // As it would be kept, by GRID's own order of the two teams.
        read: series
          ? readState(
              series,
              (series.teams ?? []).map((t) => t.id),
              "",
              undefined,
              args.title,
            )
          : undefined,
        // What GRID calls League's objectives, to check the names `readGridGame` looks for.
        objectives: [
          ...new Set(
            (series?.games ?? []).flatMap((g) =>
              (g.teams ?? []).flatMap((t) => (t.objectives ?? []).map((o) => o.type)),
            ),
          ),
        ],
      },
    };
  },
});

// ---- What the pages ask for ----

const record = v.object({
  key: v.string(),
  scheduledAt: v.string(),
  status: v.union(v.literal("scheduled"), v.literal("live"), v.literal("finished")),
  score: v.optional(v.array(v.number())),
  games: v.optional(v.array(game)),
});

async function usable(ctx: QueryCtx) {
  const source = await ctx.db.query("source").first();
  return source?.kind === "live" && !source.loading;
}

const shown = (row: Doc<"official">) => ({
  key: row.key,
  scheduledAt: row.scheduledAt,
  status: row.status,
  score: row.score,
  games: row.games,
});

/**
 * GRID's record of one match, for the page about it, which credits GRID. Null where GRID has
 * nothing to say of it.
 */
export const match = query({
  args: { id: v.string() },
  returns: v.union(record, v.null()),
  handler: async (ctx, { id }) => {
    if (!(await usable(ctx))) return null;
    const row = await ctx.db
      .query("official")
      .withIndex("by_key", (q) => q.eq("key", id))
      .first();
    return row ? shown(row) : null;
  },
});

/**
 * GRID's record of the matches of one event, for the page about it, which credits GRID: the
 * start times and who won each game, without the inside of the games.
 */
export const event = query({
  args: { id: v.string() },
  returns: v.array(record),
  handler: async (ctx, { id }) => {
    if (!(await usable(ctx))) return [];
    const rows = await ctx.db
      .query("official")
      .withIndex("by_event", (q) => q.eq("event", id))
      .take(600);
    return rows.map((row) => lightOfficial(shown(row)));
  },
});
