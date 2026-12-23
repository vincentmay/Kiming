import { type DisciplineId, type Match, isMinor } from "@bearing/domain";
import {
  PANDA_GAMES,
  type PandaEdition,
  type PandaLeague,
  type PandaMatch,
  type PandaSerie,
  type PandaStage,
  mapLiveMatch,
  mapSerie,
  seriesToFollow,
} from "@bearing/domain/pandascore";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import {
  type ActionCtx,
  type MutationCtx,
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { fingerprint, readDigests } from "./ingest";
import { DAY, HOUR } from "@bearing/domain/days";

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

const BASE = "https://api.pandascore.co";
/** The tiers that are followed every hour: "s" is the top of the game, "d" the bottom. */
const TIERS = ["s", "a", "b"] as const;
/** Editions of those tiers followed at once, per game. */
const SERIES = 10;
/**
 * How much of a game the hourly sync follows, where it is not the first three games' ten
 * editions of tiers S to B and their tiers C and D in turn. Valorant, Dota 2 and Rainbow Six
 * Siege (2026-11-30) start smaller, to fit the hour's allowance: five editions of tiers S to B,
 * none below, at most `budget` requests, `pace` milliseconds apart, so that no game's run goes
 * past PandaScore's sixty a minute.
 */
export const FOLLOW: Record<
  string,
  { editions: number; low: boolean; budget?: number; pace?: number }
> = {
  valorant: { editions: 5, low: false, budget: 50, pace: 1_000 },
  dota2: { editions: 5, low: false, budget: 50, pace: 1_000 },
  r6siege: { editions: 5, low: false, budget: 50, pace: 1_000 },
};
const followOf = (slug: string) => FOLLOW[slug] ?? { editions: SERIES, low: true };
/** Between the hourly runs of two games, so that their requests are spread out. */
const GAME_GAP = 20_000;
/** A game whose run is paced takes about a minute: the next one waits that long. */
const PACED_GAP = 60_000;
/** The tiers below, followed in turn: each edition every `TURNS` hours. */
const LOW_TIERS = ["c", "d"] as const;
const TURNS = 6;
/** Editions of tiers C and D read in one hour, per game. */
const LOW_PER_RUN = 4;
/** Below this many requests left in the hour, as PandaScore counts them, tiers C and D wait. */
const LOW_RESERVE = 300;
const CHUNK = 60;

/** Drop `undefined` fields, which the database has no word for. */
function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function token(): string | undefined {
  return process.env.PANDASCORE_TOKEN || undefined;
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** PandaScore has said: not now. */
class Refused extends Error {
  constructor() {
    super("PandaScore's hourly allowance is used up (429).");
  }
}

/** The run has spent what it may. */
export class Spent extends Error {
  constructor() {
    super("This run's share of PandaScore's hourly allowance is spent.");
  }
}

/**
 * What one run may ask of PandaScore, counted request by request: at most `limit`, `pace`
 * milliseconds apart, and none once PandaScore says that `reserve` or fewer are left in the
 * hour for everything else.
 */
export class Allowance {
  spent = 0;
  /** What PandaScore said was left of the hour, on its last answer. */
  remaining: number | undefined;
  constructor(
    readonly limit = Number.POSITIVE_INFINITY,
    readonly pace = 0,
    readonly reserve = 0,
  ) {}
  get left(): number {
    return this.limit - this.spent;
  }
  async take(): Promise<void> {
    if (this.spent >= this.limit) throw new Spent();
    if (this.remaining !== undefined && this.remaining <= this.reserve) throw new Spent();
    if (this.pace && this.spent) await pause(this.pace);
    this.spent++;
  }
}

async function ask(path: string, key: string, allowance?: Allowance): Promise<Response> {
  await allowance?.take();
  const response = await fetch(`${BASE}${path}`, {
    headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
  });
  const left = response.headers.get("X-Rate-Limit-Remaining");
  if (allowance && left !== null && Number.isFinite(Number(left)))
    allowance.remaining = Number(left);
  if (response.status === 429) throw new Refused();
  return response;
}

async function get<T>(path: string, key: string, allowance?: Allowance): Promise<T | null> {
  const response = await ask(path, key, allowance);
  if (!response.ok) return null;
  return (await response.json()) as T;
}

type Listed = PandaMatch & {
  serie_id?: number;
  tournament?: { tier?: string | null };
  videogame?: { slug?: string };
};

/**
 * Hand an edition over to the store. Most of an event is the same from one hour to the next:
 * each piece is handed over only if it differs from the piece handed over last time, which is
 * told from its fingerprint alone. An edition long over (`past`) is handed over once, in larger
 * pieces and without fingerprints. Who played it for each team goes to `lineups`, which the
 * roster history is made from (`rosters.ts`); the stints, which every screen reads, are left to
 * the editions followed now.
 *
 * Returns roughly how much was handed over, in characters.
 */
async function store(
  ctx: ActionCtx,
  source: PandaSerie,
  discipline: DisciplineId,
  past = false,
): Promise<number> {
  const mapped = plain(mapSerie(source, discipline, Date.now()));
  const minor = isMinor(mapped.tournament.tier);
  const { start, end } = mapped.tournament;
  const scope = mapped.tournament.id;
  const lineups = mapped.lineups.map((l) => ({
    key: `e|${scope}|${l.team}`,
    team: l.team,
    game: discipline,
    src: "events" as const,
    played: [{ from: start, to: end, who: l.who, roles: l.roles }],
    ...(minor && { minor }),
  }));
  const known: Record<string, string> = past ? {} : await readDigests(ctx, scope);
  const pieces = <T>(
    kind: "competitors" | "stints" | "matches" | "lineups",
    all: T[],
    size: number,
  ) =>
    Array.from({ length: Math.ceil(all.length / size) }, (_, i) => {
      const piece = all.slice(i * size, (i + 1) * size);
      return { piece, digest: { key: `${scope}:${kind}:${i}`, hash: fingerprint(piece) } };
    }).filter(({ digest }) => past || known[digest.key] !== digest.hash);
  const size = past ? 3 * CHUNK : CHUNK;
  const note = (digest: { key: string; hash: string }) => (past ? {} : { digest });
  for (const { piece, digest } of pieces("competitors", mapped.competitors, size))
    await ctx.runMutation(internal.ingest.put, { competitors: piece, past, ...note(digest) });
  if (!past)
    for (const { piece, digest } of pieces("stints", mapped.stints, size))
      await ctx.runMutation(internal.ingest.put, { stints: piece, ...note(digest) });
  for (const { piece, digest } of pieces("lineups", lineups, size))
    await ctx.runMutation(internal.ingest.put, { lineups: piece, ...note(digest) });
  for (const { piece, digest } of pieces("matches", mapped.matches, size / 2))
    await ctx.runMutation(internal.ingest.put, { matches: piece, minor, ...note(digest) });
  // A League event of the top tiers that is followed now is named apart, with its last day: the
  // jobs that fill in what happened inside its games find it there without reading every event
  // (`lolesports.targets`, `leaguepedia.targets`).
  // So is a Counter-Strike event worth a Wikipedia article, of any year (`wikipedia.events`),
  // and a Dota 2 event of the top tiers followed now, for OpenDota (`opendota.targets`).
  const league = discipline === "lol" && !minor && !past;
  const dota = discipline === "dota2" && !minor && !past;
  const { name, tier } = mapped.tournament;
  const major = discipline === "cs2" && (tier === "S" || /\bmajor\b/i.test(name));
  await ctx.runMutation(internal.ingest.put, {
    tournament: mapped.tournament,
    ...(league && { digest: { key: `league:${scope}`, hash: end } }),
    ...(dota && { digest: { key: `dota:${scope}`, hash: end } }),
    ...(major && { digest: { key: `major:${scope}`, hash: JSON.stringify({ name, start, end }) } }),
  });
  return JSON.stringify(mapped).length;
}

/**
 * One edition read whole: its stages, every match, the brackets and the rosters. Null when
 * PandaScore has no stages for it. Every job that reads an edition reads it here.
 */
async function readSerie(
  ctx: ActionCtx,
  key: string,
  id: number,
  discipline: DisciplineId,
  how: { allowance?: Allowance; past?: boolean } = {},
): Promise<number | null> {
  const { allowance, past } = how;
  const stages = await get<(PandaStage & { league?: PandaLeague; serie?: PandaEdition })[]>(
    `/series/${id}/tournaments?per_page=50`,
    key,
    allowance,
  );
  const first = stages?.[0];
  if (!stages || !first?.league || !first.serie) return null;
  const matches: PandaMatch[] = [];
  for (let page = 1; page <= 5; page++) {
    const batch = await get<PandaMatch[]>(
      `/series/${id}/matches?per_page=100&page=${page}&sort=begin_at`,
      key,
      allowance,
    );
    matches.push(...(batch ?? []));
    if (!batch || batch.length < 100) break;
  }
  const brackets: PandaSerie["brackets"] = {};
  const rosters: PandaSerie["rosters"] = {};
  for (const stage of stages) {
    if (stage.has_bracket) {
      const bracket = await get<PandaMatch[]>(
        `/tournaments/${stage.id}/brackets?per_page=100`,
        key,
        allowance,
      );
      if (bracket) brackets[stage.id] = bracket;
    }
    const roster = await get<PandaSerie["rosters"][string]>(
      `/tournaments/${stage.id}/rosters`,
      key,
      allowance,
    );
    if (roster) rosters[stage.id] = roster;
  }
  return store(
    ctx,
    { league: first.league, serie: first.serie, tournaments: stages, matches, brackets, rosters },
    discipline,
    past,
  );
}

/**
 * The editions of tiers C and D to read this hour: those whose turn it is, of all that have a
 * match around now, the busiest first.
 */
export function lowTurn(candidates: number[], hour: number): number[] {
  return candidates.filter((id) => id % TURNS === hour % TURNS).slice(0, LOW_PER_RUN);
}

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

/** One game's hour: its lists, then each edition worth following, read whole. */
async function followGame(
  ctx: ActionCtx,
  key: string,
  game: string,
  discipline: DisciplineId,
  follow: ReturnType<typeof followOf>,
  allowance: Allowance,
): Promise<void> {
  // The lists one after another where the game is paced; together where it is not.
  const lists = follow.pace
    ? [
        await get<Listed[]>(`/${game}/matches/running?per_page=100`, key, allowance),
        await get<Listed[]>(`/${game}/matches/upcoming?per_page=100`, key, allowance),
        await get<Listed[]>(`/${game}/matches/past?per_page=100`, key, allowance),
      ]
    : await Promise.all(
        ["running", "upcoming", "past"].map((kind) =>
          get<Listed[]>(`/${game}/matches/${kind}?per_page=100`, key, allowance),
        ),
      );
  const listed = lists.flatMap((l) => l ?? []);
  const top = seriesToFollow(listed, TIERS, follow.editions);
  const low = follow.low
    ? seriesToFollow(listed, LOW_TIERS, 200).filter((id) => !top.includes(id))
    : [];
  // What is followed here is not read again by the history.
  const followed = [...top, ...low].sort((a, b) => a - b).join(",");
  const held: Record<string, string> = await readDigests(ctx, "followed");
  if (held[`followed:${game}`] !== followed)
    await ctx.runMutation(internal.ingest.put, {
      digest: { key: `followed:${game}`, hash: followed },
    });
  for (const id of top) await readSerie(ctx, key, id, discipline, { allowance });
  if (allowance.remaining !== undefined && allowance.remaining < LOW_RESERVE) return;
  for (const id of lowTurn(low, Math.floor(Date.now() / HOUR)))
    await readSerie(ctx, key, id, discipline, { allowance });
}

/**
 * When each game's hourly run begins, in milliseconds after the first: twenty seconds apart,
 * and a minute after a paced game, which takes about that long. The first three games keep the
 * moments they always had.
 */
export function startsOf(slugs: readonly string[]): number[] {
  let at = 0;
  return slugs.map((slug, i) => {
    if (i > 0) at += FOLLOW[slugs[i - 1]!]?.pace ? PACED_GAP : GAME_GAP;
    // The first paced game waits for the unpaced ones before it to be well on their way.
    if (i > 0 && FOLLOW[slug]?.pace && !FOLLOW[slugs[i - 1]!]?.pace) at += PACED_GAP;
    return at;
  });
}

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
/** The first year asked for; PandaScore's records begin some years later. */
const FLOOR = 2012;
/**
 * How much the history may write into the store, in characters of what it hands over, before
 * it stops: the free plan holds half a gigabyte, and live data must always have room. Raised
 * with `KIMING_HISTORY_MB` on a plan that holds more.
 */
const HISTORY_MB = 200;
const RANK = ["s", "a", "b", "c", "d"];

/** An edition as `/{game}/series/past` lists it: only what the history needs. */
interface PastSerie {
  id: number;
  tournaments?: { tier?: string | null; has_bracket?: boolean | null }[];
}

/** An edition waiting to be read: its id, its tier (0 is S) and what reading it costs. */
type Waiting = [id: number, rank: number, cost: number];

/** One game's year: the editions still to be read, in order, and when the list was made. */
interface Year {
  at: number;
  items: Waiting[];
  /** Nothing listed for this year: PandaScore reaches no further back for this game. */
  end?: boolean;
}

/**
 * A year's editions in the order they are read: the top tier first; within a tier, as listed
 * (the latest first). What reading one costs is known from the listing: its stages, one request
 * for each roster and each bracket, one for its matches.
 */
export function yearOf(series: PastSerie[], at: number): Year {
  const items = series.map((s): Waiting => {
    const stages = s.tournaments ?? [];
    const ranks = stages.map((t) => RANK.indexOf(t.tier ?? "")).filter((r) => r >= 0);
    const rank = ranks.length ? Math.min(...ranks) : RANK.length - 1;
    const brackets = stages.filter((t) => t.has_bracket !== false).length;
    return [s.id, rank, 2 + stages.length + brackets];
  });
  return { at, items: items.sort((a, b) => a[1] - b[1]) };
}

function parseYear(hash: string | undefined): Year | undefined {
  try {
    const year = JSON.parse(hash ?? "") as Year;
    return Array.isArray(year.items) ? year : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The next editions to read, across every game: the newest year that has any left, and in it
 * the top tier first. Editions the hourly sync follows are left until it no longer does.
 */
export function nextUp(
  years: Map<string, Year>,
  followed: Set<number>,
  year: number,
): { game: string; id: number; cost: number }[] {
  const out: { game: string; id: number; cost: number; rank: number }[] = [];
  for (const game of PANDA_GAMES) {
    const list = years.get(`${game.slug}:${year}`);
    for (const [id, rank, cost] of list?.items ?? [])
      if (!followed.has(id)) out.push({ game: game.slug, id, cost, rank });
  }
  return out.sort((a, b) => a.rank - b.rank).map(({ game, id, cost }) => ({ game, id, cost }));
}

/** Where the history stands: each game's years, what the sync follows, what was written. */
export const historyState = internalQuery({
  args: {},
  returns: v.object({
    years: v.record(v.string(), v.string()),
    followed: v.array(v.number()),
    written: v.number(),
  }),
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", "historyq:").lt("key", "historyq:￿"))
      .take(200);
    const followed = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", "followed:").lt("key", "followed:￿"))
      .take(20);
    const written = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.eq("key", "historybytes"))
      .first();
    return {
      years: Object.fromEntries(rows.map((r) => [r.key.slice("historyq:".length), r.hash])),
      followed: followed.flatMap((r) => r.hash.split(",").filter(Boolean).map(Number)),
      written: Number(written?.hash ?? 0),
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
      const row = await ctx.db
        .query("digests")
        .withIndex("by_key", (q) => q.eq("key", `history:${id}`))
        .first();
      if (row) out.push(id);
    }
    return out;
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

/** A game's year, as listed afresh. */
export const setYear = internalMutation({
  args: { year: v.string(), hash: v.string() },
  returns: v.null(),
  handler: async (ctx, { year, hash }) => {
    await note(ctx, `historyq:${year}`, hash);
    return null;
  },
});

/** One edition read: off its year's list, remembered as read, and its size counted. */
export const historyDone = internalMutation({
  args: { year: v.string(), id: v.number(), size: v.number() },
  returns: v.null(),
  handler: async (ctx, { year, id, size }) => {
    const row = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.eq("key", `historyq:${year}`))
      .first();
    const list = parseYear(row?.hash);
    if (row && list)
      await ctx.db.patch("digests", row._id, {
        hash: JSON.stringify({ ...list, items: list.items.filter(([x]) => x !== id) }),
      });
    await note(ctx, `history:${id}`, "read");
    const written = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.eq("key", "historybytes"))
      .first();
    await note(ctx, "historybytes", String(Number(written?.hash ?? 0) + size));
    return null;
  },
});

/** Every edition of one game's year, a hundred to a page, those already read left out. */
async function listYear(
  ctx: ActionCtx,
  key: string,
  game: string,
  year: number,
  allowance: Allowance,
): Promise<Year> {
  const series: PastSerie[] = [];
  for (let page = 1; page <= 40; page++) {
    const batch = await get<PastSerie[]>(
      `/${game}/series/past?filter[year]=${year}&sort=-begin_at&per_page=100&page=${page}`,
      key,
      allowance,
    );
    series.push(...(batch ?? []));
    if (!batch || batch.length < 100) break;
  }
  if (!series.length) return { at: Date.now(), items: [], end: true };
  const read = new Set<number>(
    await ctx.runQuery(internal.pandascore.historyRead, { ids: series.map((s) => s.id) }),
  );
  return yearOf(
    series.filter((s) => !read.has(s.id)),
    Date.now(),
  );
}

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
