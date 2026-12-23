import { HOUR } from "@bearing/domain/days";
import { crossplay, type CupType, type NadeoCup } from "@bearing/domain/nadeo";
import { internal } from "../../_generated/api";
import type { ActionCtx } from "../../_generated/server";
import { pause } from "../wait";

export const AGENT = "Kiming esports schedule / https://kiming.vincentmay.com";

const CORE = "https://prod.trackmania.core.nadeo.online";

export const MEET = "https://meet.trackmania.nadeo.club";

export const LIVE = "https://live-services.trackmania.nadeo.live";

const OAUTH = "https://api.trackmania.com";

/** At least this long between two requests: one a second, one at a time. */
const GAP = 1000;

/** Cups read in one run at most. */
export const MOST = 4;

/** Where the session is kept. Not under `nadeo:`, so that the cups' notes never carry it. */
export const SESSION = "nadeo-session";

interface Session {
  access: string;
  refresh: string;
  /** Milliseconds since 1970. */
  accessUntil: number;
  refreshUntil: number;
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

/** Wait for the gap since the last request, then send this one. */
async function send(
  run: Run,
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<Response> {
  const wait = run.last + GAP - Date.now();
  if (wait > 0) await pause(wait);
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
    refreshUntil: expiry(b.refreshToken) ?? now + 23 * HOUR,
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
export async function displayNames(run: Run, accounts: string[]): Promise<Record<string, string>> {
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
