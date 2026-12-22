import { type Match, isMinor } from "@bearing/domain";
import {
  type CupMapped,
  type CupType,
  DIVISION,
  type NadeoCompetition,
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
  mapCompetition,
  mapCup,
  plainName,
  proEvent,
  type TmioCompetition,
  type TmioPlayer,
  tierOf,
  tmioCountry,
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
import { patchShown } from "./changes";
import { fingerprint, readDigests } from "./ingest";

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
export const MEET = "https://meet.trackmania.nadeo.club";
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

export class Refused extends Error {}

/** One run's way of asking: the session, and when the last request went out. */
export interface Run {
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

export function credentials() {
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
export async function get<T>(run: Run, url: string): Promise<T | null> {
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

export async function begin(ctx: ActionCtx, login: string, password: string): Promise<Run> {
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
export async function finish(ctx: ActionCtx, run: Run, what: string) {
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

/**
 * The notes of one kind (`nadeo:cup`, `nadeo:pro`, `nadeo:back`), as a list: all of Nadeo's
 * notes together (a country look-up for every driver among them) are more than the 1,024 fields
 * an answer may have as an object, which stopped every Nadeo job on 2026-12-07.
 */
export const notes = internalQuery({
  args: { kind: v.string() },
  returns: v.array(v.object({ key: v.string(), hash: v.string() })),
  handler: async (ctx, { kind }) => {
    const rows = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", `nadeo:${kind}:`).lt("key", `nadeo:${kind}:￿`))
      .take(4000);
    return rows.map((r) => ({ key: r.key, hash: r.hash }));
  },
});

async function notesOf(ctx: ActionCtx, ...kinds: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const kind of kinds)
    for (const { key, hash } of await ctx.runQuery(internal.nadeo.notes, { kind })) out[key] = hash;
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
  const known: Record<string, string> = await readDigests(ctx, scope);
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
  // Over and read with every driver placed; or over for a day, with what is known by then,
  // which it then stays. A division whose results still leave some without a place is read
  // again on every hourly run until then: the clock alone does not end it (`stateAt`).
  const long = now > cup.competition.endDate * 1000 + 24 * 60 * 60_000;
  next.done = placedAll(d1) || long;
  return next;
}

/** Whether a race is over with every driver in it placed. */
export function placedAll(match: Match | undefined): boolean {
  return (
    match?.status === "finished" &&
    match.sides.length > 0 &&
    (match.ranking?.length ?? 0) === match.sides.length
  );
}

/** The cups listed, the latest first. */
export async function listed(run: Run, type: CupType, length: number, offset = 0) {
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
export const PLATFORMS = 5;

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

// ---- The professional online events ----
//
// OverDrive, TM Summit, the qualifiers of the Esports World Cup and the Esports Nations Cup are
// competitions on the Meet API like the cups, but Nadeo's own list of competitions is every
// community event there is, newest first, and these drown in it. trackmania.io keeps a list of
// the notable ones; Kiming asks it once an hour for its first page (one request) and reads the
// events whose names it knows (`PRO_EVENTS`) from Nadeo's services. trackmania.io allows its
// API to be used with a User-Agent that names the project, at most 40 requests a minute, and
// with the credit "Powered by Trackmania.io" wherever what it gave is shown.

const TMIO = "https://trackmania.io";
/** At least this long between two requests to trackmania.io. */
const TMIO_GAP = 2000;
/** Nadeo requests one run spends on the professional events at most. */
const PRO_REQUESTS = 60;
/** Events that ended longer ago than this are not read: `nadeo:pros` reads them by hand. */
const PRO_BACK = 60 * 24 * 60 * 60_000;
/** Events that begin later than this are listed when they come closer. */
const PRO_AHEAD = 14 * 24 * 60 * 60_000;
/** An event not begun is listed again after this long, for its rounds and matches. */
const PRO_RELIST = 24 * 60 * 60_000;

let tmioLast = 0;

/** A GET to trackmania.io, one at a time and two seconds apart; null for anything but an answer. */
async function tmio<T>(path: string): Promise<T | null> {
  // Never longer than the gap itself, whatever the clock did since the last request.
  const wait = Math.min(TMIO_GAP, tmioLast + TMIO_GAP - Date.now());
  if (wait > 0) await sleep(wait);
  try {
    const response = await fetch(`${TMIO}${path}`, {
      headers: { "User-Agent": AGENT, Accept: "application/json" },
    });
    return response.ok ? ((await response.json().catch(() => null)) as T | null) : null;
  } catch {
    return null;
  } finally {
    tmioLast = Date.now();
  }
}

/** What Kiming keeps of a professional event between runs. */
interface ProNote {
  start?: number;
  end?: number;
  /** The matches whose results were read once they were complete: not asked again. */
  read?: number[];
  /** Every driver met so far, by account id. */
  drivers?: string[];
  /** When it was last read, in milliseconds. */
  at?: number;
  done?: boolean;
}

function proNoteOf(text: string | undefined): ProNote {
  try {
    return text ? (JSON.parse(text) as ProNote) : {};
  } catch {
    return {};
  }
}

/**
 * One professional event read and handed over: its rounds, each begun round's matches, and the
 * results of each match not yet read complete. Stops where the run's allowance ends; the next
 * run carries on from the note.
 */
async function readPro(
  ctx: ActionCtx,
  run: Run,
  competition: NadeoCompetition,
  note: ProNote,
  now: number,
  last: number,
): Promise<ProNote> {
  const cid = competition.id;
  const rounds = (await get<NadeoRound[]>(run, `${MEET}/api/competitions/${cid}/rounds`)) ?? [];
  const matches: Record<string, NadeoRoundMatch[]> = {};
  const results: Record<string, NadeoMatchResults> = {};
  const read = new Set(note.read ?? []);
  let complete = rounds.length > 0;
  for (const round of rounds) {
    if (run.requests >= last) return { ...note, at: now };
    const listed = await get<{ matches?: NadeoRoundMatch[] }>(
      run,
      `${MEET}/api/rounds/${round.id}/matches?length=100&offset=0`,
    );
    matches[String(round.id)] = listed?.matches ?? [];
    if (now < round.startDate * 1000) {
      complete = false;
      continue;
    }
    for (const m of matches[String(round.id)]!) {
      if (m.deletedOn || read.has(m.id)) continue;
      if (run.requests >= last) {
        complete = false;
        break;
      }
      const answer = await get<NadeoMatchResults>(
        run,
        `${MEET}/api/matches/${m.id}/results?length=100&offset=0`,
      );
      if (answer) results[String(m.id)] = answer;
      if (answer && m.isCompleted) read.add(m.id);
      else complete = false;
    }
  }
  const met = [
    ...new Set(Object.values(results).flatMap((r) => r.results.map((x) => x.participant))),
  ];
  const names: Record<string, string> = {};
  for (let i = 0; i < met.length; i += 2 * DIVISION)
    Object.assign(
      names,
      await ctx.runQuery(internal.nadeo.named, {
        keys: met.slice(i, i + 2 * DIVISION).map(driverId),
      }),
    );
  Object.assign(
    names,
    await displayNames(
      run,
      met.filter((a) => !names[a]),
    ),
  );
  const mapped = mapCompetition(
    { competition, rounds, matches, results, drivers: note.drivers, names },
    now,
  );
  await store(ctx, mapped, isMinor(mapped.tournament.tier));
  const over = now > competition.endDate * 1000;
  return {
    start: competition.startDate,
    end: competition.endDate,
    read: [...read],
    drivers: mapped.tournament.participantIds.map((id) => id.replace(/^nadeo-/, "")),
    at: now,
    // Over and every match read complete; or over for a week, whatever is still missing.
    done: (over && complete) || now > competition.endDate * 1000 + 7 * 24 * 60 * 60_000,
  };
}

/**
 * The professional events of trackmania.io's list that are due: begun and not yet read whole,
 * or about to begin and not listed for a day. Each is read within the run's allowance.
 */
async function readPros(
  ctx: ActionCtx,
  run: Run,
  notes: Record<string, string>,
  options: { back?: number; most?: number } = {},
): Promise<number> {
  const listing = await tmio<{ competitions?: TmioCompetition[] }>("/api/competitions/0");
  const found = (listing?.competitions ?? []).filter((c) => proEvent(c.name));
  const last = run.requests + (options.most ?? PRO_REQUESTS);
  const now = Date.now();
  let read = 0;
  for (const entry of found) {
    if (run.requests >= last) break;
    const key = `nadeo:pro:${entry.competitionid}`;
    const note = proNoteOf(notes[key]);
    if (note.done) continue;
    // What is known of its days spares asking for the competition again.
    if (note.end !== undefined && note.end * 1000 < now - (options.back ?? PRO_BACK)) continue;
    if (note.start !== undefined && note.start * 1000 > now + PRO_AHEAD) continue;
    const begun = note.start !== undefined && note.start * 1000 <= now;
    if (!begun && note.at && now - note.at < PRO_RELIST) continue;
    const competition = await get<NadeoCompetition>(
      run,
      `${MEET}/api/competitions/${entry.competitionid}`,
    );
    let next: ProNote;
    if (!competition || competition.deletedOn) next = { ...note, done: true };
    else if (competition.endDate * 1000 < now - (options.back ?? PRO_BACK))
      next = { start: competition.startDate, end: competition.endDate, done: true };
    else if (competition.startDate * 1000 > now + PRO_AHEAD)
      next = { start: competition.startDate, end: competition.endDate };
    else {
      next = await readPro(ctx, run, competition, note, now, last);
      read++;
    }
    const hash = JSON.stringify(next);
    if (hash !== notes[key]) await ctx.runMutation(internal.ingest.put, { digest: { key, hash } });
  }
  return read;
}

/**
 * The professional events of trackmania.io's list, further back than the hourly run reaches,
 * by hand:
 *
 *     npx convex run nadeo:pros '{"days":365}'
 */
export const pros = internalAction({
  args: { days: v.optional(v.number()) },
  returns: v.object({ read: v.number(), requests: v.number() }),
  handler: async (ctx, { days }): Promise<{ read: number; requests: number }> => {
    const account = credentials();
    if (!account || !(await ctx.runQuery(internal.ingest.enabled, {})))
      return { read: 0, requests: 0 };
    const notes = await notesOf(ctx, "pro");
    const run = await begin(ctx, account.login, account.password);
    let read = 0;
    try {
      read = await readPros(ctx, run, notes, {
        back: Math.max(1, Math.min(730, days ?? 60)) * 24 * 60 * 60_000,
        most: 200,
      });
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      console.warn(`Nadeo turned Kiming away (${e.message}).`);
    } finally {
      await finish(ctx, run, "professional events");
    }
    return { read, requests: run.requests };
  },
});

// ---- Drivers' countries ----

/** Drivers looked up on trackmania.io in one run at most. */
const COUNTRIES_PER_RUN = 20;

/** Where the look for drivers without a country has got to, by when they came into the store. */
const COUNTRY_CURSOR = "nadeo-country-cursor";

/**
 * Drivers whose country is not known, not yet looked up on trackmania.io (`nadeo:tmio:<id>`):
 * Nadeo's results carry a zone only now and then. The drivers are read in the order they came
 * into the store, from where the last run stopped, so that a run reads only the new ones.
 */
export const countryless = internalQuery({
  args: {},
  returns: v.object({ keys: v.array(v.string()), cursor: v.number() }),
  handler: async (ctx) => {
    const held = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.eq("key", COUNTRY_CURSOR))
      .first();
    const from = Number(held?.hash ?? 0) || 0;
    const rows = await ctx.db
      .query("competitors")
      .withIndex("by_doc_discipline", (q) =>
        q.eq("doc.discipline", "trackmania").gt("_creationTime", from),
      )
      .take(200);
    const keys: string[] = [];
    let cursor = from;
    for (const row of rows) {
      if (row.doc.kind === "player" && !row.doc.country) {
        if (keys.length >= COUNTRIES_PER_RUN) break;
        const asked = await ctx.db
          .query("digests")
          .withIndex("by_key", (q) => q.eq("key", `nadeo:tmio:${row.key}`))
          .first();
        if (!asked) keys.push(row.key);
      }
      cursor = row._creationTime;
    }
    return { keys, cursor };
  },
});

/** A driver's country as trackmania.io gives it, and that they were looked up. */
export const setCountry = internalMutation({
  args: { key: v.string(), country: v.optional(v.string()), cursor: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { key, country, cursor }) => {
    if (cursor !== undefined) {
      const held = await ctx.db
        .query("digests")
        .withIndex("by_key", (q) => q.eq("key", COUNTRY_CURSOR))
        .first();
      if (!held) await ctx.db.insert("digests", { key: COUNTRY_CURSOR, hash: String(cursor) });
      else await ctx.db.patch("digests", held._id, { hash: String(cursor) });
    }
    if (!key) return null;
    const note = `nadeo:tmio:${key}`;
    const asked = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.eq("key", note))
      .first();
    if (!asked) await ctx.db.insert("digests", { key: note, hash: country ?? "none" });
    if (!country) return null;
    const row = await ctx.db
      .query("competitors")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first();
    if (row?.doc.kind !== "player" || row.doc.country) return null;
    await patchShown(ctx, "competitors", row, { doc: { ...row.doc, country } });
    return null;
  },
});

/** A few drivers without a country, looked up on trackmania.io, two seconds apart. */
async function countries(ctx: ActionCtx) {
  const { keys, cursor }: { keys: string[]; cursor: number } = await ctx.runQuery(
    internal.nadeo.countryless,
    {},
  );
  for (const key of keys) {
    const player = await tmio<TmioPlayer>(
      `/api/player/${encodeURIComponent(key.replace(/^nadeo-/, ""))}`,
    );
    // Not answered: stop, and carry on in an hour.
    if (!player) return;
    const country = tmioCountry(player.trophies?.zone ?? player.zone);
    await ctx.runMutation(internal.nadeo.setCountry, { key, ...(country && { country }) });
  }
  // Everyone read was looked up: the next run reads on from here.
  await ctx.runMutation(internal.nadeo.setCountry, { key: "", cursor });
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
    const notes = await notesOf(ctx, "cup", "pro");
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
      // Then the professionals' online events, and a few drivers' countries.
      await readPros(ctx, run, notes);
      await countries(ctx);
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
    const notes = await notesOf(ctx, "cup");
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
    const notes = await notesOf(ctx, "cup", "back");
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
