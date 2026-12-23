import {
  type BlockHeader,
  type DirectoryShard,
  HISTORY_HOST,
  type HeaderBlock,
  type HistoryGame,
  type HistoryManifest,
  type HistoryPlayer,
  type HistorySource,
  PEOPLE_ROOT,
  type PeopleManifest,
  type PeopleShard,
  type PersonCard,
  type PlayerList,
  type PlayerStats,
  type RoundFile,
  type RoundGame,
  blockOf,
  commonsPicture,
  gamesOf,
  historyKeys,
  historyRoot,
  mergeGames,
  peopleKeys,
  shardOf,
  sourceOfGame,
} from "@bearing/domain/chess-history";
import { useQuery } from "@tanstack/react-query";

/**
 * Chess history from its files on R2 (the layout is in `@bearing/domain/chess-history`): a
 * player's games, a game's moves. Every file but a manifest is named by its content and never
 * changes, so each is asked for once and kept for the visit; the manifests live five minutes.
 *
 * Two sources, each under its own root and licence: the Lichess broadcasts (2020 on) and Lumbra's
 * Gigabase (the older games, and the newer ones the broadcasts do not have). A player's page reads
 * both and shows one career; a game's id says which root it is in. A root whose manifest is not
 * up yet (404) simply has nothing.
 */

const HOST: string = import.meta.env.VITE_HISTORY_URL || HISTORY_HOST;
const SOURCES: HistorySource[] = ["lichess-broadcast", "lumbra"];

/** A file the bucket does not have (404): a source or an index not up yet. */
export class Missing extends Error {}

export async function file<T>(key: string): Promise<T> {
  const response = await fetch(`${HOST}/${key}`, { signal: AbortSignal.timeout(20_000) });
  if (response.status === 404) throw new Missing(key);
  if (!response.ok) throw new Error(`${key}: ${response.status}`);
  return (await response.json()) as T;
}

export const FOREVER = { staleTime: Infinity, gcTime: 30 * 60_000, retry: 2 } as const;

export function useManifest(root: string, kind: "players" | "games", wanted = true) {
  return useQuery({
    queryKey: ["history", root, kind],
    queryFn: () =>
      file<HistoryManifest>(
        kind === "players" ? historyKeys.players(root) : historyKeys.games(root),
      ),
    enabled: wanted,
    staleTime: 5 * 60_000,
    // A source not up yet answers 404: nothing to retry.
    retry: (count, error) => !(error instanceof Missing) && count < 2,
  });
}

/**
 * Names the history knows by player and game id, as pages see them: what "back" says when it
 * leads to a player or a game that Kiming's events do not have.
 */
const known = new Map<string, string>();
/** A round as the archive names it, in words: "3.01.01" (round, match, board) is "Round 3". */
export function roundWord(name: string | undefined): string {
  return name ? `Round ${name.replace(/^0+(?=\d)/, "").replace(/^(\d+)\.[\d.]+$/, "$1")}` : "";
}

export function historyName(id: string): string | undefined {
  return known.get(id);
}

/** "Carlsen, Magnus" is Magnus Carlsen, known as Carlsen. */
export function shownName(full: string): { name: string; family: string } {
  // Some records write the title into the name ("GM Carlsen, Magnus").
  const raw = full.replace(/^W?(GM|IM|FM|CM|NM)\s+(?=\S)/, "");
  const [family = "", ...rest] = raw.split(",").map((s) => s.trim());
  const given = rest.join(" ").trim();
  if (!given) return { name: raw, family: raw };
  // Where the record files the name under an initial ("D, Gukesh"), the player goes by the
  // given name: "Gukesh", not "D".
  const short = family.replace(/\./g, "").length <= 1 ? given : family;
  return { name: `${given} ${family}`, family: short };
}

type Body = Omit<PlayerList, "v" | "attribution">;

interface RootHistory {
  state: "waiting" | "none" | "failed" | "ready";
  body?: Body;
  stats?: PlayerStats;
  count?: number;
  /** The last month the source has games of ("2026-10"). */
  through?: string;
}

/** One source's files of a player: the directory says where they are, then one or two files. */
function useRootHistory(source: HistorySource, pid: string): RootHistory {
  const root = historyRoot(source);
  const manifest = useManifest(root, "players", !!pid);
  const shard = pid && manifest.data ? shardOf(pid, manifest.data.hashes.length) : -1;
  const directory = useQuery({
    queryKey: ["history", root, "d", shard, manifest.data?.hashes[shard]],
    queryFn: () =>
      file<DirectoryShard>(historyKeys.shard(root, shard, manifest.data!.hashes[shard]!)),
    enabled: shard >= 0,
    ...FOREVER,
  });
  const entry = directory.data?.players[pid];
  const list = useQuery({
    queryKey: ["history", root, "p", pid, entry?.list],
    queryFn: () => file<PlayerList>(historyKeys.list(root, pid, entry!.list!)),
    enabled: !!entry?.list,
    ...FOREVER,
  });
  const stats = useQuery({
    queryKey: ["history", root, "s", pid, entry?.stats],
    queryFn: () => file<PlayerStats>(historyKeys.stats(root, pid, entry!.stats!)),
    enabled: !!entry?.stats,
    ...FOREVER,
  });
  const through = manifest.data?.to;
  // Nobody asked for: a page that reads the archive only for some of what it shows.
  if (!pid || manifest.error instanceof Missing) return { state: "none" };
  if (manifest.isError || directory.isError || list.isError) return { state: "failed" };
  if (directory.data && !entry) return { state: "none", through };
  if (!entry) return { state: "waiting" };
  const body = entry.games ?? list.data;
  return {
    state: body ? "ready" : "waiting",
    ...(body && { body }),
    ...(stats.data && { stats: stats.data }),
    count: entry.n,
    through,
  };
}

export interface PlayerHistory {
  /** Loading, nothing on record, or the games. */
  state: "waiting" | "none" | "failed" | "ready";
  player?: HistoryPlayer;
  /**
   * The numbers, known before the games themselves where the player has a file of their own and
   * one source alone has them; with both, the page works them out from the games.
   */
  stats?: PlayerStats;
  games?: HistoryGame[];
  /** How many games, known from the directories before anything else. */
  count?: number;
  /** The sources the games come from, for their credits. */
  sources: HistorySource[];
  /** The last month the broadcasts have games of ("2026-10"): how far the record reaches. */
  through?: string;
}

/** A player's games on record, from both sources, as one career newest first. */
export function usePlayerHistory(pid: string): PlayerHistory {
  const broadcasts = useRootHistory("lichess-broadcast", pid);
  const lumbra = useRootHistory("lumbra", pid);
  const roots = [broadcasts, lumbra];
  const games = useMemoGames(broadcasts.body, lumbra.body);
  const sources = SOURCES.filter((_, i) => roots[i]!.count);
  if (roots.every((r) => r.state === "none")) return { state: "none", sources };
  // A source that fails is said; one that has nothing is no matter.
  if (roots.some((r) => r.state === "failed")) return { state: "failed", sources };
  if (roots.some((r) => r.state === "waiting" && !r.count) && !roots.some((r) => r.count))
    return { state: "waiting", sources };
  const count = roots.reduce((n, r) => n + (r.count ?? 0), 0);
  const player =
    mergePlayer(broadcasts.body?.player, lumbra.body?.player ?? lumbra.stats?.player) ??
    broadcasts.stats?.player;
  if (player) known.set(pid, shownName(player.name).name);
  for (const body of [broadcasts.body, lumbra.body])
    if (body?.o)
      for (const [id, name] of body.o)
        if (id && !known.has(id)) known.set(id, shownName(name).name);
  const ready = roots.every((r) => r.state !== "waiting");
  return {
    state: ready && games ? "ready" : "waiting",
    player,
    // One source's numbers are the numbers only where it is the only source.
    ...(!lumbra.count && broadcasts.stats && { stats: broadcasts.stats }),
    ...(ready && games && { games }),
    // Both sources hold many of the same games: the sum of the two is not a count of games.
    ...((ready && games) || sources.length < 2 ? { count: games?.length ?? count } : {}),
    sources,
    ...(broadcasts.through && { through: broadcasts.through }),
  };
}

/** Who the player is, from the broadcasts where they have them (FIDE's federation, the newest title). */
function mergePlayer(a?: HistoryPlayer, b?: HistoryPlayer): HistoryPlayer | undefined {
  if (!a || !b) return a ?? b;
  return {
    ...b,
    ...a,
    ...(b.qid && !a.qid && { qid: b.qid }),
    // Resolved in one source is resolved.
    ...(a.unresolved && !b.unresolved ? { unresolved: undefined } : {}),
  };
}

/** The games of the lists read out once per pair of lists, newest first. */
const read = new WeakMap<object, WeakMap<object, HistoryGame[]>>();
const NONE = {};
function useMemoGames(a: Body | undefined, b: Body | undefined): HistoryGame[] | undefined {
  if (!a && !b) return undefined;
  const first = a ?? NONE;
  const second = b ?? NONE;
  let inner = read.get(first);
  if (!inner) read.set(first, (inner = new WeakMap()));
  let games = inner.get(second);
  if (!games) {
    games = mergeGames(a ? gamesOf(a) : [], b ? gamesOf(b) : []);
    inner.set(second, games);
  }
  return games;
}

/** Where a game's round is, when the page that leads to it already knows. */
const hints = new Map<string, { round: string; hash: string }>();
export function hintGame(game: HistoryGame): void {
  hints.set(game.id, { round: game.round.id, hash: game.round.hash });
}

export interface ArchivedGame {
  id: string;
  source: HistorySource;
  header?: BlockHeader;
  event?: string;
  round?: RoundFile;
  game?: RoundGame;
  state: "waiting" | "none" | "failed" | "ready";
}

/**
 * One game of the archive: its header from its block (found by the id alone), its moves from
 * its round's file (for Lumbra's games, a file of a few hundred games of an event or a year).
 * Opened from a player's list, the round is known and asked for at once.
 */
export function useArchivedGame(gid: string): ArchivedGame {
  const source = sourceOfGame(gid);
  const root = historyRoot(source);
  const manifest = useManifest(root, "games");
  const block = manifest.data ? blockOf(gid, manifest.data.hashes.length) : -1;
  const headers = useQuery({
    queryKey: ["history", root, "h", block, manifest.data?.hashes[block]],
    queryFn: () => file<HeaderBlock>(historyKeys.block(root, block, manifest.data!.hashes[block]!)),
    enabled: block >= 0,
    ...FOREVER,
  });
  const header = headers.data?.g[gid];
  const hint = hints.get(gid);
  const where = header ? { round: header[14], hash: header[15] } : hint;
  const round = useQuery({
    queryKey: ["history", root, "r", where?.round, where?.hash],
    queryFn: () => file<RoundFile>(historyKeys.round(root, where!.round, where!.hash)),
    enabled: !!where,
    ...FOREVER,
  });
  const game = round.data?.g.find((g) => g[0] === gid);
  if (manifest.error instanceof Missing) return { id: gid, source, state: "none" };
  if (manifest.isError || headers.isError || round.isError)
    return { id: gid, source, state: "failed" };
  if (headers.data && !header) return { id: gid, source, state: "none" };
  if (header) {
    const white = shownName(header[2]).name;
    const black = shownName(header[6]).name;
    known.set(gid, `${shownName(header[2]).family} vs ${shownName(header[6]).family}`);
    if (header[1]) known.set(header[1], white);
    if (header[5]) known.set(header[5], black);
  }
  return {
    id: gid,
    source,
    header,
    event: header && headers.data ? headers.data.e[header[12]] : undefined,
    round: round.data,
    game,
    state: header && game ? "ready" : "waiting",
  };
}

export interface Person {
  state: "waiting" | "none" | "failed" | "ready";
  card?: PersonCard;
  /** The picture's whole address, where Commons has one. */
  picture?: string;
}

/**
 * A chess person from Wikidata, by the app's id (`fide-<id>` or `wd-<QID>`): their name, years,
 * country, picture and article. Two small files, both kept for the visit; a player known by name
 * alone (`name-…`) is no one's, and nothing is asked.
 */
export function usePerson(pid: string | undefined): Person {
  const wanted = !!pid && /^(fide-\d+|wd-Q\d+)$/.test(pid);
  const manifest = useQuery({
    queryKey: ["history", PEOPLE_ROOT, "manifest"],
    queryFn: () => file<PeopleManifest>(peopleKeys.manifest(PEOPLE_ROOT)),
    enabled: wanted,
    staleTime: 5 * 60_000,
    retry: 1,
  });
  const shard = manifest.data && pid ? shardOf(pid, manifest.data.hashes.length) : -1;
  const hash = manifest.data?.hashes[shard];
  const people = useQuery({
    queryKey: ["history", PEOPLE_ROOT, "q", shard, hash],
    queryFn: () => file<PeopleShard>(peopleKeys.shard(PEOPLE_ROOT, shard, hash!)),
    enabled: wanted && shard >= 0 && !!hash,
    ...FOREVER,
  });
  if (!wanted || !pid) return { state: "none" };
  if (manifest.isError || people.isError) return { state: "failed" };
  if (!people.data) return { state: "waiting" };
  const card = people.data.people[pid];
  if (!card) return { state: "none" };
  if (!known.has(pid)) known.set(pid, card.name);
  return {
    state: "ready",
    card,
    ...(card.picture && { picture: commonsPicture(card.picture) }),
  };
}
