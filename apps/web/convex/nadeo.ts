import { type Match, isMinor } from "@bearing/domain";
import {
  type CupMapped,
  type CupType,
  DIVISION,
  type NadeoCup,
  type NadeoLeaderboard,
  type NadeoMatchResults,
  type NadeoRound,
  type NadeoRoundMatch,
  competitionOf,
  crossplay,
  divisionId,
  driverId,
  isUnnamed,
  mapCup,
  plainName,
  tierOf,
  updateKnockout,
} from "@bearing/domain/nadeo";
import { v } from "convex/values";
import { api, internal } from "./_generated/api";
import {
  type ActionCtx,
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { fingerprint } from "./ingest";

/**
 * Trackmania's official cups, from Nadeo's web services: Cup of the Day, Cup of the Week and the
 * Elite Cup. Kiming signs in with its own service account (`NADEO_LOGIN`, `NADEO_PASSWORD`);
 * without it nothing here does anything.
 *
 * Once an hour (`sync`), at twenty past, the latest cups are listed. A cup is read when its
 * Division 1 has begun: the round, the division and the track once, then its results and the
 * qualifier's 64 fastest. The evening Cup of the Day and the weekly cups are read as their
 * knockout begins, and looked at again every five minutes while it is raced (`refresh`, from
 * `ingest.tick`); the night and morning Cups of the Day are read once, after they end. A cup is
 * left alone once its Division 1 is over and read.
 *
 * Nadeo asks for less than two requests a second in short bursts; Kiming asks one at a time, a
 * second apart. What a cup needs is kept in `digests` (`nadeo:cup:<competition>`), and so is
 * the session, so that it is refreshed and not signed in again every hour.
 *
 * Requests a day, about: 48 lists (two an hour), 7 for each evening or weekly cup and up to 24
 * looks while its knockout runs, 5 for each of the other two Cups of the Day, one refresh of the
 * session an hour: some 110, never more than one a second.
 */

const AGENT = "Kiming esports schedule / https://kiming.vincentmay.com";
const CORE = "https://prod.trackmania.core.nadeo.online";
const MEET = "https://meet.trackmania.nadeo.club";
const LIVE = "https://live-services.trackmania.nadeo.live";
const OAUTH = "https://api.trackmania.com";

/** At least this long between two requests: one a second, one at a time. */
const GAP = 1000;
/** Cups read in one run at most. */
const MOST = 4;
/** Where the session is kept. Not under `nadeo:`, so that the cups' notes never carry it. */
const SESSION = "nadeo-session";

interface Session {
  access: string;
  refresh: string;
  /** Milliseconds since 1970. */
  accessUntil: number;
  refreshUntil: number;
}

/** What Kiming keeps of a cup between runs. */
interface CupNote {
  round?: number;
  challenge?: number;
  /** Division 1, by its competition match id and its match id. */
  div1?: number;
  liveId?: string;
  /** The track's name; empty where it could not be found. */
  track?: string;
  /** When the cup ends, in seconds. */
  end?: number;
  done?: boolean;
}

class Refused extends Error {}

/** One run's way of asking: the session, and when the last request went out. */
interface Run {
  login: string;
  password: string;
  session?: Session;
  /** The session as it was kept, to tell whether it has to be kept again. */
  kept?: string;
  requests: number;
  last: number;
  /** A refused session is not tried again in this run (the probe counts its requests). */
  once?: boolean;
  /** The OAuth token for display names, where Kiming has an OAuth app. */
  oauth?: { token: string; until: number } | null;
}

/** The session kept while the backend's process lives, so that a run need not read it. */
let held: Session | undefined;

function credentials() {
  const login = process.env.NADEO_LOGIN;
  const password = process.env.NADEO_PASSWORD;
  return login && password ? { login, password } : undefined;
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Wait for the gap since the last request, then send this one. */
async function send(
  run: Run,
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<Response> {
  const wait = run.last + GAP - Date.now();
  if (wait > 0) await sleep(wait);
  run.requests++;
  try {
    return await fetch(url, {
      ...init,
      headers: { "User-Agent": AGENT, Accept: "application/json", ...init.headers },
    });
  } finally {
    run.last = Date.now();
  }
}

/** When a token expires, from the token itself. */
function expiry(token: string): number | undefined {
  try {
    const part = token.split(".")[1] ?? "";
    const base = part.replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(base.padEnd(Math.ceil(base.length / 4) * 4, "=")));
    return typeof payload.exp === "number" ? payload.exp * 1000 : undefined;
  } catch {
    return undefined;
  }
}

function sessionOf(body: unknown, now: number): Session | undefined {
  const b = body as { accessToken?: unknown; refreshToken?: unknown } | null;
  if (typeof b?.accessToken !== "string" || typeof b.refreshToken !== "string") return undefined;
  return {
    access: b.accessToken,
    refresh: b.refreshToken,
    accessUntil: expiry(b.accessToken) ?? now + 55 * 60_000,
    refreshUntil: expiry(b.refreshToken) ?? now + 23 * 60 * 60_000,
  };
}

/** A new session from the service account's login and password. */
async function signIn(run: Run): Promise<Session> {
  const response = await send(run, `${CORE}/v2/authentication/token/basic`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Basic ${btoa(`${run.login}:${run.password}`)}`,
    },
    body: JSON.stringify({ audience: "NadeoLiveServices" }),
  });
  if (response.status === 403 || response.status === 429) throw new Refused("sign-in refused");
  const session = response.ok ? sessionOf(await response.json(), Date.now()) : undefined;
  if (!session) throw new Error(`Nadeo did not sign Kiming in (${response.status}).`);
  return session;
}

/** A fresh pair of tokens for a refresh token still valid; undefined where it is not taken. */
async function refreshed(run: Run, refresh: string): Promise<Session | undefined> {
  const response = await send(run, `${CORE}/v2/authentication/token/refresh`, {
    method: "POST",
    headers: { Authorization: `nadeo_v1 t=${refresh}` },
  });
  if (response.status === 403 || response.status === 429) throw new Refused("refresh refused");
  return response.ok ? sessionOf(await response.json(), Date.now()) : undefined;
}

/** A session good for the next minutes: the one held, refreshed, or a new one. */
async function ready(run: Run, force = false): Promise<string> {
  const now = Date.now();
  const s = run.session;
  if (!force && s && s.accessUntil > now + 2 * 60_000) return s.access;
  run.session =
    (s && s.refreshUntil > now + 60_000 ? await refreshed(run, s.refresh) : undefined) ??
    (await signIn(run));
  held = run.session;
  return run.session.access;
}

/** A GET with the session. Null for nothing there (204, 404) or an answer that is not usable. */
async function get<T>(run: Run, url: string): Promise<T | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await ready(run, attempt > 0);
    const response = await send(run, url, { headers: { Authorization: `nadeo_v1 t=${token}` } });
    if (response.status === 401) {
      if (run.once) return null;
      continue;
    }
    // Nadeo answers too many requests with 403: the run stops at once.
    if (response.status === 403 || response.status === 429) throw new Refused(url);
    if (!response.ok || response.status === 204) return null;
    return (await response.json().catch(() => null)) as T | null;
  }
  return null;
}

/** The session kept in the store, read once per process. */
export const session = internalQuery({
  args: {},
  returns: v.union(v.string(), v.null()),
  handler: async (ctx) => {
    const row = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.eq("key", SESSION))
      .first();
    return row?.hash ?? null;
  },
});

async function begin(ctx: ActionCtx, login: string, password: string): Promise<Run> {
  const run: Run = { login, password, requests: 0, last: 0 };
  if (!held) {
    const kept: string | null = await ctx.runQuery(internal.nadeo.session, {});
    try {
      held = kept ? (JSON.parse(kept) as Session) : undefined;
    } catch {
      held = undefined;
    }
  }
  run.session = held;
  run.kept = held && JSON.stringify(held);
  return run;
}

/** The session is kept for the next run if it changed. */
async function finish(ctx: ActionCtx, run: Run, what: string) {
  const now = run.session && JSON.stringify(run.session);
  if (now && now !== run.kept)
    await ctx.runMutation(internal.ingest.put, { digest: { key: SESSION, hash: now } });
  if (run.requests) console.log(`Nadeo ${what}: ${run.requests} requests.`);
}

/** Display names from Trackmania's OAuth API, where Kiming has an app there. */
async function displayNames(run: Run, accounts: string[]): Promise<Record<string, string>> {
  const id = process.env.TRACKMANIA_OAUTH_ID;
  const secret = process.env.TRACKMANIA_OAUTH_SECRET;
  if (!id || !secret || !accounts.length || run.oauth === null) return {};
  if (!run.oauth || run.oauth.until < Date.now() + 60_000) {
    const response = await send(run, `${OAUTH}/api/access_token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: id,
        client_secret: secret,
      }).toString(),
    });
    const body = response.ok
      ? ((await response.json().catch(() => null)) as {
          access_token?: string;
          expires_in?: number;
        } | null)
      : null;
    run.oauth = body?.access_token
      ? { token: body.access_token, until: Date.now() + (body.expires_in ?? 3600) * 1000 }
      : null;
    if (!run.oauth) return {};
  }
  const out: Record<string, string> = {};
  for (let i = 0; i < accounts.length; i += 50) {
    const query = accounts
      .slice(i, i + 50)
      .map((a) => `accountId[]=${encodeURIComponent(a)}`)
      .join("&");
    const response = await send(run, `${OAUTH}/api/display-names?${query}`, {
      headers: { Authorization: `Bearer ${run.oauth.token}` },
    });
    if (!response.ok) break;
    const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    for (const [account, name] of Object.entries(body ?? {}))
      if (typeof name === "string" && name.trim()) out[account] = name.trim();
  }
  return out;
}

/** The names the store already has for these drivers, where they are real names. */
export const named = internalQuery({
  args: { keys: v.array(v.string()) },
  returns: v.record(v.string(), v.string()),
  handler: async (ctx, { keys }) => {
    const out: Record<string, string> = {};
    for (const key of keys.slice(0, 2 * DIVISION)) {
      const row = await ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      if (row?.doc.kind === "player" && !isUnnamed(row.doc.handle))
        out[key.replace(/^nadeo-/, "")] = row.doc.handle;
    }
    return out;
  },
});

const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/**
 * A cup handed to the store, piece by piece, each only where it differs from what was handed
 * over last time: every write wakes the screens that read it and has the edge's snapshot read
 * that part again.
 */
async function store(ctx: ActionCtx, mapped: CupMapped, minor: boolean) {
  const scope = mapped.tournament.id;
  const known: Record<string, string> = await ctx.runQuery(internal.ingest.digests, { scope });
  const hand = async (
    key: string,
    value: unknown,
    piece: Omit<Parameters<typeof ctx.runMutation<typeof internal.ingest.put>>[1], "digest">,
  ) => {
    const hash = fingerprint(value);
    if (known[key] === hash) return 0;
    await ctx.runMutation(internal.ingest.put, { ...plain(piece), digest: { key, hash } });
    return 1;
  };
  let writes = 0;
  for (let i = 0; i < mapped.players.length; i += 32) {
    const competitors = mapped.players.slice(i, i + 32);
    writes += await hand(`${scope}:competitors:${i / 32}`, competitors, { competitors });
  }
  for (const m of mapped.matches)
    writes += await hand(`${scope}:match:${m.id}`, m, {
      matches: [m],
      ...(minor && { minor: true }),
    });
  // The time of checking alone is no reason to write.
  const { provenance: _, ...rest } = mapped.tournament;
  writes += await hand(`${scope}:tournament`, rest, { tournament: mapped.tournament });
  return writes;
}

function noteOf(text: string | undefined): CupNote {
  try {
    return text ? (JSON.parse(text) as CupNote) : {};
  } catch {
    return {};
  }
}

/** The name of the track a match is raced on: two requests, once per cup. */
async function trackOf(run: Run, liveId: string): Promise<string> {
  const info = await get<{ publicConfig?: { maps?: string[] } }>(
    run,
    `${MEET}/api/matches/${encodeURIComponent(liveId)}`,
  );
  const uid = info?.publicConfig?.maps?.[0];
  if (!uid) return "";
  const map = await get<{ name?: string }>(run, `${LIVE}/api/token/map/${encodeURIComponent(uid)}`);
  return map?.name ? plainName(map.name) : "";
}

/**
 * One cup read and handed over: the round, the division and the track the first time, then the
 * results and the qualifier. Returns whether its Division 1 is over and read.
 */
async function readCup(
  ctx: ActionCtx,
  run: Run,
  type: CupType,
  cup: NadeoCup,
  note: CupNote,
  now: number,
): Promise<CupNote> {
  const cid = cup.competition.id;
  const next: CupNote = { ...note, end: cup.competition.endDate };
  if (!next.round) {
    const rounds = await get<NadeoRound[]>(run, `${MEET}/api/competitions/${cid}/rounds`);
    const first = [...(rounds ?? [])].sort((a, b) => a.position - b.position)[0];
    if (first) {
      next.round = first.id;
      next.challenge = first.qualifierChallengeId ?? cup.challenge.id;
    }
  }
  if (next.round && !next.div1) {
    const listed = await get<{ matches?: NadeoRoundMatch[] }>(
      run,
      `${MEET}/api/rounds/${next.round}/matches?length=1&offset=0`,
    );
    const first = listed?.matches?.find((m) => m.position === 0) ?? listed?.matches?.[0];
    if (first) {
      next.div1 = first.id;
      next.liveId = first.clubMatchLiveId;
    }
  }
  if (next.liveId && next.track === undefined) next.track = await trackOf(run, next.liveId);
  const division = next.div1
    ? await get<NadeoMatchResults>(
        run,
        `${MEET}/api/matches/${next.div1}/results?length=${DIVISION}&offset=0`,
      )
    : null;
  const qualified = now > cup.challenge.endDate * 1000;
  const qualifier = qualified
    ? await get<NadeoLeaderboard>(
        run,
        `${MEET}/api/challenges/${next.challenge ?? cup.challenge.id}/leaderboard?length=${DIVISION}&offset=0`,
      )
    : null;
  const accounts = [
    ...new Set([
      ...(qualifier?.results ?? []).map((r) => r.player),
      ...(division?.results ?? []).map((r) => r.participant),
    ]),
  ];
  const names: Record<string, string> = await ctx.runQuery(internal.nadeo.named, {
    keys: accounts.map(driverId),
  });
  const missing = accounts.filter((a) => !names[a]);
  Object.assign(names, await displayNames(run, missing));
  const mapped = mapCup(
    {
      type,
      cup,
      qualifier: qualifier ?? undefined,
      division: division ?? undefined,
      track: next.track || undefined,
      names,
    },
    now,
  );
  await store(ctx, mapped, isMinor(tierOf(type, cup)));
  const d1 = mapped.matches.find((m) => m.id === divisionId(cid));
  // Over and read; or over for a day and still empty, which it then stays.
  const long = now > cup.competition.endDate * 1000 + 24 * 60 * 60_000;
  next.done = (d1?.status === "finished" && !!d1.ranking?.length) || long;
  return next;
}

/** The cups listed, the latest first. */
async function listed(run: Run, type: CupType, length: number, offset = 0) {
  const list = await get<{ COTDs?: NadeoCup[] }>(
    run,
    `${MEET}/api/cups-of-the-day?type=${type}&length=${length}&offset=${offset}`,
  );
  return list ? { all: (list.COTDs ?? []).length, cups: crossplay(list.COTDs ?? []) } : null;
}

/**
 * Nadeo lists each cup once per platform (Luna, Xbox, PlayStation, PC) before the one played
 * across them all, which is the one Kiming reads; a list of N cups is five times as long.
 */
const PLATFORMS = 5;

/** Each cup worth reading now, read; at most `MOST` in a run. */
async function readListed(
  ctx: ActionCtx,
  run: Run,
  type: CupType,
  cups: NadeoCup[],
  notes: Record<string, string>,
  budget: { left: number },
) {
  const now = Date.now();
  for (const cup of cups) {
    if (budget.left <= 0) return;
    const key = `nadeo:cup:${cup.competition.id}`;
    const note = noteOf(notes[key]);
    if (note.done) continue;
    // Read once Division 1 has begun; a cup of the lower tier only once it is over.
    if (now < cup.competition.startDate * 1000) continue;
    const over = now > cup.competition.endDate * 1000;
    if (isMinor(tierOf(type, cup)) && !over) continue;
    budget.left--;
    const next = await readCup(ctx, run, type, cup, note, now);
    const hash = JSON.stringify(next);
    if (hash !== notes[key]) await ctx.runMutation(internal.ingest.put, { digest: { key, hash } });
  }
}

/** Once an hour: the latest Cups of the Day and of the Week, each read as described above. */
export const sync = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const account = credentials();
    if (!account) return null;
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const run = await begin(ctx, account.login, account.password);
    const notes: Record<string, string> = await ctx.runQuery(internal.ingest.digests, {
      scope: "nadeo",
    });
    const budget = { left: MOST };
    try {
      // Six Cups of the Day are the last two days; two Cups of the Week the last two weeks.
      for (const [type, length] of [
        ["cotd", 6],
        ["cotw", 2],
      ] as const) {
        const listing = await listed(run, type, length * PLATFORMS);
        if (listing) await readListed(ctx, run, type, listing.cups, notes, budget);
      }
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      console.warn(`Nadeo turned Kiming away (${e.message}); the next run tries again.`);
    } finally {
      await finish(ctx, run, "sync");
    }
    return null;
  },
});

/**
 * Every five minutes while a Division 1 is raced (`ingest.tick`): one request for its results,
 * written only where the order has changed. Once it is over the whole cup is read again.
 */
export const refresh = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const account = credentials();
    if (!account) return null;
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const live: string[] = await ctx.runQuery(internal.ingest.liveKeys, { prefix: "nadeo-" });
    const keys = live.filter((k) => competitionOf(k) !== undefined && k.endsWith("-d1"));
    if (!keys.length) return null;
    const notes: Record<string, string> = await ctx.runQuery(internal.ingest.digests, {
      scope: "nadeo",
    });
    const stored: Match[] = await ctx.runQuery(api.world.detail, { ids: keys });
    const run = await begin(ctx, account.login, account.password);
    let ended = false;
    try {
      for (const match of stored) {
        const note = noteOf(notes[`nadeo:cup:${competitionOf(match.id)}`]);
        if (!note.div1 || !note.end) continue;
        const division = await get<NadeoMatchResults>(
          run,
          `${MEET}/api/matches/${note.div1}/results?length=${DIVISION}&offset=0`,
        );
        if (!division) continue;
        const fresh = updateKnockout(match, division, Date.now(), note.end);
        if (fingerprint(fresh) !== fingerprint(match))
          await ctx.runMutation(internal.ingest.refreshMatches, { matches: [plain(fresh)] });
        if (fresh.status === "finished") ended = true;
      }
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      console.warn(`Nadeo turned Kiming away (${e.message}); the next look tries again.`);
    } finally {
      await finish(ctx, run, "live look");
    }
    // The places, the qualifier and the event's end: the whole cup once more.
    if (ended) await ctx.scheduler.runAfter(0, internal.nadeo.sync, {});
    return null;
  },
});

/**
 * Older cups, by hand, a few at a time from where the last call stopped: reads up to `cups`
 * cups that are over, one request a second.
 *
 *     npx convex run nadeo:backfill '{"type":"cotd","cups":10}'
 */
export const backfill = internalAction({
  args: {
    type: v.union(v.literal("cotd"), v.literal("cotw")),
    cups: v.optional(v.number()),
  },
  returns: v.object({ read: v.number(), offset: v.number(), requests: v.number() }),
  handler: async (ctx, args): Promise<{ read: number; offset: number; requests: number }> => {
    const account = credentials();
    if (!account || !(await ctx.runQuery(internal.ingest.enabled, {})))
      return { read: 0, offset: 0, requests: 0 };
    const wanted = Math.max(1, Math.min(20, Math.floor(args.cups ?? 5)));
    const notes: Record<string, string> = await ctx.runQuery(internal.ingest.digests, {
      scope: "nadeo",
    });
    const mark = `nadeo:back:${args.type}`;
    let offset = Number(notes[mark] ?? 0) || 0;
    const run = await begin(ctx, account.login, account.password);
    const budget = { left: wanted };
    try {
      while (budget.left > 0) {
        const listing = await listed(run, args.type, 6 * PLATFORMS, offset);
        // The end of the list; a page holding only platform copies is not.
        if (!listing?.all) break;
        await readListed(ctx, run, args.type, listing.cups, notes, budget);
        if (budget.left > 0) offset += 6 * PLATFORMS;
      }
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      console.warn(`Nadeo turned Kiming away (${e.message}).`);
    } finally {
      await ctx.runMutation(internal.ingest.put, { digest: { key: mark, hash: String(offset) } });
      await finish(ctx, run, "backfill");
    }
    return { read: wanted - budget.left, offset, requests: run.requests };
  },
});

/**
 * A look that writes nothing, to see that the account works: signs in, lists the latest Cup of
 * the Day and its rounds. Three requests.
 *
 *     npx convex run nadeo:probe --prod
 */
export const probe = internalAction({
  args: {},
  returns: v.any(),
  handler: async () => {
    const account = credentials();
    if (!account) return { ok: false, why: "NADEO_LOGIN or NADEO_PASSWORD is not set." };
    const run: Run = { ...account, requests: 0, last: 0, once: true };
    try {
      // The newest cups listed are platform copies; the crossplay ones follow them.
      const cups = (await listed(run, "cotd", 3 * PLATFORMS))?.cups;
      const cup = cups?.[0];
      const rounds = cup
        ? await get<NadeoRound[]>(run, `${MEET}/api/competitions/${cup.competition.id}/rounds`)
        : null;
      return {
        ok: !!cups,
        requests: run.requests,
        session: run.session ? { until: new Date(run.session.accessUntil).toISOString() } : null,
        cup: cup
          ? {
              id: cup.competition.id,
              name: cup.competition.name,
              edition: cup.edition,
              partition: cup.competition.partition ?? null,
              players: cup.competition.nbPlayers ?? null,
              start: new Date(cup.competition.startDate * 1000).toISOString(),
              end: new Date(cup.competition.endDate * 1000).toISOString(),
            }
          : null,
        rounds: (rounds ?? []).map((r) => ({
          id: r.id,
          name: r.name,
          matches: r.nbMatches ?? null,
          qualifier: r.qualifierChallengeId ?? null,
        })),
      };
    } catch (e) {
      return { ok: false, requests: run.requests, why: String(e) };
    }
  },
});

/** Forget what was noted of one cup, so that the next run reads it whole again. */
export const forget = internalMutation({
  args: { competition: v.number() },
  returns: v.null(),
  handler: async (ctx, { competition }) => {
    const row = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.eq("key", `nadeo:cup:${competition}`))
      .first();
    if (row) await ctx.db.delete("digests", row._id);
    return null;
  },
});
