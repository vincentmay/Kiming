import type { Infer } from "convex/values";
import {
  type DirectoryShard,
  HISTORY_HOST,
  historyKeys,
  type HistoryManifest,
  historyRoot,
  type PlayerList,
  shardOf,
} from "@bearing/domain/chess-history";
import { countryOfFederation, fideNames } from "@bearing/domain/lichess";
import {
  chessActive,
  chessCutoff,
  type ChessLast,
  chessLastOf,
  chessLastOfBoth,
} from "@bearing/domain/predict";
import { AGENT } from "../agent";
import { fideFound, fidePlace, fidePlayer } from "../validators";

/** A rating, in any of the three, worth asking about again next month; and a store rating. */
export const WATCH = 2550;

/** Places kept in each list: FIDE's top lists are a hundred long. */
export const TOP = 100;

/** The three lists, classical first ("standard", as FIDE calls it). */
export const LISTS = ["standard", "rapid", "blitz"] as const;

export type FideList = (typeof LISTS)[number];

export type Found = Infer<typeof fideFound>;

export type Place = Infer<typeof fidePlace>;

type Player = Infer<typeof fidePlayer>;

/** What Lichess says of a FIDE player. */
export interface LichessFidePlayer {
  id: number;
  name: string;
  title?: string;
  federation?: string;
  inactive?: boolean;
  standard?: number;
  rapid?: number;
  blitz?: number;
  photo?: { small?: string };
}

/** The best of a player's three ratings. */
export function best(f: Pick<Found, FideList>): number {
  return Math.max(...LISTS.map((list) => f[list] ?? 0));
}

/** A player as kept during a refresh, or null when none of their ratings is worth keeping. */
export function foundOf(raw: LichessFidePlayer): Found | null {
  if (best(raw) < WATCH) return null;
  const country = countryOfFederation(raw.federation);
  return {
    id: raw.id,
    name: fideNames(raw.name, { fed: raw.federation, id: raw.id }).name,
    ...(raw.title && { title: raw.title }),
    ...(country && { country }),
    ...(raw.inactive && { inactive: true }),
    ...(raw.photo?.small && { image: raw.photo.small }),
    ...(raw.standard && { standard: raw.standard }),
    ...(raw.rapid && { rapid: raw.rapid }),
    ...(raw.blitz && { blitz: raw.blitz }),
  };
}

/**
 * One list from what a refresh found: the active players by that rating, the strongest first,
 * equal ratings sharing a place as in FIDE's own lists, a hundred at most. Only ratings at the
 * watch line or above: below it not everyone is asked.
 */
export function rankOf(found: Found[], list: FideList, now = Date.now()): Place[] {
  const active = found
    .filter((f) => !f.inactive && (f[list] ?? 0) >= WATCH && activeIn(f, list, now))
    .sort((a, b) => b[list]! - a[list]! || a.name.localeCompare(b.name));
  let rank = 0;
  return active.slice(0, TOP).map((f, i) => {
    if (i === 0 || active[i - 1]![list] !== f[list]) rank = i + 1;
    return { id: `fide-${f.id}`, rank, rating: f[list]! };
  });
}

/**
 * §8.7: whether a player has played in a list's time control within the year, by Kiming's record
 * of games (`played`). A player whose record could not be read is taken as active, as before.
 */
export function activeIn(f: Pick<Found, "played">, list: FideList, now: number): boolean {
  return !f.played || chessActive(f.played[list], chessCutoff(now, f.played.through));
}

/** Everyone on any of the lists, once, as the screens show them. */
export function playersOf(found: Found[], lists: Place[][]): Player[] {
  const on = new Set(lists.flat().map((p) => p.id));
  return found
    .filter((f) => on.has(`fide-${f.id}`))
    .map((f) => ({
      id: `fide-${f.id}`,
      name: f.name,
      ...(f.title && { title: f.title }),
      ...(f.country && { country: f.country }),
      ...(f.image && { image: f.image }),
    }));
}

/** A FIDE number from Kiming's id of a chess player, or null for one known by name alone. */
export function numberOf(key: string): number | null {
  const m = /^fide-(\d{1,12})$/.exec(key);
  return m ? Number(m[1]) : null;
}

/** Kiming's record of games: the broadcasts first, then the older games' root. */
export const RECORD = [historyRoot("lichess-broadcast"), historyRoot("lumbra")] as const;

/** A file of the record: undefined where it is not there, null where it could not be read. */
export async function recordFile<T>(key: string): Promise<T | null | undefined> {
  const response = await fetch(`${HISTORY_HOST}/${key}`, {
    headers: { Accept: "application/json", ...AGENT },
  }).catch(() => null);
  if (response?.status === 404) return undefined;
  if (!response?.ok) return null;
  return (await response.json().catch(() => null)) as T | null;
}

/** A player's last game in each time control in one root of the record; null if unreadable. */
async function lastIn(root: string, manifest: HistoryManifest, pid: string) {
  const shard = shardOf(pid, manifest.hashes.length);
  const directory = await recordFile<DirectoryShard>(
    historyKeys.shard(root, shard, manifest.hashes[shard]!),
  );
  if (!directory) return null;
  const entry = directory.players[pid];
  if (!entry) return {};
  const list =
    entry.games ??
    (entry.list ? await recordFile<PlayerList>(historyKeys.list(root, pid, entry.list)) : null);
  if (!list) return null;
  return chessLastOf(list.g.map((g) => ({ day: g[1], speed: g[11], mark: g[12] })));
}

/**
 * RATINGS-V2.md §8.7: a player's last game in each time control, as the record of games has it,
 * read as the player pages read it. The older games' root is asked only where the broadcasts
 * leave a list the player is rated in without a game in the year. Undefined where the record
 * could not be read: the player is then taken as active.
 */
export async function playedOf(
  found: Found,
  manifests: readonly (HistoryManifest | null | undefined)[],
  now = Date.now(),
): Promise<Found["played"]> {
  const [broadcasts, older] = manifests;
  if (!broadcasts) return undefined;
  const pid = `fide-${found.id}`;
  let last: ChessLast | null = await lastIn(RECORD[0], broadcasts, pid);
  if (!last) return undefined;
  const cutoff = chessCutoff(now, broadcasts.to);
  if (older && LISTS.some((list) => found[list] && !chessActive(last![list], cutoff))) {
    const more = await lastIn(RECORD[1], older, pid);
    if (!more) return undefined;
    last = chessLastOfBoth(last, more);
  }
  return { through: broadcasts.to, ...last };
}
