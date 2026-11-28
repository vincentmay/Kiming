import {
  Atlas,
  type Follow,
  type Mark,
  type Match,
  type World,
  hides,
  openAt,
} from "@bearing/domain";
import { SAMPLE_FOLLOWS, SAMPLE_NOW } from "@bearing/domain/sample/follows";
import { convexQuery } from "@convex-dev/react-query";
import { type QueryClient, queryOptions, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { api } from "../../convex/_generated/api";
import { useAccountFollows, useAccountMarks, useMarkWriter, useToggleFollow } from "./account";
import { reader, storeName } from "./backend";
import { type Snapshot, readSnapshot, writeSnapshot } from "./snapshot";
import { isFollowing, useFollows } from "./follows";
import { causesOf, rawOf, reveal, same, useDeviceMarks, veilAtlas } from "./later";

/**
 * The world every screen reads. It comes through TanStack Query from one of two places: the
 * sample world built in the browser, or Bearing's own store in Convex, which pushes every change
 * as it happens. The screens cannot tell which.
 */
export const worldQuery = queryOptions({
  queryKey: ["world", "sample"],
  queryFn: async (): Promise<World> => {
    // In development, ?world=slow and ?world=fail show the waiting and the failed state.
    const mode = import.meta.env.DEV ? new URLSearchParams(location.search).get("world") : null;
    if (mode === "slow") await new Promise((done) => setTimeout(done, 6000));
    if (mode === "fail") throw new Error("The sample world was asked to fail.");
    // The sample is a good part of a megabyte of names and games; only this path needs it.
    const { buildSampleWorld } = await import("@bearing/domain/sample");
    return buildSampleWorld();
  },
  staleTime: Infinity,
  retry: false,
});

const DAY = 24 * 60 * 60 * 1000;
/**
 * The events read at once: those that ended within these weeks, or have not. Older ones are
 * kept in the store for good, and read by the page that shows one.
 */
const EVENTS = 60 * DAY;
/** The same request all day long, so that the browser's copy and the store's answer agree. */
const frameQuery = convexQuery(api.world.frame, {
  since: new Date(Math.floor(Date.now() / DAY) * DAY - EVENTS).toISOString().slice(0, 10),
});
/** How far back the settled matches reach. */
const WINDOW = 45 * DAY;

/** Matches from the start of the day, some weeks before `now`: the same request all day long. */
function settledQuery(now: number) {
  return convexQuery(api.world.settled, { since: Math.floor(now / DAY) * DAY - WINDOW });
}

type Clock = { pinned: string; since: number } | null;

/** What time it is in a world with this clock: the sample's pinned instant moved on, or now. */
function timeOf(clock: Clock): number {
  return clock ? Date.parse(clock.pinned) + (Date.now() - clock.since) : Date.now();
}
const liveQuery = convexQuery(api.world.live, {});

const TIMEOUT = 20_000;

type Frame = Awaited<ReturnType<NonNullable<(typeof frameQuery)["queryFn"]>>>;
type Kept = Snapshot<Frame, Match>;

/**
 * Draw from the last visit, if there was one lately. The three parts of the world are put
 * where the screens look for them; the store then replaces each as it answers.
 */
async function restore(client: QueryClient): Promise<boolean> {
  // Never worth waiting long for: a slow disk is no better than the network.
  const kept = await Promise.race([
    readSnapshot<Frame, Match>(storeName),
    new Promise<null>((done) => setTimeout(() => done(null), 250)),
  ]);
  if (!kept?.frame.ready) return false;
  setClock(kept.frame.clock);
  client.setQueryData(frameQuery.queryKey, kept.frame);
  client.setQueryData(settledQuery(timeOf(kept.frame.clock)).queryKey, kept.settled);
  client.setQueryData(liveQuery.queryKey, kept.live);
  return true;
}

let saving: ReturnType<typeof setTimeout> | undefined;

/** Keep the world as it is now for the next visit; a little after it last changed. */
function keep(snapshot: Kept) {
  clearTimeout(saving);
  saving = setTimeout(() => void writeSnapshot(storeName, snapshot), 1500);
}

/**
 * Make sure the world is there before a screen is drawn.
 *
 * A visit that follows another draws from what the browser kept and does not wait at all. A
 * first visit asks for all three parts of the world at once: one trip to the store, where
 * there used to be four in a row.
 */
export function loadWorld(client: QueryClient): Promise<void> {
  // Once for the life of the page. Going from one page to another asks for nothing: the world
  // is already here and the store keeps it current. A load that failed may be tried again.
  loaded ??= load(client).catch((error: unknown) => {
    loaded = undefined;
    throw error;
  });
  return loaded;
}

let loaded: Promise<void> | undefined;

async function load(client: QueryClient): Promise<void> {
  if (!reader) {
    await client.ensureQueryData(worldQuery);
    return;
  }
  const backend = reader;
  // The sample is loaded into the store, and kept moving, by asking for it. Nothing waits for
  // the answer: on real data it does nothing.
  void backend.mutation(api.sample.wake, {}).catch(() => undefined);
  if (await restore(client)) return;

  const ready = (async () => {
    // Which matches count as settled depends on the world's clock, which only the sample has.
    // Real time is the guess, and on real data the guess is right.
    const guess = settledQuery(Date.now());
    let [frame] = await Promise.all([
      client.ensureQueryData(frameQuery),
      client.prefetchQuery(guess),
      client.prefetchQuery(liveQuery),
    ]);
    // A store that is being loaded for the first time, or afresh, takes a few seconds.
    while (!frame.ready) {
      await new Promise((done) => setTimeout(done, 400));
      frame = await client.fetchQuery({ ...frameQuery, staleTime: 0 });
    }
    // The clock is set here, and not by whichever page first reads the world: a page that
    // reads none of it (the settings) would otherwise tell the sample's time on real data.
    setClock(frame.clock);
    await Promise.all([
      client.ensureQueryData(settledQuery(timeOf(frame.clock))),
      client.ensureQueryData(liveQuery),
    ]);
  })();
  // A backend that cannot be reached would otherwise keep the page waiting for ever.
  const late = new Promise<never>((_, fail) =>
    setTimeout(() => fail(new Error("The backend did not answer in time.")), TIMEOUT),
  );
  await Promise.race([ready, late]);
}

function useLocalWorld(): World {
  return useSuspenseQuery(worldQuery).data;
}

function useStoredWorld(): World {
  const frame = useSuspenseQuery(frameQuery).data;
  const settled = useSuspenseQuery(settledQuery(timeOf(frame.clock))).data;
  const live = useSuspenseQuery(liveQuery).data;
  useEffect(() => {
    if (frame.ready) keep({ frame, settled, live });
  }, [frame, settled, live]);
  return useMemo(() => {
    const { clock, ready: _ready, ...rest } = frame;
    setClock(clock);
    // A game nothing is known about is not offered: on real data Trackmania has no source.
    // A game whose last event has aged out of the store still has its teams, and they have
    // pages and turn up in search, so it stays known for as long as anything belongs to it.
    const played = new Set([
      ...rest.tournaments.map((t) => t.discipline),
      ...rest.competitors.map((c) => c.discipline),
    ]);
    return {
      ...rest,
      disciplines: rest.disciplines.filter((d) => played.has(d.id)),
      now: clock ? clock.pinned : new Date().toISOString(),
      matches: [...settled, ...live],
      // The sample comes with a few follows so that a first look shows a personal page.
      follows: clock ? SAMPLE_FOLLOWS : [],
    };
  }, [frame, settled, live]);
}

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
      competitors: [...new Set(competitors)].filter((id) => !atlas.competitor(id)).sort(),
      organizations: [...new Set(organizations)].sort(),
    }),
    [atlas, tournaments, competitors, organizations],
  );
  const on =
    !!reader &&
    wanted.tournaments.length + wanted.competitors.length + wanted.organizations.length > 0;
  const { data, isPending } = useQuery({
    ...convexQuery(api.world.archive, wanted),
    enabled: on,
  });
  const merged = useMemo(() => {
    if (!on || !data) return atlas;
    return withRead(atlas, data);
  }, [atlas, data, on]);
  return { atlas: useVeiled(merged), loading: on && isPending };
}

const NONE: string[] = [];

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
 * The same world with the teams, players and events whose names match what was typed, from
 * the whole store: the screens have only the last few weeks at hand. Asked once typing has
 * paused.
 */
export function useFound(atlas: Atlas, typed: string): Atlas {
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
  return useMemo(() => (on && data ? withRead(atlas, data) : atlas), [atlas, data, on]);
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

/** What the viewer follows: their account's list when signed in, this device's otherwise. */
function useMine(world: World): Follow[] {
  const device = useFollows(world.follows);
  return useAccountFollows() ?? device;
}

/** What the viewer keeps to watch later: their account's marks when signed in, this device's otherwise. */
export function useMarks(): Mark[] {
  const device = useDeviceMarks();
  return useAccountMarks() ?? device;
}

/**
 * The world as the viewer sees it: with the results they keep to watch later taken out, and
 * everything those results decided. Whatever is read into the world later goes through here
 * again, so that nothing comes back by another way.
 */
export function useVeiled(raw: Atlas): Atlas {
  const marks = useMarks();
  return useMemo(() => veilAtlas(raw, marks), [raw, marks]);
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
 * Keep a match, or a team, a player or an event, to watch later; and let it go once watched.
 * A match is "on" while anything keeps its result back; a team, player or event while it is
 * marked itself. Letting a match go shows it however it was kept back; letting a team or event
 * go shows everything it kept.
 */
export function useWatchLater(
  kind: Mark["kind"],
  id: string,
  /** The world the page reads, where it has read more into it than the screens have. */
  seen?: Atlas,
): [boolean, () => void] {
  const base = useAtlas();
  const atlas = seen ?? base;
  const marks = useMarks();
  const writer = useMarkWriter();
  const raw = rawOf(atlas);
  const causes = causesOf(atlas);
  const on = kind === "match" ? causes.has(id) : marks.some((m) => same(m, { kind, id }));
  const toggle = () => {
    const since = new Date(nowMs()).toISOString();
    if (kind === "match") {
      if (!on) {
        writer.set({ kind, id, since });
        return;
      }
      reveal([id, ...[...causes].flatMap(([shown, by]) => (by.includes(id) ? [shown] : []))]);
      const rest = marks.filter((m) => !same(m, { kind, id }));
      const match = raw.match(id);
      // Kept back through its team or its event, or by an earlier match it follows from: it is
      // noted as watched; kept back by itself, it is simply let go.
      const still = !!match && (hides(rest, match) || (causes.get(id) ?? []).some((c) => c !== id));
      if (still) writer.set({ kind, id, since, watched: true });
      else writer.remove(kind, id);
      return;
    }
    if (!on) {
      writer.set({ kind, id, since, open: openAt(raw.world.matches, { kind, id }, since) });
      return;
    }
    reveal(causes.keys());
    writer.remove(kind, id);
    // The matches noted as watched because this kept them back need no note any more.
    const rest = marks.filter((m) => !same(m, { kind, id }));
    for (const m of rest) {
      if (m.kind !== "match" || !m.watched) continue;
      const match = raw.match(m.id);
      const others = rest.filter((x) => x !== m);
      if (match && !hides(others, match)) writer.remove("match", m.id);
    }
  };
  return [on, toggle];
}

export function useFollow(f: Follow): [boolean, () => void] {
  const world = useWorld();
  const follows = useMine(world);
  const toggle = useToggleFollow();
  return [isFollowing(follows, f), () => toggle(f)];
}

// ---- Clock ----
// Sample data is pinned to a fixed instant, and the clock moves on from there in real time so
// that countdowns tick naturally. Real data lives in real time.

let clock: { pinned: number; since: number } | null = {
  pinned: Date.parse(SAMPLE_NOW),
  since: Date.now(),
};
const listeners = new Set<() => void>();
let current = nowMs();
let timer: ReturnType<typeof setInterval> | undefined;

function setClock(next: { pinned: string; since: number } | null) {
  clock = next ? { pinned: Date.parse(next.pinned), since: next.since } : null;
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

/** Typical length of a series, for telling which matches may overlap. */
export function estimatedMinutes(match: Match, discipline: string): number {
  if (discipline === "chess") return 300;
  if (discipline === "trackmania") return 30;
  const perGame = discipline === "lol" ? 40 : discipline === "rocket-league" ? 12 : 55;
  const games = Math.ceil(match.bestOf / 2) + Math.floor(match.bestOf / 4);
  return Math.max(60, perGame * games + 15 * (games - 1));
}
