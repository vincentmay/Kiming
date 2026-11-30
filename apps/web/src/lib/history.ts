import {
  type BlockHeader,
  type DirectoryShard,
  HISTORY_HOST,
  type HeaderBlock,
  type HistoryGame,
  type HistoryManifest,
  type HistoryPlayer,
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
  peopleKeys,
  shardOf,
} from "@bearing/domain/chess-history";
import { useQuery } from "@tanstack/react-query";

/**
 * Chess history from its files on R2 (the layout is in `@bearing/domain/chess-history`): a
 * player's games, a game's moves. Every file but a manifest is named by its content and never
 * changes, so each is asked for once and kept for the visit; the manifests live five minutes.
 */

const HOST: string = import.meta.env.VITE_HISTORY_URL || HISTORY_HOST;
const ROOT = historyRoot("lichess-broadcast");

async function file<T>(key: string): Promise<T> {
  const response = await fetch(`${HOST}/${key}`, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`${key}: ${response.status}`);
  return (await response.json()) as T;
}

const FOREVER = { staleTime: Infinity, gcTime: 30 * 60_000, retry: 2 } as const;

function useManifest(kind: "players" | "games") {
  return useQuery({
    queryKey: ["history", ROOT, kind],
    queryFn: () =>
      file<HistoryManifest>(
        kind === "players" ? historyKeys.players(ROOT) : historyKeys.games(ROOT),
      ),
    staleTime: 5 * 60_000,
    retry: 2,
  });
}

/**
 * Names the history knows by player and game id, as pages see them: what "back" says when it
 * leads to a player or a game that Kiming's events do not have.
 */
const known = new Map<string, string>();
export function historyName(id: string): string | undefined {
  return known.get(id);
}

/** "Carlsen, Magnus" is Magnus Carlsen, known as Carlsen. */
export function shownName(raw: string): { name: string; family: string } {
  const [family = "", ...rest] = raw.split(",").map((s) => s.trim());
  const given = rest.join(" ").trim();
  return given ? { name: `${given} ${family}`, family } : { name: raw, family: raw };
}

export interface PlayerHistory {
  /** Loading, nothing on record, or the games. */
  state: "waiting" | "none" | "failed" | "ready";
  player?: HistoryPlayer;
  /** The numbers, known before the games themselves where the player has a file of their own. */
  stats?: PlayerStats;
  games?: HistoryGame[];
  /** How many games, known from the directory before anything else. */
  count?: number;
}

/** A player's games on record: the directory says where they are, then one or two files. */
export function usePlayerHistory(pid: string): PlayerHistory {
  const manifest = useManifest("players");
  const shard = manifest.data ? shardOf(pid, manifest.data.hashes.length) : -1;
  const directory = useQuery({
    queryKey: ["history", ROOT, "d", shard, manifest.data?.hashes[shard]],
    queryFn: () =>
      file<DirectoryShard>(historyKeys.shard(ROOT, shard, manifest.data!.hashes[shard]!)),
    enabled: shard >= 0,
    ...FOREVER,
  });
  const entry = directory.data?.players[pid];
  const list = useQuery({
    queryKey: ["history", ROOT, "p", pid, entry?.list],
    queryFn: () => file<PlayerList>(historyKeys.list(ROOT, pid, entry!.list!)),
    enabled: !!entry?.list,
    ...FOREVER,
  });
  const stats = useQuery({
    queryKey: ["history", ROOT, "s", pid, entry?.stats],
    queryFn: () => file<PlayerStats>(historyKeys.stats(ROOT, pid, entry!.stats!)),
    enabled: !!entry?.stats,
    ...FOREVER,
  });
  const body = entry?.games ?? list.data;
  const games = useMemoGames(body);
  if (manifest.isError || directory.isError || list.isError) return { state: "failed" };
  if (directory.data && !entry) return { state: "none" };
  if (!entry) return { state: "waiting" };
  const player = body?.player ?? stats.data?.player;
  if (player) known.set(pid, shownName(player.name).name);
  if (body?.o)
    for (const [id, name] of body.o) if (!known.has(id)) known.set(id, shownName(name).name);
  return {
    state: games ? "ready" : "waiting",
    player,
    stats: stats.data,
    games,
    count: entry.n,
  };
}

/** The games of a list read out once per list. */
const read = new WeakMap<object, HistoryGame[]>();
function useMemoGames(body: Omit<PlayerList, "v" | "attribution"> | undefined) {
  if (!body) return undefined;
  let games = read.get(body);
  if (!games) read.set(body, (games = gamesOf(body)));
  return games;
}

/** Where a game's round is, when the page that leads to it already knows. */
const hints = new Map<string, { round: string; hash: string }>();
export function hintGame(game: HistoryGame): void {
  hints.set(game.id, { round: game.round.id, hash: game.round.hash });
}

export interface ArchivedGame {
  id: string;
  header?: BlockHeader;
  event?: string;
  round?: RoundFile;
  game?: RoundGame;
  state: "waiting" | "none" | "failed" | "ready";
}

/**
 * One game of the archive: its header from its block (found by the id alone), its moves from
 * its round's file. Opened from a player's list, the round is known and asked for at once.
 */
export function useArchivedGame(gid: string): ArchivedGame {
  const manifest = useManifest("games");
  const block = manifest.data ? blockOf(gid, manifest.data.hashes.length) : -1;
  const headers = useQuery({
    queryKey: ["history", ROOT, "h", block, manifest.data?.hashes[block]],
    queryFn: () => file<HeaderBlock>(historyKeys.block(ROOT, block, manifest.data!.hashes[block]!)),
    enabled: block >= 0,
    ...FOREVER,
  });
  const header = headers.data?.g[gid];
  const hint = hints.get(gid);
  const where = header ? { round: header[14], hash: header[15] } : hint;
  const round = useQuery({
    queryKey: ["history", ROOT, "r", where?.round, where?.hash],
    queryFn: () => file<RoundFile>(historyKeys.round(ROOT, where!.round, where!.hash)),
    enabled: !!where,
    ...FOREVER,
  });
  const game = round.data?.g.find((g) => g[0] === gid);
  if (manifest.isError || headers.isError || round.isError) return { id: gid, state: "failed" };
  if (headers.data && !header) return { id: gid, state: "none" };
  if (header) {
    const white = shownName(header[2]).name;
    const black = shownName(header[6]).name;
    known.set(gid, `${shownName(header[2]).family} v ${shownName(header[6]).family}`);
    if (header[1]) known.set(header[1], white);
    if (header[5]) known.set(header[5], black);
  }
  return {
    id: gid,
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
