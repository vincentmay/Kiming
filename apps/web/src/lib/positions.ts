import {
  type BlockHeader,
  type HeaderBlock,
  type HistoryManifest,
  type HistorySource,
  type RoundFile,
  blockOf,
  historyKeys,
  historyRoot,
} from "@bearing/domain/chess-history";
import {
  type ColdShard,
  type PositionsManifest,
  SLOTS,
  type Self,
  type WarmEntry,
  type WarmShard,
  blocksDigest,
  dayOrdinal,
  findCold,
  findWarm,
  gameKeys,
  lastKnownPly,
  positionsKeys,
  splitKey,
  trustedDay,
  withoutSelf,
} from "@bearing/domain/positions";
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef } from "react";
import { FOREVER, Missing, file, useManifest } from "./history";

/**
 * "Games that reached this position", from the position index of the chess history (its
 * layout is in `@bearing/domain/positions`): for the position on a game's board, how many games
 * of the archive stood there, how they went on and ended, the best of them; and where a game
 * left known ground (its novelty), for a game of the archive as things stood on its day.
 *
 * Each source has an index of its own, read only while it names the games its source serves
 * (the manifests' digest agrees); a page reads both and adds them up.
 */

const SOURCES: HistorySource[] = ["lichess-broadcast", "lumbra"];

export type Key = [number, number];

interface SourceIndex {
  source: HistorySource;
  root: string;
  manifest: PositionsManifest;
  games: HistoryManifest;
}

function usePositionsManifest(root: string) {
  return useQuery({
    queryKey: ["history", root, "positions"],
    queryFn: () => file<PositionsManifest>(positionsKeys.manifest(root)),
    staleTime: 5 * 60_000,
    retry: (count, error) => !(error instanceof Missing) && count < 2,
  });
}

/** Each games manifest's digest, worked out once: every render of a game page asks. */
const digests = new WeakMap<HistoryManifest, string>();
function digestOf(games: HistoryManifest): string {
  let digest = digests.get(games);
  if (digest === undefined) digests.set(games, (digest = blocksDigest(games.hashes)));
  return digest;
}

/** The indexes that can be read now: up, and built against the games their source serves. */
export function useIndexes(): { settled: boolean; indexes: SourceIndex[] } {
  const roots = SOURCES.map(historyRoot);
  const broadcasts = {
    positions: usePositionsManifest(roots[0]!),
    games: useManifest(roots[0]!, "games"),
  };
  const lumbra = {
    positions: usePositionsManifest(roots[1]!),
    games: useManifest(roots[1]!, "games"),
  };
  const all = [broadcasts, lumbra];
  const indexes: SourceIndex[] = [];
  all.forEach(({ positions, games }, i) => {
    if (positions.data && games.data && positions.data.blocks === digestOf(games.data))
      indexes.push({
        source: SOURCES[i]!,
        root: roots[i]!,
        manifest: positions.data,
        games: games.data,
      });
  });
  const settled = all.every(
    ({ positions, games }) => !positions.isPending && (positions.isError || !games.isPending),
  );
  return { settled, indexes };
}

/** The deepest ply every index readable now reaches. */
export function depthOf(indexes: SourceIndex[]): number {
  return indexes.length ? Math.min(...indexes.map((i) => i.manifest.maxPly)) : 0;
}

function shard<T>(qc: QueryClient, idx: SourceIndex, tier: "w" | "c", n: number): Promise<T> {
  const { root, manifest } = idx;
  return qc.fetchQuery({
    queryKey: ["history", root, `x${tier}`, n, manifest.build],
    queryFn: () =>
      file<T>(
        tier === "w"
          ? positionsKeys.warm(root, n, manifest.build)
          : positionsKeys.cold(root, n, manifest.build),
      ),
    ...FOREVER,
  });
}

interface Found {
  source: HistorySource;
  warm?: WarmEntry;
  cold?: number;
}

/** A position in one index: its warm row, or else (where asked) its one game. */
async function lookup(qc: QueryClient, idx: SourceIndex, key: Key, cold: boolean): Promise<Found> {
  const { shard: n, frag, check } = splitKey(key, idx.manifest.shards);
  const warm = findWarm(await shard<WarmShard>(qc, idx, "w", n), frag, check);
  if (warm || !cold) return { source: idx.source, ...(warm && { warm }) };
  const one = findCold(await shard<ColdShard>(qc, idx, "c", n), frag);
  return { source: idx.source, ...(one !== undefined && { cold: one }) };
}

// ---------------------------------------------------------------------------------------------
// Games by ref

/** A block's game ids sorted, worked out once a block: a ref's place is among them. */
const sorted = new WeakMap<HeaderBlock, string[]>();

export interface RefGame {
  source: HistorySource;
  ref: number;
  id: string;
  header: BlockHeader;
  event: string;
}

function block(qc: QueryClient, idx: SourceIndex, n: number): Promise<HeaderBlock> {
  const hash = idx.games.hashes[n]!;
  // The same key as a game's page asks for its header with: one copy of each block.
  return qc.fetchQuery({
    queryKey: ["history", idx.root, "h", n, hash],
    queryFn: () => file<HeaderBlock>(historyKeys.block(idx.root, n, hash)),
    ...FOREVER,
  });
}

async function gameOf(
  qc: QueryClient,
  idx: SourceIndex,
  ref: number,
): Promise<RefGame | undefined> {
  const n = Math.floor(ref / SLOTS);
  if (n >= idx.games.hashes.length) return undefined;
  const headers = await block(qc, idx, n);
  let ids = sorted.get(headers);
  if (!ids) sorted.set(headers, (ids = Object.keys(headers.g).sort()));
  const id = ids[ref % SLOTS];
  const header = id ? headers.g[id] : undefined;
  return id && header
    ? { source: idx.source, ref, id, header, event: headers.e[header[12]] ?? "" }
    : undefined;
}

/** Games named by ref, in the order asked; those that cannot be found are left out. */
export function useRefGames(items: { source: HistorySource; ref: number }[]): {
  games?: RefGame[];
  failed: boolean;
} {
  const qc = useQueryClient();
  const { indexes } = useIndexes();
  const wanted = items.filter((i) => i.ref >= 0);
  const query = useQuery({
    queryKey: ["positions", "refs", ...wanted.map((i) => `${i.source}:${i.ref}`)],
    queryFn: async () => {
      const games = await Promise.all(
        wanted.map(async (i) => {
          const idx = indexes.find((x) => x.source === i.source);
          return idx ? gameOf(qc, idx, i.ref) : undefined;
        }),
      );
      return games.filter((g): g is RefGame => !!g);
    },
    enabled: wanted.length > 0 && indexes.length > 0,
    ...FOREVER,
  });
  return { games: wanted.length ? query.data : [], failed: query.isError };
}

/**
 * Which of the games named never reached a position. The index knows a position by most of a
 * hash, so that once in a great while two share an entry: a move of it that cannot be played on
 * the board gives that away, and only then are the games' moves read: a game that went on with one
 * of those moves (`alien`) stood in the other position.
 */
export function useStrays(
  key: Key | undefined,
  items: { source: HistorySource; ref?: number }[],
  alien: readonly string[],
): { strays: Set<string>; settled: boolean } {
  const qc = useQueryClient();
  const { indexes } = useIndexes();
  const refs = alien.length ? [...new Set(items.map((i) => `${i.source}:${i.ref ?? -1}`))] : [];
  const query = useQuery({
    queryKey: ["positions", "strays", key?.[0], key?.[1], ...refs],
    queryFn: async () => {
      const out: string[] = [];
      await Promise.all(
        items.map(async ({ source, ref = -1 }) => {
          const idx = indexes.find((x) => x.source === source);
          const game = idx && ref >= 0 ? await gameOf(qc, idx, ref) : undefined;
          if (!idx || !game) return;
          const [round, hash] = [game.header[14], game.header[15]];
          const kept = await qc.fetchQuery({
            queryKey: ["history", idx.root, "r", round, hash],
            queryFn: () => file<RoundFile>(historyKeys.round(idx.root, round, hash)),
            ...FOREVER,
          });
          const sans = kept.g.find((g) => g[0] === game.id)?.[4]?.split(" ") ?? [];
          const { keys, next } = gameKeys(sans, idx.manifest.maxPly);
          const here = keys.findIndex((k) => k[0] === key![0] && k[1] === key![1]);
          if (alien.includes(next[here] ?? "")) out.push(`${source}:${ref}`);
        }),
      );
      return out;
    },
    enabled: refs.length > 0 && !!key && indexes.length > 0,
    ...FOREVER,
  });
  return {
    strays: useMemo(() => new Set(query.data ?? []), [query.data]),
    settled: !refs.length || !query.isPending,
  };
}

/** Where a game of the archive is in its own source's index: its ref. */
export function useSelfRef(source: HistorySource | undefined, gid: string | undefined) {
  const qc = useQueryClient();
  const { indexes } = useIndexes();
  const idx = indexes.find((i) => i.source === source);
  return useQuery({
    queryKey: ["positions", "self", source, gid, idx?.manifest.build],
    queryFn: async () => {
      const blocks = idx!.games.hashes.length;
      const n = blockOf(gid!, blocks);
      const headers = await block(qc, idx!, n);
      let ids = sorted.get(headers);
      if (!ids) sorted.set(headers, (ids = Object.keys(headers.g).sort()));
      const slot = ids.indexOf(gid!);
      return slot < 0 ? null : n * SLOTS + slot;
    },
    enabled: !!idx && !!gid,
    ...FOREVER,
  }).data;
}

// ---------------------------------------------------------------------------------------------
// One position

/** The game being looked at, in its own source: it comes off its positions' numbers. */
export interface SelfGame extends Omit<Self, "next"> {
  source: HistorySource;
  /** Its day's first possible day (`dayOrdinal(day, false)`); 0 where not known. */
  start: number;
  /** Whether a record is one of the same game, kept by the other source. */
  copy?: (header: BlockHeader) => boolean;
}

export interface NextView {
  uci: string;
  games: number;
  white: number;
  draws: number;
  black: number;
}

export interface PositionView {
  /** Games that reached it, the game looked at left out. */
  games: number;
  white: number;
  draws: number;
  black: number;
  next: NextView[];
  /** The best games, as each index ranks them; to be ranked again once read. */
  top: { source: HistorySource; ref: number }[];
  /**
   * The earliest day a game reached it, and that game where the index names it (it does not
   * when the earliest was the game looked at: the next day is known, not its game).
   */
  first?: { source: HistorySource; ref?: number; day: number };
  /** The latest of each source. */
  latest: { source: HistorySource; ref: number }[];
}

/**
 * A position in every index, added up. `self` is the game being looked at where the position
 * is on its own line: its result and its next move (`next`) come off.
 */
export function usePosition(
  key: Key | undefined,
  self?: SelfGame & { next?: string },
): { state: "off" | "none" | "waiting" | "failed" | "ready"; view?: PositionView } {
  const qc = useQueryClient();
  const { settled, indexes } = useIndexes();
  const depth = indexes.map((i) => i.manifest.build).join(",");
  const query = useQuery({
    queryKey: ["positions", "at", key?.[0], key?.[1], depth, self?.source, self?.ref, self?.next],
    queryFn: async () => {
      const found = await Promise.all(indexes.map((idx) => lookup(qc, idx, key!, true)));
      return merge(found, self);
    },
    enabled: !!key && indexes.length > 0,
    ...FOREVER,
  });
  if (settled && !indexes.length) return { state: "off" };
  if (!key) return { state: indexes.length ? "none" : "waiting" };
  if (query.isError) return { state: "failed" };
  if (!query.data) return { state: "waiting" };
  return { state: "ready", view: query.data };
}

function merge(found: Found[], self?: SelfGame & { next?: string }): PositionView {
  const view: PositionView = {
    games: 0,
    white: 0,
    draws: 0,
    black: 0,
    next: [],
    top: [],
    latest: [],
  };
  const next = new Map<string, NextView>();
  for (const f of found) {
    const mine = self && self.source === f.source;
    if (f.warm) {
      const w = mine ? withoutSelf(f.warm, self) : f.warm;
      view.games += w.games;
      view.white += w.white;
      view.draws += w.draws;
      view.black += w.black;
      for (const [uci, games, white, draws, black] of w.next) {
        const m = next.get(uci) ?? { uci, games: 0, white: 0, draws: 0, black: 0 };
        next.set(uci, {
          uci,
          games: m.games + games,
          white: m.white + white,
          draws: m.draws + draws,
          black: m.black + black,
        });
      }
      view.top.push(...w.top.map((ref) => ({ source: f.source, ref })));
      if (w.first && (!view.first || w.first < view.first.day))
        view.first = {
          source: f.source,
          ...(w.firstRef >= 0 && { ref: w.firstRef }),
          day: w.first,
        };
      if (w.lastRef >= 0) view.latest.push({ source: f.source, ref: w.lastRef });
    } else if (f.cold !== undefined && !(mine && f.cold === self.ref)) {
      // One game alone: its result is in its header, not here.
      view.games += 1;
      view.top.push({ source: f.source, ref: f.cold });
      view.latest.push({ source: f.source, ref: f.cold });
    }
  }
  view.next = [...next.values()].filter((m) => m.games > 0).sort((a, b) => b.games - a.games);
  return view;
}

// ---------------------------------------------------------------------------------------------
// The novelty

export interface Novelty {
  /** The deepest ply whose position games before had reached. */
  known: number;
  /** The ply whose move left known ground, where the game did within the index's depth. */
  novelty?: number;
  /** How deep the index goes: past it nothing can be said. */
  depth: number;
}

/**
 * Where a game left known ground. `keys[p]` is the key after ply p (`gameKeys`). For a game of
 * the archive (`self`), a position counts as known only where a game certainly earlier than
 * its day reached it; for a game being played, any game of the archive counts.
 */
export function useNovelty(
  keys: Key[],
  self: SelfGame | undefined,
  /** Waiting for the game's own place in its index: nothing is said before it is known. */
  hold: boolean,
): { state: "off" | "waiting" | "ready"; novelty?: Novelty } {
  const qc = useQueryClient();
  const { settled, indexes } = useIndexes();
  const depth = depthOf(indexes);
  const last = Math.min(keys.length - 1, depth);
  // A game being played: what was found before stands while the new moves come after it.
  const before = useRef<{ keys: Key[]; novelty: Novelty }>(undefined);
  const prior = before.current;
  const sameStart =
    prior &&
    keys.length >= prior.keys.length &&
    prior.keys.every((k, i) => i >= keys.length || (k[0] === keys[i]![0] && k[1] === keys[i]![1]));
  const kept = sameStart && prior.novelty.novelty !== undefined ? prior.novelty : undefined;
  const from = sameStart ? Math.min(prior.novelty.known, last) : 0;
  const query = useQuery({
    queryKey: [
      "positions",
      "novelty",
      indexes.map((i) => i.manifest.build).join(","),
      self?.source,
      self?.ref,
      self?.start,
      last,
      from,
      ...(keys[last] ?? []),
    ],
    queryFn: async (): Promise<Novelty> => {
      const known = async (ply: number): Promise<boolean> => {
        const key = keys[ply]!;
        for (const idx of indexes) {
          const mine = self && self.source === idx.source;
          // A game's own source holds its own positions, cold ones alone: nothing to ask there.
          const f = await lookup(qc, idx, key, !mine);
          if (!self) {
            if (f.warm || f.cold !== undefined) return true;
            continue;
          }
          if (f.warm) {
            const w = mine ? withoutSelf(f.warm, self) : f.warm;
            if (w.first && self.start && w.first < self.start) return true;
          } else if (f.cold !== undefined && self.start) {
            const game = await gameOf(qc, idx, f.cold);
            const day = game ? dayOrdinal(trustedDay(idx.source, game.header[0]), true) : 0;
            if (day && day < self.start && !self.copy?.(game!.header)) return true;
          }
        }
        return false;
      };
      const at = await lastKnownPly(last, known, from);
      return { known: at, depth, ...(at < last && { novelty: at + 1 }) };
    },
    enabled: !kept && !hold && indexes.length > 0 && keys.length > 1,
    ...FOREVER,
  });
  // No moves to judge, or (`keys` left empty) a game that cannot be: nothing to say.
  if ((settled && !indexes.length) || keys.length < 2) return { state: "off" };
  const novelty = kept ?? query.data;
  if (novelty && (!prior || prior.novelty !== novelty)) before.current = { keys, novelty };
  return novelty ? { state: "ready", novelty } : { state: "waiting" };
}
