import { Atlas, type Follow, type Mark, type Match, type World } from "@bearing/domain";
import { SAMPLE_NOW } from "@bearing/domain/sample/follows";
import { HISTORY_HOST } from "@bearing/domain/chess-history";
import {
  DAY,
  type Seen,
  SLOT,
  bucketOf,
  eventsSince,
  matchesSince,
  mergeMatches,
  nextBucketAt,
  recentWindow,
  snapshotKey,
  stillShown,
  type WorldPart,
  withChanges,
} from "@bearing/domain/freshness";
import { convexQuery } from "@convex-dev/react-query";
import {
  type QueryClient,
  keepPreviousData,
  queryOptions,
  useQueries,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { api } from "../../convex/_generated/api";
import {
  useAccountFollows,
  useAccountMarks,
  useMarkWriter,
  useToggleFollow,
} from "~/viewer/account";
import { noteFollow } from "~/viewer/invite";
import { inParts, reader, siteUrl, storeName } from "./backend";
import { askEdge, json } from "./edge";
import { readSnapshot, writeSnapshot } from "./snapshot";
import { isFollowing, useFollows } from "~/viewer/follows";
import { rawOf, reveal, useDeviceMarks, veilAtlas } from "~/viewer/hidden-scores";
import { usePrefs } from "~/viewer/prefs";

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

const snapshotQuery = queryOptions({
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
  // The snapshot the edge would have kept, put together by the store in parts (`convex/edge.ts`):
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

const liveQuery = convexQuery(api.world.live, {});

/** Matches around now that are not being played, for the half hour `at` falls in. */
function recentQuery(at: number) {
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
function keep(kept: Kept) {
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

function useLocalWorld(): World {
  return useSuspenseQuery(worldQuery).data;
}

/** Matches that were being played at the last reading and are not now, as last seen. */
type Lingering = (Seen<Match> & { left: number })[];

function useStoredWorld(): World {
  const snapshot = useSuspenseQuery(snapshotQuery).data;
  const live = useSuspenseQuery(liveQuery);
  const recent = useQuery({
    ...recentQuery(useSlot()),
    placeholderData: keepPreviousData,
    // The window moves every half hour; the one before is let go soon after.
    gcTime: 60_000,
  });
  const recentMatches = (recent.data ?? NO_MATCHES) as Match[];

  // A match that leaves the live part is shown as it was last seen until a newer reading says
  // what became of it: it never drops out of the screens in between.
  const lingering = useRef<{ before?: { matches: Match[]; asOf: number }; kept: Lingering }>({
    kept: [],
  });
  const left = useMemo(() => {
    const was = lingering.current;
    if (was.before?.matches === live.data) return was.kept;
    const now = { matches: live.data, asOf: live.dataUpdatedAt };
    was.kept = stillShown(was.kept, was.before, now, Date.now());
    was.before = now;
    return was.kept;
  }, [live.data, live.dataUpdatedAt]);

  const matches = useMemo(
    () =>
      mergeMatches([
        { matches: snapshot.settled, asOf: snapshot.asOf },
        ...left.map((k) => ({ matches: [k.match], asOf: k.asOf })),
        { matches: recentMatches, asOf: recent.isPlaceholderData ? 0 : recent.dataUpdatedAt },
        { matches: live.data, asOf: live.dataUpdatedAt },
      ]),
    [
      snapshot,
      left,
      recentMatches,
      recent.isPlaceholderData,
      recent.dataUpdatedAt,
      live.data,
      live.dataUpdatedAt,
    ],
  );

  useEffect(() => {
    if (!snapshot.frame.ready) return;
    keep({
      snapshot,
      live: live.data,
      liveAsOf: live.dataUpdatedAt,
      recent: recentMatches,
      recentAsOf: recent.dataUpdatedAt,
    });
  }, [snapshot, live.data, live.dataUpdatedAt, recentMatches, recent.dataUpdatedAt]);

  return useMemo(() => {
    const { clock, ready: _ready, ...rest } = snapshot.frame;
    setClock(clock);
    // A game nothing is known about is not offered. A game between seasons has no event in the
    // weeks read at once, but the store still has its teams, their history and their search
    // results, so the store says which games it knows (`known`). Every game stays drawable:
    // a search can bring up a team of any game.
    const { known, ...kept } = rest as typeof rest & { known?: string[] };
    const played = new Set([
      ...(known ?? []),
      ...kept.tournaments.map((t) => t.discipline),
      ...kept.competitors.map((c) => c.discipline),
    ]);
    // A match is drawn inside its event's stage. One whose event does not list that stage (an
    // event a source has since laid out anew) has nowhere to be drawn, and is left out rather
    // than break every page that lists it.
    const stages = new Set(kept.tournaments.flatMap((t) => t.stages.map((s) => `${t.id} ${s.id}`)));
    const placed = matches.filter((m) => stages.has(`${m.tournamentId} ${m.stageId}`));
    return {
      ...kept,
      allDisciplines: kept.disciplines,
      disciplines: kept.disciplines.filter((d) => played.has(d.id)),
      now: clock ? clock.pinned : new Date().toISOString(),
      matches: placed.length === matches.length ? matches : placed,
      // Nobody starts out following anything: a first look shows the welcome, which asks.
      follows: [],
    };
  }, [snapshot, matches]);
}

const NO_MATCHES: Match[] = [];

export const useWorld: () => World = reader ? useStoredWorld : useLocalWorld;

/**
 * The same world with older events, teams and players read in. A screen reads the last few
 * weeks at once; a page about something from before then asks for it here, by name.
 */
export function useArchived(
  seen: Atlas,
  tournaments: string[],
  competitors: string[],
  /** Organisations whose teams are all wanted, whether the screens have them or not. */
  organizations: string[] = NONE,
): { atlas: Atlas; loading: boolean } {
  // Read into the whole world, and the viewer's marks laid over it again.
  const atlas = rawOf(seen);
  const wanted = useMemo(
    () => ({
      tournaments: [...new Set(tournaments)].filter((id) => !atlas.tournament(id)).sort(),
      // In the order asked, so that a list that grows at its end keeps its first parts.
      competitors: [...new Set(competitors)].filter((id) => !atlas.competitor(id)),
      organizations: [...new Set(organizations)].sort(),
    }),
    [atlas, tournaments, competitors, organizations],
  );
  const on =
    !!reader &&
    wanted.tournaments.length + wanted.competitors.length + wanted.organizations.length > 0;
  // The teams and players in parts: one read takes ARCHIVE_IDS of them (with their stints), the
  // events and organisations go with the first.
  const parts = useMemo(() => {
    const teams = inParts(wanted.competitors, ARCHIVE_IDS);
    return (teams.length ? teams : [[]]).map((competitors, i) => ({
      tournaments: i ? NONE : wanted.tournaments,
      competitors,
      organizations: i ? NONE : wanted.organizations,
    }));
  }, [wanted]);
  const { data, isPending } = useQueries({
    queries: parts.map((part) => ({ ...convexQuery(api.world.archive, part), enabled: on })),
    combine: allArchived,
  });
  const merged = useMemo(() => {
    if (!on || !data) return atlas;
    return withRead(atlas, data);
  }, [atlas, data, on]);
  return { atlas: useVeiled(merged), loading: on && isPending };
}

/** Teams and players one read of `world.archive` is asked for (it takes 200, stints and all). */
const ARCHIVE_IDS = 50;

type Archived = FunctionReturnType<typeof api.world.archive>;

/**
 * The parts' answers as one, as far as they have come: a part still on its way adds nothing yet,
 * so that what was shown stays while a longer list is read. A team or player that two parts
 * read is kept once.
 */
function allArchived(results: { data?: Archived; isPending: boolean }[]): {
  data: Archived | undefined;
  isPending: boolean;
} {
  const isPending = results.some((r) => r.isPending);
  const answered = results.flatMap((r) => (r.data ? [r.data] : []));
  if (!answered.length) return { data: undefined, isPending };
  const once = <T extends { id: string }>(list: T[]) => [
    ...new Map(list.map((x) => [x.id, x])).values(),
  ];
  return {
    data: {
      tournaments: once(answered.flatMap((d) => d.tournaments)),
      competitors: once(answered.flatMap((d) => d.competitors)),
      stints: once(answered.flatMap((d) => d.stints ?? [])),
    },
    isPending,
  };
}

const NONE: string[] = [];

const bare = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Finds an event by the name a source gives it, in the whole store: asked only when called. */
export function useEventNamed(): (name: string, game: string) => Promise<string | undefined> {
  const client = useQueryClient();
  return async (name, game) => {
    if (!reader) return undefined;
    try {
      const { tournaments } = await client.fetchQuery(
        convexQuery(api.world.search, { text: name.toLowerCase() }),
      );
      const is = bare(name);
      return tournaments.find(
        (t) => t.discipline === game && (bare(t.name) === is || bare(t.short) === is),
      )?.id;
    } catch {
      return undefined;
    }
  };
}

/** The world with what was read by name put in: whatever of it the world does not have yet. */
function withRead(
  atlas: Atlas,
  read: {
    tournaments: World["tournaments"];
    competitors: unknown[];
    stints?: World["stints"];
  },
): Atlas {
  const events = read.tournaments.filter((t) => !atlas.tournament(t.id));
  const people = (read.competitors as World["competitors"]).filter((c) => !atlas.competitor(c.id));
  const had = new Set(atlas.world.stints.map((s) => s.id));
  const stints = (read.stints ?? []).filter((s) => !had.has(s.id));
  if (!events.length && !people.length && !stints.length) return atlas;
  return new Atlas({
    ...atlas.world,
    tournaments: [...atlas.world.tournaments, ...events],
    competitors: [...atlas.world.competitors, ...people],
    stints: [...atlas.world.stints, ...stints],
  });
}

/**
 * Chess players of note as search found them: the other names they go by ("Bobby Fischer",
 * "Michail Tal") and how well known they are, by player id. Kept for the visit.
 */
export interface Notable {
  aka: string[];
  fame: number;
  born?: number;
  died?: number;
}
const notable = new Map<string, Notable>();
export function notableOf(id: string): Notable | undefined {
  return notable.get(id);
}

/**
 * The same world with the teams, players and events whose names match what was typed, from
 * the whole store: the screens have only the last few weeks at hand. Asked once typing has
 * paused.
 */
export function useFound(seen: Atlas, typed: string): Atlas {
  // Read into the whole world, and the viewer's marks laid over what was found as well.
  const atlas = rawOf(seen);
  const [term, setTerm] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setTerm(typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed]);
  const on = !!reader && term.length >= 2;
  const { data } = useQuery({
    ...convexQuery(api.world.search, { text: term.toLowerCase() }),
    enabled: on,
  });
  const read = useMemo(() => {
    for (const { id, ...p } of data?.people ?? []) notable.set(id, p);
    return on && data ? withRead(atlas, data) : atlas;
  }, [atlas, data, on]);
  return useVeiled(read);
}

/**
 * The same world with some of its matches whole. A list carries a match without the inside
 * of its games; a page about one match, or about one team's games, asks for those here. Until
 * they arrive the page stands on what the list has, and nothing waits.
 */
export function useDetailed(seen: Atlas, ids: string[]): { atlas: Atlas; loading: boolean } {
  // A match read whole is whole: the viewer's marks are laid over it again.
  const atlas = rawOf(seen);
  const wanted = useMemo(() => [...new Set(ids)].sort().slice(0, 200), [ids]);
  const on = !!reader && wanted.length > 0;
  const { data, isPending } = useQuery({
    ...convexQuery(api.world.detail, { ids: wanted }),
    enabled: on,
  });
  const detailed = useMemo(() => {
    if (!data?.length) return atlas;
    const whole = new Map(data.map((m) => [m.id, m as Match]));
    const had = new Set(atlas.world.matches.map((m) => m.id));
    return new Atlas({
      ...atlas.world,
      matches: [
        ...atlas.world.matches.map((m) => whole.get(m.id) ?? m),
        // A match from before the weeks a list reaches back is known only by being asked for.
        ...[...whole.values()].filter((m) => !had.has(m.id)),
      ],
    });
  }, [atlas, data]);
  return { atlas: useVeiled(detailed), loading: on && isPending };
}

/** How many matches one read of `listed` asks for, and how many an event page reads at most. */
const LISTED = 500;
const LISTED_MOST = 4000;

/**
 * Matches by name as a list needs them, the inside of their games left out: the matches of an
 * event the screens do not have at hand. An open of hundreds of games is read in a few parts,
 * each kept apart, so that a change to one game asks for its part alone again.
 */
export function useListed(seen: Atlas, ids: string[]): { atlas: Atlas; loading: boolean } {
  const atlas = rawOf(seen);
  const parts = useMemo(() => {
    const wanted = [...new Set(ids)].sort().slice(0, LISTED_MOST);
    return Array.from({ length: Math.ceil(wanted.length / LISTED) }, (_, i) =>
      wanted.slice(i * LISTED, (i + 1) * LISTED),
    );
  }, [ids]);
  const answers = useQueries({
    queries: parts.map((part) => ({
      ...convexQuery(api.world.listed, { ids: part }),
      enabled: !!reader,
    })),
  });
  // What changes when a part arrives: the list of answers itself is new every render.
  const stamp = answers.map((a) => a.dataUpdatedAt).join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `stamp` stands for the parts' data
  const listed = useMemo(() => {
    const found = answers.flatMap((a) => a.data ?? []);
    if (!found.length) return atlas;
    const whole = new Map(found.map((m) => [m.id, m as Match]));
    const had = new Set(atlas.world.matches.map((m) => m.id));
    return new Atlas({
      ...atlas.world,
      matches: [
        ...atlas.world.matches.map((m) => whole.get(m.id) ?? m),
        ...[...whole.values()].filter((m) => !had.has(m.id)),
      ],
    });
  }, [atlas, stamp]);
  const loading = !!reader && answers.some((a) => a.isPending);
  return { atlas: useVeiled(listed), loading };
}

/** What the viewer follows: their account's list when signed in, this device's otherwise. */
function useMine(world: World): Follow[] {
  const device = useFollows(world.follows);
  return useAccountFollows() ?? device;
}

/**
 * The viewer's marks on matches: those revealed, and any still kept from "Watch later". Their
 * account's when signed in, this device's otherwise.
 */
export function useMarks(): Mark[] {
  const device = useDeviceMarks();
  return useAccountMarks() ?? device;
}

/**
 * The world as the viewer sees it: with the scores they hide taken out (all, or those of what
 * they follow, except the matches they revealed), and everything those results decided.
 * Whatever is read into the world later goes through here again, so that nothing comes back by
 * another way.
 */
export function useVeiled(raw: Atlas): Atlas {
  const marks = useMarks();
  const { scores, teams, named } = usePrefs();
  return useMemo(
    () => veilAtlas(raw, marks, scores, teams, named),
    [raw, marks, scores, teams, named],
  );
}

/**
 * The indexed world, with the viewer's own follows and marks applied, and what they follow
 * read in where the screens do not have it at hand: a team between its events, a player who has
 * left one, an event long over, every team of a followed organisation.
 */
export function useAtlas(): Atlas {
  const world = useWorld();
  const follows = useMine(world);
  const seen = useVeiled(useMemo(() => new Atlas({ ...world, follows }), [world, follows]));
  const named = useMemo(() => {
    const of = (...kinds: Follow["kind"][]) =>
      follows.filter((f) => kinds.includes(f.kind)).map((f) => f.id);
    return { events: of("tournament"), people: of("team", "player"), orgs: of("organization") };
  }, [follows]);
  return useArchived(seen, named.events, named.people, named.orgs).atlas;
}

/**
 * Below the most an account keeps (`convex/watchLater.ts`, 500): past it, the match revealed
 * longest ago is let go to make room. Its result hides again only if it is ever looked at again.
 */
const ROOM = 480;

/**
 * Reveal one match's hidden score: it is marked as watched, and shows as it is from then on, on
 * this device or, signed in, on every device. It names its sides with it (`veil`); how the
 * matches that led to it ended stays hidden until it is asked for.
 * Several at once are a whole event's, shown at one press. The names alone are `nameSides`.
 */
export function useReveal(): (which: string | string[]) => void {
  const marks = useMarks();
  const writer = useMarkWriter();
  return (which) => {
    const fresh = [which].flat();
    reveal(fresh);
    if (marks.length + fresh.length > ROOM) {
      const oldest = marks
        .filter((m) => m.kind === "match" && m.watched && !fresh.includes(m.id))
        .sort((a, b) => a.since.localeCompare(b.since))
        .slice(0, marks.length + fresh.length - ROOM);
      if (oldest.length)
        writer.remove(
          "match",
          oldest.map((m) => m.id),
        );
    }
    const since = new Date(nowMs()).toISOString();
    writer.set(fresh.map((id) => ({ kind: "match", id, since, watched: true })));
  };
}

/** Results shown again, hidden once more: the way back from `useReveal`. */
export function useHideAgain(): (ids: string[]) => void {
  const writer = useMarkWriter();
  return (ids) => writer.remove("match", ids);
}

export function useFollow(f: Follow): [boolean, () => void] {
  const world = useWorld();
  const device = useFollows(world.follows);
  const account = useAccountFollows();
  const follows = account ?? device;
  const toggle = useToggleFollow();
  const on = isFollowing(follows, f);
  return [
    on,
    () => {
      toggle(f);
      // A follow is a moment an account can be worth something (`invite.ts`). Signed in, the
      // offer of alerts comes with a team, a player or an event, not with a game: that sends none.
      if (!on && (account === null || f.kind !== "discipline"))
        noteFollow(follows.length + 1, account !== null);
    },
  ];
}

// ---- Clock ----
// Sample data is pinned to a fixed instant, and the clock moves on from there in real time so
// that countdowns tick naturally. Real data lives in real time.

// With a store the world lives in real time until the store says otherwise (a store holding the
// sample has a clock of its own, `frame.clock`). Starting on the sample's instant there drew the
// first second of every page some two weeks in the past: "Starts in 14 days" for a match that
// begins in eight hours.
let clock: { pinned: number; since: number } | null = reader
  ? null
  : { pinned: Date.parse(SAMPLE_NOW), since: Date.now() };
const listeners = new Set<() => void>();
let current = nowMs();
let timer: ReturnType<typeof setInterval> | undefined;

function setClock(next: { pinned: string; since: number } | null) {
  const was = clock;
  clock = next ? { pinned: Date.parse(next.pinned), since: next.since } : null;
  if (was?.pinned === clock?.pinned && was?.since === clock?.since) return;
  // What is drawn from now on reads the new time at once; what was drawn already is drawn
  // again straight after (not here: this runs while a page is being drawn).
  current = nowMs();
  setTimeout(tick, 0);
}

/** Whether the world is the sample, pinned to its instant, and not real time. */
export function pinned(): boolean {
  return clock !== null;
}

/** The current instant of the world, without subscribing to it. */
export function nowMs(): number {
  return clock ? clock.pinned + (Date.now() - clock.since) : Date.now();
}

function tick() {
  current = nowMs();
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!timer) timer = setInterval(tick, 1000);
  return () => {
    listeners.delete(listener);
    if (!listeners.size && timer) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

/** Current instant, ticking every second. */
export function useNow(): number {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => current,
  );
}

/** Current instant rounded to the minute, for views that shouldn't re-render every second. */
export function useMinute(): number {
  const now = useNow();
  return Math.floor(now / 60_000) * 60_000;
}

/**
 * The start of the half hour the world's clock is in (`SLOT`), for views that ask the store
 * about the time around now: the question stays the same for half an hour.
 */
function useSlot(): number {
  return useSyncExternalStore(subscribeSlot, slotNow, slotNow);
}

function slotNow(): number {
  return Math.floor(nowMs() / SLOT) * SLOT;
}

function subscribeSlot(listener: () => void) {
  // Looked at twice a minute; React draws again only when the half hour has moved on.
  const timer = setInterval(listener, 30_000);
  return () => clearInterval(timer);
}

/** Typical length of a series, for telling which matches may overlap. */
export function estimatedMinutes(match: Match, discipline: string): number {
  if (discipline === "chess") return 300;
  if (discipline === "trackmania") return 30;
  const perGame =
    discipline === "lol"
      ? 40
      : discipline === "rocket-league"
        ? 12
        : discipline === "dota2"
          ? 45
          : 55;
  const games = Math.ceil(match.bestOf / 2) + Math.floor(match.bestOf / 4);
  return Math.max(60, perGame * games + 15 * (games - 1));
}
