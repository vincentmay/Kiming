import { convexQuery } from "@convex-dev/react-query";
import { type QueryClient, queryOptions } from "@tanstack/react-query";
import type { FunctionReturnType } from "convex/server";
import type { Match, World } from "@bearing/domain";
import { HISTORY_HOST } from "@bearing/domain/chess-history";
import {
  bucketOf,
  eventsSince,
  matchesSince,
  nextBucketAt,
  recentWindow,
  snapshotKey,
  withChanges,
  type WorldPart,
} from "@bearing/domain/freshness";
import { reader, siteUrl, storeName } from "~/data/backend";
import { nowMs, pinned, setClock } from "~/data/clock";
import { askEdge, json } from "~/data/edge";
import { readSnapshot, writeSnapshot } from "~/data/snapshot";
import { api } from "../../../convex/_generated/api";
import { DAY } from "@bearing/domain/days";

/**
 * The world every screen reads. It comes through TanStack Query from one of two places: the
 * sample world built in the browser, or Bearing's own store in Convex (below). The screens
 * cannot tell which.
 */
export const worldQuery = queryOptions({
  queryKey: ["world", "sample"],
  queryFn: async (): Promise<World> => {
    // In development, ?world=slow and ?world=fail show the waiting and the failed state.
    const mode = import.meta.env.DEV ? new URLSearchParams(location.search).get("world") : null;
    if (mode === "slow") await new Promise((done) => setTimeout(done, 6000));
    if (mode === "fail") throw new Error("Failed to load the sample world, as asked.");
    // The sample is a good part of a megabyte of names and games; only this path needs it.
    const { buildSampleWorld } = await import("@bearing/domain/sample");
    // Nobody starts out following anything: a first look shows the welcome, which asks.
    return { ...buildSampleWorld(), follows: [] };
  },
  staleTime: Infinity,
  retry: false,
});

// ---- The world in the store ----
//
// Read in two ways (see `freshness.ts` in the domain). What changes slowly and is the same for
// everyone (the frame, and the matches that are over or still to come) comes as a snapshot that
// Cloudflare keeps at its edge for five minutes (`functions/data/world.json.ts`); a new one is
// asked for when the five minutes are up, and only while the page is in view. What changes by
// the second (the matches being played, and those that began or end around now) comes from the
// store live, and is laid over the snapshot, match by match.
//
// The snapshot used to be read live as well. Every change to anything in it then had the store
// read all of it again and send it whole to every open page: the largest cost against the free
// plan's allowance for reading, many times a day.

type Frame = FunctionReturnType<typeof api.world.frame>;

/** The frame and the settled matches, and when they were true (by this device's clock). */
interface WorldSnapshot {
  frame: Frame;
  settled: Match[];
  asOf: number;
  /** Which five minutes it was asked for (`bucketOf`); absent on what older builds kept. */
  bucket?: number;
}

/** The snapshot as the edge and the store hand it over: one put together whole, and what changed since. */
interface Body {
  generatedAt: number;
  frame: Frame;
  settled: Match[];
  changes?: WorldPart[];
}

/** Which five minutes the snapshot on screen is for; -1 until there is one. */
let shownBucket = -1;

/** The last snapshot that had a world in it. */
let lastReady: WorldSnapshot | undefined;

export const snapshotQuery = queryOptions({
  queryKey: ["world", "snapshot", storeName],
  queryFn: async (): Promise<WorldSnapshot> => {
    const bucket = bucketOf(Date.now());
    // A search engine drawing page after page takes the shared copy first: it is a plain file,
    // where each question to the edge is one of the day's allowance at Cloudflare.
    const snapshot =
      (isProgram() ? await fromCopy() : null) ??
      (await fromEdge(bucket)) ??
      (await fromCopy()) ??
      (await fromStore());
    // While the store is being reloaded it reads as empty; a world on screen stays there. It is
    // asked to go on: a load that got stuck is begun again (`sample.wake`).
    if (!snapshot.frame.ready) {
      wakeStore();
      return lastReady ?? snapshot;
    }
    shownBucket = bucket;
    lastReady = { ...snapshot, bucket };
    return lastReady;
  },
  staleTime: Infinity,
  gcTime: Infinity,
  retry: false,
  // Comparing a new snapshot with the one before, part by part, to keep the parts that did not
  // change took a noticeable moment on a phone (it is some megabytes), and kept nothing that
  // mattered: the screens read the world through one index, which is built anew either way.
  structuralSharing: false,
});

/** The snapshot kept at the edge, or null when the edge cannot give it. */
async function fromEdge(bucket: number): Promise<WorldSnapshot | null> {
  const response = await askEdge(`/data/world.json?b=${bucket}`);
  // A copy of the app built for another store (a preview, say) does not take this one's world.
  if (!response || response.headers.get("X-Store") !== siteUrl) return null;
  const body = await json<Body>(response);
  if (!body) return null;
  // How old the whole is was said by the edge's clock, which this device's need not agree with;
  // what changed since is as much newer as the store says.
  const age = Number(response.headers.get("X-Age")) || 0;
  const { at, ...world } = upToDate(body);
  return { ...world, asOf: Date.now() - age + (at - body.generatedAt) };
}

/** The world a snapshot tells of, with what changed since it was put together, and as of when. */
function upToDate({ generatedAt, frame, settled, changes = [] }: Body) {
  return {
    ...withChanges({ frame, settled }, changes),
    at: changes.at(-1)?.at ?? generatedAt,
  };
}

/**
 * The copy all of Cloudflare's locations share, as a plain file, for when the edge is not there:
 * reading it costs neither Cloudflare's allowance nor the store's. On a day whose allowance was
 * spent, every page opened had the store put the whole world together afresh instead, which then
 * spent the store's as well (8 to 12 December 2026). The allowance is back within a day, so a
 * copy up to a day old will do; what has happened around now comes live from the store anyway.
 */
async function fromCopy(): Promise<WorldSnapshot | null> {
  if (!siteUrl || !import.meta.env.PROD) return null;
  const response = await fetch(`${HISTORY_HOST}/${snapshotKey(siteUrl)}`, {
    signal: AbortSignal.timeout(TIMEOUT),
  }).catch(() => null);
  const body = await json<Body>(response);
  if (!body) return null;
  const { at, ...world } = upToDate(body);
  if (Date.now() - at > DAY) return null;
  tellLooking();
  return { ...world, asOf: Math.min(Date.now(), at) };
}

/** How often at most the app tells the store itself that someone is looking. */
const TELL_AGAIN = 4 * 60_000;

/** What programs that run pages call themselves (as the edge's `READER` in `functions/_edge.ts`). */
const PROGRAM = /bot|crawl|spider|slurp|preview|headless|lighthouse|inspectiontool/i;

/** A program that runs the app: a search engine drawing the page, a test. */
const isProgram = () => {
  const browser = globalThis.navigator;
  return !browser || browser.webdriver || PROGRAM.test(browser.userAgent);
};

let toldAt = -Infinity;

/**
 * Tell the store that a person is looking, which keeps the live sources at their quick pace
 * (`convex/viewers.ts`). The edge says so for everyone it answers; this is for when there is no
 * edge to ask (the development server, or a day whose allowance at Cloudflare is spent). A
 * beacon: nothing waits for it, and its answer is not read.
 */
function tellLooking() {
  if (!siteUrl || Date.now() - toldAt < TELL_AGAIN) return;
  // A program is nobody looking.
  if (isProgram()) return;
  toldAt = Date.now();
  try {
    navigator.sendBeacon?.(`${siteUrl}/here`);
  } catch {
    // A browser that refuses it only leaves the sources at their resting pace.
  }
}

/** The same, asked of the store itself, once: when there is no edge to ask. */
async function fromStore(): Promise<WorldSnapshot> {
  tellLooking();
  const asked = Date.now();
  // The snapshot the edge would have kept, put together by the store in parts (`convex/lib/world/snapshot.ts`):
  // real data is more than one query may read at once. A store being loaded says so (503), and
  // is then asked as below, which says it is not ready.
  if (siteUrl) {
    const response = await fetch(`${siteUrl}/world.json`, {
      signal: AbortSignal.timeout(TIMEOUT),
    }).catch(() => null);
    const body = await json<Body>(response);
    if (body) return { frame: body.frame, settled: body.settled, asOf: asked };
  }
  const backend = reader!;
  const frame = await backend.query(api.world.frame, { since: eventsSince(asked) });
  // Which matches count as settled depends on the world's clock, which only the sample has.
  const settled = frame.ready
    ? await backend.query(api.world.settled, { since: matchesSince(timeOf(frame.clock)) })
    : [];
  return { frame, settled: settled as Match[], asOf: asked };
}

type Clock = { pinned: string; since: number } | null;

/** What time it is in a world with this clock: the sample's pinned instant moved on, or now. */
function timeOf(clock: Clock): number {
  return clock ? Date.parse(clock.pinned) + (Date.now() - clock.since) : Date.now();
}

export const liveQuery = convexQuery(api.world.live, {});

/** Matches around now that are not being played, for the half hour `at` falls in. */
export function recentQuery(at: number) {
  return convexQuery(api.world.recent, recentWindow(at));
}

const TIMEOUT = 20_000;

/** What is kept in the browser for the next visit: the parts as they were, and when. */
interface Kept {
  snapshot: WorldSnapshot;
  live: Match[];
  liveAsOf: number;
  recent: Match[];
  recentAsOf: number;
}

/**
 * Draw from the last visit, if there was one lately. The parts of the world are put where the
 * screens look for them; the edge and the store then replace each as they answer.
 */
async function restore(client: QueryClient): Promise<WorldSnapshot | null> {
  // Never worth waiting long for: a slow disk is no better than the network.
  const kept = await Promise.race([
    readSnapshot<Kept>(storeName),
    new Promise<null>((done) => setTimeout(() => done(null), 250)),
  ]);
  if (!kept?.snapshot?.frame.ready) return null;
  setClock(kept.snapshot.frame.clock);
  lastReady = kept.snapshot;
  client.setQueryData(snapshotQuery.queryKey, kept.snapshot, { updatedAt: kept.snapshot.asOf });
  // The store is asked before this is read (see `load`), and may have answered already: what it
  // said is newer than anything kept.
  const live = liveQuery.queryKey;
  if (client.getQueryData(live) === undefined)
    client.setQueryData(live, kept.live, { updatedAt: kept.liveAsOf });
  const recent = recentQuery(nowMs()).queryKey;
  if (client.getQueryData(recent) === undefined)
    client.setQueryData(recent, kept.recent, { updatedAt: kept.recentAsOf });
  return kept.snapshot;
}

/** How long after a visit drawn from what was kept the snapshot of now is read in. */
const SETTLE = 1000;

let saving: ReturnType<typeof setTimeout> | undefined;

/** Keep the world as it is now for the next visit; a little after it last changed. */
export function keep(kept: Kept) {
  clearTimeout(saving);
  saving = setTimeout(() => void writeSnapshot(storeName, kept), 1500);
}

/**
 * Make sure the world is there before a screen is drawn.
 *
 * A visit that follows another draws from what the browser kept and does not wait at all. A
 * first visit asks for the snapshot and the live part at once.
 */
export function loadWorld(client: QueryClient): Promise<void> {
  // Once for the life of the page. Going from one page to another asks for nothing: the world
  // is already here and kept current. A load that failed may be tried again.
  loaded ??= load(client).catch((error: unknown) => {
    loaded = undefined;
    throw error;
  });
  return loaded;
}

let loaded: Promise<void> | undefined;

/** How long after one wake the store is asked again at the soonest. */
const WAKE_AGAIN = 30_000;

let wokeAt = -Infinity;

/**
 * Ask the store to load the sample or keep it moving, or to begin again a load that got stuck.
 * Nothing waits for the answer. A store on real data that stands is not asked: there the call
 * does nothing, and every call counts against the plan. Asked on every visit, a scraper loading
 * a page a second made it a third of all the store's calls (8 December 2026).
 */
function wakeStore(now = false) {
  if (!reader || (!now && Date.now() - wokeAt < WAKE_AGAIN)) return;
  wokeAt = Date.now();
  void reader.mutation(api.sample.wake, {}).catch(() => undefined);
}

async function load(client: QueryClient): Promise<void> {
  if (!reader) {
    await client.ensureQueryData(worldQuery);
    return;
  }
  followBuckets(client);
  // What is being played, and the matches around now, are asked for first, before anything is
  // waited for: every visit needs them, and the connection is open by now (see early.ts). The
  // matches around now are asked for now as this device tells it, which is the world's time on
  // real data; waiting for the snapshot to say so cost a round trip to the store. A store
  // holding the sample has its own time, and is asked again below for that.
  const live = client.prefetchQuery(liveQuery);
  const recent = client.prefetchQuery(recentQuery(Date.now()));
  const kept = await restore(client);
  if (kept) {
    // What was kept says whose world it is. A store that has gone over to the sample since is
    // woken by the screens (`useSamplePlayer`) once a snapshot says so, and one whose load got
    // stuck by the next reading of the snapshot: at the latest when the next five minutes begin.
    if (pinned()) wakeStore();
    // What was kept is drawn at once. If it is the snapshot of these five minutes, it is the
    // one the edge would give again: it is not read twice. Otherwise the snapshot of now
    // follows, a moment after the page stands: reading it in (some megabytes) and drawing every
    // screen again with it took as long as drawing the first page did, and made it wait.
    const now = bucketOf(Date.now());
    if (kept.bucket === now) shownBucket = now;
    else
      setTimeout(
        () => void client.fetchQuery({ ...snapshotQuery, staleTime: 0 }).catch(() => undefined),
        SETTLE,
      );
    return;
  }

  const ready = (async () => {
    let [snapshot] = await Promise.all([client.fetchQuery(snapshotQuery), live, recent]);
    // A store that is being loaded for the first time, or afresh, takes a few seconds. While it
    // reads as empty it is asked to go on (`snapshotQuery`).
    while (!snapshot.frame.ready) {
      await new Promise((done) => setTimeout(done, 400));
      snapshot = await client.fetchQuery({ ...snapshotQuery, staleTime: 0 });
    }
    // A sample is set going once it stands: a wake while it was being loaded did not do that.
    if (snapshot.frame.clock) wakeStore(true);
    // The clock is set here, and not by whichever page first reads the world: a page that
    // reads none of it (the settings) would otherwise tell the sample's time on real data.
    setClock(snapshot.frame.clock);
    await Promise.all([
      client.ensureQueryData(liveQuery),
      client.prefetchQuery(recentQuery(nowMs())),
    ]);
  })();
  // A backend that cannot be reached would otherwise keep the page waiting for ever.
  const late = new Promise<never>((_, fail) =>
    setTimeout(() => fail(new Error("The backend did not answer in time.")), TIMEOUT),
  );
  await Promise.race([ready, late]);
}

let following = false;

/**
 * Ask for the next snapshot when the five minutes are up, a moment after (a different moment on
 * every device, so that they do not all ask at once), and only while the page is in view: a page
 * in the background asks nothing, and catches up the moment it is looked at again.
 */
function followBuckets(client: QueryClient) {
  if (following) return;
  following = true;
  const check = () => {
    if (document.hidden || shownBucket < 0 || bucketOf(Date.now()) === shownBucket) return;
    void client.refetchQueries({ queryKey: snapshotQuery.queryKey }, { cancelRefetch: false });
  };
  const next = () => {
    const wait = nextBucketAt(Date.now()) - Date.now() + Math.random() * 20_000;
    setTimeout(() => {
      check();
      next();
    }, wait);
  };
  next();
  document.addEventListener("visibilitychange", check);
  window.addEventListener("focus", check);
  window.addEventListener("online", check);
}
