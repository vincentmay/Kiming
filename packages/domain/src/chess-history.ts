import { DAY } from "./days.ts";

/**
 * Chess history as files: what the importer (`scripts/history`) writes to R2 and what the
 * player and game pages read back. This file is the contract between the two.
 *
 * Every file is JSON, stored gzipped and served with `Content-Encoding: gzip`. Every file but
 * a manifest is named by a hash of what it holds and never changes; a manifest, one per kind,
 * is small, lives five minutes, and names the files of its kind that are current:
 *
 *     <root>/players.json              manifest: the directory shards' hashes
 *     <root>/d/<shard>.<hash>.json     a directory shard: the players whose id falls in it,
 *                                      each with their list's and stats' hashes, or, for a
 *                                      player of fewer than ten games, the list itself
 *     <root>/p/<pid>.<hash>.json       one player's games, headers only (`PlayerList`)
 *     <root>/s/<pid>.<hash>.json       the same player's counts (`PlayerStats`)
 *     <root>/r/<round>.<hash>.json     the moves of every game of one round (`RoundFile`)
 *     <root>/games.json                manifest: the header blocks' hashes
 *     <root>/h/<block>.<hash>.json     headers of the games whose id falls in the block
 *
 * A source keeps to its own root, so that games under different licences never share a file
 * (Lichess's broadcasts are CC BY-SA 4.0, `chess/lichess-broadcast/v1`; Lumbra's Gigabase is
 * CC BY-NC 4.0, `chess/lumbra/v1`). A player's page reads both roots and shows one career; the
 * Lumbra build leaves out the games the broadcasts have. Lumbra's moves files hold a few hundred
 * games each (an event's, or several small events' of a year), not a round's; its days may be a
 * month or a year alone ("1858"), or "" where the game is undated; an opponent without a page of
 * their own has the id "".
 */

/** Where the files are served: a public R2 bucket behind Kiming's own host, cached. */
export const HISTORY_HOST = "https://history.kiming.vincentmay.com";

/**
 * The sources of chess history Kiming has files for: the Lichess broadcasts (2020 on, with
 * clocks and the engine's judgements) and Lumbra's Gigabase (over-the-board games from the
 * nineteenth century on, the ones the broadcasts have left out).
 */
export type HistorySource = "lichess-broadcast" | "lumbra";

/** The folder a source's files live under. A change that old readers cannot read bumps `v1`. */
export function historyRoot(source: HistorySource): string {
  return `chess/${source}/v1`;
}

/** Who made the games, under which licence, and what Kiming changed. Carried by every file. */
export interface Attribution {
  by: string;
  /** Who made the collection, where its licence asks for them to be named. */
  creator?: string;
  url: string;
  license: string;
  licenseUrl: string;
  changes: string;
}

export const LICHESS_BROADCASTS: Attribution = {
  by: "Lichess broadcasts",
  url: "https://database.lichess.org/#broadcasts",
  license: "CC BY-SA 4.0",
  licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
  changes:
    "Games normalised: comments and side lines removed, players matched by FIDE id, moves checked.",
};

/**
 * Lumbra's Gigabase, CC BY-NC 4.0: free for non-commercial use with credit; Lumbra sells a
 * commercial licence. Its files live under their own root, apart from the broadcasts'.
 */
export const LUMBRA_GIGABASE: Attribution = {
  by: "Lumbra's Gigabase",
  creator: "Michael Jansen",
  url: "https://lumbrasgigabase.com/en/",
  license: "CC BY-NC 4.0",
  licenseUrl: "https://creativecommons.org/licenses/by-nc/4.0/",
  changes:
    "Games normalised: comments, side lines and move marks removed, moves checked, correspondence games and games the Lichess broadcasts already have left out, players matched to FIDE ids and Wikidata.",
};

/** The attribution of a source's files. */
export const ATTRIBUTIONS: Record<HistorySource, Attribution> = {
  "lichess-broadcast": LICHESS_BROADCASTS,
  lumbra: LUMBRA_GIGABASE,
};

/** A game id of Lumbra's Gigabase: "L" and eleven characters (a broadcast game's has eight). */
export function lumbraGame(id: string): boolean {
  return /^L[A-Za-z0-9_-]{11}$/.test(id);
}

/** The source a game id belongs to. */
export function sourceOfGame(id: string): HistorySource {
  return lumbraGame(id) ? "lumbra" : "lichess-broadcast";
}

/**
 * A day as precise as the record is: "1972-07-11", "1972-07" or "1972" (old games often give
 * only the year), or "" where the game is undated.
 */
export type HistoryDay = string;

/** How precise a day is: day, month, year, or none. */
const isDay = (day: string) => {
  const at = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(+at) && at.toISOString().startsWith(day);
};

export function dayPrecision(day: HistoryDay): "day" | "month" | "year" | "none" {
  const year = /^\d{4}/.test(day);
  // The record has days no calendar knows ("2024-59-19"): as much of them as can be is kept.
  const month = year && /^-(0[1-9]|1[0-2])/.test(day.slice(4));
  const full = month && /^-\d\d$/.test(day.slice(7, 10)) && isDay(day.slice(0, 10));
  return full ? "day" : month ? "month" : year ? "year" : "none";
}

/** Directory shards a source's players are spread over, and header blocks its games are. */
export const PLAYER_SHARDS = 2048;
export const GAME_BLOCKS = 4096;
/** A player with fewer games than this has no files of their own: their directory shard holds them. */
export const OWN_FILE_GAMES = 10;

/** FNV-1a, 32 bits, over the text's UTF-8: the same number in the importer and the browser. */
export function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) {
    h ^= byte;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** The directory shard a player is listed in. */
export function shardOf(pid: string, shards: number): number {
  return fnv1a(pid) % shards;
}

/** The header block a game's header is in. */
export function blockOf(gid: string, blocks: number): number {
  return fnv1a(gid) % blocks;
}

/** The names of the files, from the root down. */
export const historyKeys = {
  players: (root: string) => `${root}/players.json`,
  games: (root: string) => `${root}/games.json`,
  shard: (root: string, shard: number, hash: string) => `${root}/d/${shard}.${hash}.json`,
  list: (root: string, pid: string, hash: string) => `${root}/p/${pid}.${hash}.json`,
  stats: (root: string, pid: string, hash: string) => `${root}/s/${pid}.${hash}.json`,
  round: (root: string, round: string, hash: string) => `${root}/r/${round}.${hash}.json`,
  block: (root: string, block: number, hash: string) => `${root}/h/${block}.${hash}.json`,
};

/** A manifest: the hash of every file of its kind, by shard or block number. */
export interface HistoryManifest {
  v: 1;
  kind: "players" | "games";
  source: HistorySource;
  /** When it was built, ISO. */
  built: string;
  games: number;
  players: number;
  /** Months covered, "2020-01" to "2026-10". */
  from: string;
  to: string;
  hashes: string[];
  attribution: Attribution;
}

/**
 * A player's result in one game: won, drawn, lost, or not known (a game broadcast without its
 * result).
 */
export type HistoryResult = "w" | "d" | "l" | "u";

/** How fast a game was played, as FIDE classes it: standard, rapid, blitz, or not known. */
export type HistorySpeed = "s" | "r" | "b" | "";

/**
 * One game in a player's list, as an array to keep the file small:
 * [game id, day, colour (0 White, 1 Black), opponent (index into `o`, -1 unknown), result,
 * ECO code, plies, round (index into `r`), own Elo (0 unknown), opponent's Elo, opening
 * (index into `op`, -1 unknown), speed, and, for a game that does not count, its mark
 * (`GameMark`)]. Readers that know no mark read the first twelve and are none the worse.
 */
export type ListRow = [
  string,
  string,
  0 | 1,
  number,
  HistoryResult,
  string,
  number,
  number,
  number,
  number,
  number,
  HistorySpeed,
  GameMark?,
];

/**
 * A game that is on record but does not count towards a player's score or peak:
 * "e", played as an exhibition (a simul, a show match, an exhibition event);
 * "s", not a game at all but the moves that lead to the set position an exhibition was played
 * from (Casablanca Chess starts each game from a famous game's position, and the broadcast keeps
 * only the moves up to it), or a famous old game shown again in a broadcast.
 */
export type GameMark = "e" | "s";

/**
 * Someone a player has met: [player id, name, title, picture]. The picture is a Commons
 * thumbnail as `commonsPicture` reads it, where Wikidata has one of them.
 */
export type ListPerson = [string, string, string, string?];
/** A round: [round id, round name, hash of its moves file, event (index into `e`)]. */
export type ListRound = [string, string, string, number];

/** Who a player is, as the history knows them. */
export interface HistoryPlayer {
  id: string;
  /** As the games write it: "Carlsen, Magnus". */
  name: string;
  fide?: number;
  /** The person on Wikidata, "Q1001", where the FIDE id (or, for the dead, the name) leads there. */
  qid?: string;
  title?: string;
  /** The federation, where a game says it. */
  fed?: string;
  /**
   * Known by name alone: no game gave a FIDE id. Such a player is never merged with another
   * of the same name unless the name is rare enough to be one person (`scripts/history`).
   */
  unresolved?: true;
  /** A FIDE player of exactly this name, who may be the same person; not merged. */
  maybe?: string;
}

/** One player's games, newest first. */
export interface PlayerList {
  v: 1;
  player: HistoryPlayer;
  o: ListPerson[];
  e: string[];
  r: ListRound[];
  op: string[];
  g: ListRow[];
  attribution: Attribution;
}

/** Counts of one slice of a player's games: [games, won, drawn, lost]. */
export type Tally = [number, number, number, number];

/** A player's numbers, small enough to come before the list. */
export interface PlayerStats {
  v: 1;
  player: HistoryPlayer;
  /** The games that count: every one on record but those marked (`GameMark`). */
  all: Tally;
  /** Games on record that do not count, where there are any: exhibitions and set positions. */
  marked?: number;
  /** First and last day on record. */
  first: string;
  last: string;
  /** The highest Elo two classical games or more gave the player, and the first day of it. */
  peak?: [number, string];
  years: [number, ...Tally][];
  /** White first, then Black. */
  colours: [Tally, Tally];
  speeds: [HistorySpeed, ...Tally][];
  /** By opening family ("Sicilian Defense"), most played first. */
  openings: [string, ...Tally][];
  /** Most met first: [player id, name, ...tally]. */
  opponents: [string, string, ...Tally][];
}

/** A player in a directory shard: their files' hashes, or their few games themselves. */
export interface ShardEntry {
  n: number;
  name: string;
  title?: string;
  unresolved?: true;
  list?: string;
  stats?: string;
  games?: Omit<PlayerList, "v" | "attribution">;
}

export interface DirectoryShard {
  v: 1;
  shard: number;
  players: Record<string, ShardEntry>;
}

/**
 * One round's moves: [game id, White's id, Black's id, result, moves in SAN separated by
 * spaces, clocks (seconds left after each move, -1 unknown) or null, engine judgements (pawns;
 * a mate as a thousand less the moves to it) or null].
 */
export type RoundGame = [string, string, string, string, string, number[] | null, number[] | null];

export interface RoundFile {
  v: 1;
  round: string;
  name: string;
  event: string;
  /** Where the round is on Lichess. */
  url?: string;
  g: RoundGame[];
  attribution: Attribution;
}

/**
 * One game's header in a block, by game id:
 * [day, White's id, White's name, White's title, White's Elo, Black's id, Black's name,
 * Black's title, Black's Elo, result, ECO, opening, event (index into the block's `e`), round
 * name, round id, round file hash, plies, speed, and the game's mark where it has one
 * (`GameMark`)]. The game on Lichess is its round's address and the game id.
 */
export type BlockHeader = [
  string,
  string,
  string,
  string,
  number,
  string,
  string,
  string,
  number,
  string,
  string,
  string,
  number,
  string,
  string,
  string,
  number,
  HistorySpeed,
  GameMark?,
];

export interface HeaderBlock {
  v: 1;
  block: number;
  e: string[];
  g: Record<string, BlockHeader>;
  attribution: Attribution;
}

/** A player's game, read out of the list's arrays. */
export interface HistoryGame {
  id: string;
  day: string;
  year: number;
  colour: 0 | 1;
  opponent?: { id: string; name: string; title?: string; picture?: string };
  result: HistoryResult;
  eco: string;
  opening: string;
  family: string;
  plies: number;
  own?: number;
  theirs?: number;
  speed: HistorySpeed;
  event: string;
  round: { id: string; name: string; hash: string };
  /** Played as an exhibition, or only a set position: on record, but not counted. */
  mark?: GameMark;
  /** Other records of the same game, which are not listed again (`mergeGames`). */
  copies?: string[];
}

/** "Sicilian Defense: Najdorf Variation" belongs to the "Sicilian Defense". */
export function openingFamily(name: string): string {
  return name.split(":")[0]!.trim();
}

/**
 * "1st 3-0 Thu 27th Nov 2025": how the record files a blitz event played online, under its clock
 * and its day and with no pace of its own, which would leave it counted as classical.
 */
const ONLINE_BLITZ = /^\d+(st|nd|rd|th) [1-5]-[0-3] (Mon|Tue|Wed|Thu|Fri|Sat|Sun)/;

/**
 * Events the large record files as classical that were not: the online tours, the leagues and
 * shows of rapid and blind chess, and Fischer Random. By their names, as it has no better mark;
 * without this a player's "classical" record against another is mostly online rapid.
 */
const BLITZ = /\b(blitz|bl|bullet|titled|speed|playchess|showdown g0?5)\b/i;
const RAPID =
  /\b(rapid(?! city)|rap|active|blindfold|pro league|showdown|carlsen (inv|tour|chess tour)|legends of chess|lindores|chessable|opera euro|new in chess classic|nic classic|skilling|airthings|aimchess|goldmoney|ftx|crypto cup|meltwater|champions chess tour|cct|julius baer|gen ?cup|oslo esports|charity cup|ai cup|crunch ?labs?|cgc|mrdodgy|dm carlsen|magnus-alireza|champions battle|esports world cup|checkmate|play live|cap d'agde|bnbank|fischer random|chess ?960|clutch)\b/i;
/** One player against many at once, or a show with rules of its own, is a game of no pace. */
const SIMUL = /\b(simul|vs\.? challengers|ultimate moves)\b/i;

/** The pace a game was played at, by its event's name where the record files it as classical. */
export function paceOf(event: string, speed: HistorySpeed): HistorySpeed {
  if (speed !== "s") return speed;
  return BLITZ.test(event) ? "b" : RAPID.test(event) ? "r" : SIMUL.test(event) ? "" : speed;
}

/** The games of a list, as objects. */
export function gamesOf(list: Pick<PlayerList, "o" | "e" | "r" | "op" | "g">): HistoryGame[] {
  return list.g.map(
    ([id, day, colour, opp, result, eco, plies, r, own, theirs, op, speed, mark]) => {
      const person = list.o[opp];
      const round = list.r[r]!;
      const opening = list.op[op] ?? "";
      const event = list.e[round[3]] ?? "";
      const online = ONLINE_BLITZ.test(event);
      return {
        id,
        day,
        year: Number(day.slice(0, 4)),
        colour,
        ...(person && {
          opponent: {
            id: person[0],
            name: person[1],
            ...(person[2] && { title: person[2] }),
            ...(person[3] && { picture: person[3] }),
          },
        }),
        result,
        eco,
        opening,
        family: opening ? openingFamily(opening) : "",
        plies,
        ...(own && { own }),
        ...(theirs && { theirs }),
        speed: online ? "b" : paceOf(event, speed),
        event: online ? "" : event,
        round: { id: round[0], name: round[1], hash: round[2] },
        ...(mark && { mark }),
      };
    },
  );
}

/** The first and the last day a written day can mean: "2026-03" is any day of that March. */
function daysOf(day: string): [number, number] {
  const [y, m, d] = day.split("-").map(Number) as [number, number?, number?];
  const from = Date.UTC(y, (m || 1) - 1, d || 1);
  const to = d && m ? from : m ? Date.UTC(y, m, 0) : Date.UTC(y, 11, 31);
  return [from / DAY, to / DAY];
}

/** How many days two written days are apart at the least: 0 where they can be the same. */
export function daysApart(a: string, b: string): number {
  const [x, y] = [daysOf(a), daysOf(b)];
  return Math.max(0, x[0] - y[1], y[0] - x[1]);
}

/** An event lasts this long at most, so far a game's day can be its event's first day instead. */
const EVENT_DAYS = 45;

/**
 * Three or more slow games of one event on one day: it is the event's day, not the games'. Only
 * its month is then said.
 */
function withoutEventDays(games: HistoryGame[]): HistoryGame[] {
  const at = (g: HistoryGame) => `${g.event}|${g.day}`;
  const on = new Map<string, number>();
  for (const g of games)
    if (g.speed === "s" && g.event && g.day.length > 7) on.set(at(g), (on.get(at(g)) ?? 0) + 1);
  return games.map((g) =>
    g.speed === "s" && (on.get(at(g)) ?? 0) > 2 ? { ...g, day: g.day.slice(0, 7) } : g,
  );
}

const sameLine = (a: HistoryGame, b: HistoryGame) => !a.eco || !b.eco || a.eco === b.eco;

/**
 * A player's games from the broadcasts and from the large record as one list, newest first, each
 * game once. Both hold many of the same games, and the record often dates one by its event or
 * only by its year: the same opponent, colour, result, opening and length within an event's time
 * is one game. The broadcast's is kept, with the closer day of the two.
 */
export function mergeGames(broadcasts: HistoryGame[], record: HistoryGame[]): HistoryGame[] {
  const key = (g: HistoryGame) => `${g.opponent?.id}|${g.colour}|${g.result}`;
  const shown = withoutEventDays(broadcasts);
  const others = new Map<string, HistoryGame[]>();
  for (const g of withoutEventDays(record)) {
    const list = others.get(key(g));
    if (list) list.push(g);
    else others.set(key(g), [g]);
  }
  const taken = new Set<string>();
  const out = shown.map((g) => {
    if (!g.opponent?.id || !g.day) return g;
    const copy = (others.get(key(g)) ?? [])
      .filter(
        (o) =>
          !taken.has(o.id) &&
          o.day &&
          Math.abs(o.plies - g.plies) < 2 &&
          sameLine(o, g) &&
          daysApart(o.day, g.day) <= EVENT_DAYS,
      )
      .sort((x, y) => daysApart(x.day, g.day) - daysApart(y.day, g.day))[0];
    if (!copy) return g;
    taken.add(copy.id);
    return { ...g, copies: [copy.id], day: copy.day.length > g.day.length ? copy.day : g.day };
  });
  // Which events the broadcasts showed, and whom the player drew there.
  const drawn = new Set(
    broadcasts.filter((g) => g.result === "d").map((g) => `${g.event}|${g.opponent?.id}`),
  );
  for (const list of others.values()) {
    const kept: HistoryGame[] = [];
    for (const g of list) {
      if (taken.has(g.id)) continue;
      // The record holds some games twice itself, under two spellings of the event.
      const twin = kept.find(
        (o) =>
          g.plies >= 40 &&
          o.plies === g.plies &&
          !!g.eco &&
          o.eco === g.eco &&
          !!g.opponent?.id &&
          o.event !== g.event &&
          !!g.day &&
          !!o.day &&
          !daysApart(o.day, g.day),
      );
      if (twin) {
        twin.copies = [...(twin.copies ?? []), g.id];
        if (g.day.length > twin.day.length) twin.day = g.day;
        continue;
      }
      // A slow game the broadcast of its event does not have, after a draw there: the quick game
      // that broke the tie, which the record files with the slow ones.
      const broke = g.speed === "s" && drawn.has(`${g.event}|${g.opponent?.id}`);
      kept.push(broke ? { ...g, speed: "" } : { ...g });
    }
    out.push(...kept);
  }
  const round = (g: HistoryGame) => Number.parseFloat(g.round.name) || 0;
  return out.sort((x, y) =>
    x.day === y.day
      ? x.event.localeCompare(y.event) || round(y) - round(x)
      : x.day < y.day
        ? 1
        : -1,
  );
}

/** Add one result to a tally. */
export function tally(t: Tally, result: HistoryResult): void {
  t[0]++;
  if (result === "w") t[1]++;
  else if (result === "d") t[2]++;
  else if (result === "l") t[3]++;
}

const blank = (): Tally => [0, 0, 0, 0];

/** How many of each, most first, ties by name. */
function ranked<K>(map: Map<K, Tally>, key: (k: K) => string): [K, Tally][] {
  return [...map].sort((a, b) => b[1][0] - a[1][0] || key(a[0]).localeCompare(key(b[0])));
}

/**
 * A player's numbers from their games: written by the importer as the stats file, and worked
 * out again in the browser for whatever the filters leave. A marked game (an exhibition, a set
 * position) counts for nothing but the days on record and the number of marked games.
 */
export function statsOf(
  player: HistoryPlayer,
  games: HistoryGame[],
  limits: { openings?: number; opponents?: number } = {},
): PlayerStats {
  const all = blank();
  const years = new Map<number, Tally>();
  const colours: [Tally, Tally] = [blank(), blank()];
  const speeds = new Map<HistorySpeed, Tally>();
  const openings = new Map<string, Tally>();
  const opponents = new Map<string, Tally>();
  const names = new Map<string, string>();
  const elos = new Map<number, { n: number; years: Map<number, { n: number; day: string }> }>();
  let first = "";
  let last = "";
  let marked = 0;
  const add = <K>(map: Map<K, Tally>, key: K, result: HistoryResult) => {
    let t = map.get(key);
    if (!t) map.set(key, (t = blank()));
    tally(t, result);
  };
  for (const g of games) {
    // An undated game (an old one, day "") counts, but says nothing of when.
    if (g.day && (!first || g.day < first)) first = g.day;
    if (g.day > last) last = g.day;
    if (g.mark) {
      marked++;
      continue;
    }
    tally(all, g.result);
    add(years, g.year, g.result);
    tally(colours[g.colour], g.result);
    add(speeds, g.speed, g.result);
    if (g.family) add(openings, g.family, g.result);
    // An opponent without a page of their own (a name too rare in the record, or too thin to
    // tell people apart) has no id, and is no one to count games against.
    if (g.opponent?.id) {
      add(opponents, g.opponent.id, g.result);
      names.set(g.opponent.id, g.opponent.name);
    }
    if (g.own && g.speed === "s" && g.day) {
      let seen = elos.get(g.own);
      if (!seen) elos.set(g.own, (seen = { n: 0, years: new Map() }));
      seen.n++;
      const y = seen.years.get(g.year);
      seen.years.set(g.year, { n: (y?.n ?? 0) + 1, day: y && y.day < g.day ? y.day : g.day });
    }
  }
  // The peak is classical: an online event writes the site's own rating ("3358" for a blitz
  // player on Chess.com), which is not FIDE's. And a board operator's slip writes a rating once;
  // a rating the player really had is written at every game of an event, so it takes two. Its
  // day is the first of the year most of those games were played in: an old source that wrote a
  // later rating on a game or two of 1971 does not make it Karpov's peak of 1971.
  let peak: [number, string] | undefined;
  for (const [elo, { n, years }] of elos) {
    if (!(n >= 2 || elos.size === 1) || (peak && elo <= peak[0])) continue;
    const most = [...years].sort((a, b) => b[1].n - a[1].n || a[0] - b[0])[0]![1];
    peak = [elo, most.day];
  }
  return {
    v: 1,
    player,
    all,
    ...(marked && { marked }),
    first,
    last,
    ...(peak && { peak }),
    years: [...years].sort((a, b) => b[0] - a[0]).map(([y, t]) => [y, ...t]),
    colours,
    speeds: ranked(speeds, String).map(([s, t]) => [s, ...t]),
    openings: ranked(openings, String)
      .slice(0, limits.openings ?? Infinity)
      .map(([o, t]) => [o, ...t]),
    opponents: ranked(opponents, (id) => names.get(id) ?? id)
      .slice(0, limits.opponents ?? Infinity)
      .map(([id, t]) => [id, names.get(id) ?? id, ...t]),
  };
}

/** What a player's games are narrowed to. Each part left out lets everything through. */
export interface HistoryFilter {
  year?: number;
  colour?: 0 | 1;
  result?: HistoryResult;
  family?: string;
  opponent?: string;
  speed?: HistorySpeed;
}

export function filterGames(games: HistoryGame[], f: HistoryFilter): HistoryGame[] {
  return games.filter(
    (g) =>
      (f.year === undefined || g.year === f.year) &&
      (f.colour === undefined || g.colour === f.colour) &&
      (f.result === undefined || g.result === f.result) &&
      (f.family === undefined || g.family === f.family) &&
      (f.opponent === undefined || g.opponent?.id === f.opponent) &&
      (f.speed === undefined || g.speed === f.speed),
  );
}

/** A score in chess's way: wins and half the draws, "6½". */
export function scoreOf(t: Tally): string {
  const whole = t[1] + Math.floor(t[2] / 2);
  return t[2] % 2 ? (whole ? `${whole}½` : "½") : String(whole);
}

// ---------------------------------------------------------------------------------------------
// People

/**
 * Chess people from Wikidata (CC0), with their picture on Wikimedia Commons where there is one:
 * every human Wikidata knows as a chess player, by occupation, FIDE id or chessgames.com id, who
 * has an article on some Wikipedia. Kept beside the games, under a root of their own:
 *
 *     chess/wikidata-people/v1/people.json          manifest: the shards' hashes
 *     chess/wikidata-people/v1/q/<shard>.<hash>.json  the people whose id falls in the shard
 *
 * A person's id is the one the app uses for players: `fide-<id>` where Wikidata has their FIDE
 * id, so that a page already known keeps its address, and `wd-<QID>` for the rest (the great
 * players of before FIDE's ids), which the older games will be attached to.
 */
export const PEOPLE_ROOT = "chess/wikidata-people/v1";
export const PEOPLE_SHARDS = 256;

export const peopleKeys = {
  manifest: (root: string) => `${root}/people.json`,
  shard: (root: string, shard: number, hash: string) => `${root}/q/${shard}.${hash}.json`,
};

/** Where Wikidata and Commons are credited, on every people file. */
export const WIKIDATA_PEOPLE: Attribution = {
  by: "Wikidata",
  url: "https://www.wikidata.org/",
  license: "CC0 1.0",
  licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
  changes:
    "Pictures from Wikimedia Commons, each under its own licence, named with its author beside it.",
};

/** One person, as the pages show them. */
export interface PersonCard {
  /** Wikidata's id: "Q41314". */
  q: string;
  /** Their name as English writes it: "Bobby Fischer". */
  name: string;
  /** The family name, for headings and short labels: "Fischer". */
  family?: string;
  fide?: number;
  born?: number;
  died?: number;
  /** A two-letter country, as the app's flags are filed. */
  country?: string;
  /** The highest chess title Wikidata gives them: "GM". */
  title?: string;
  /** A Commons thumbnail (`commonsPicture`), and who made it under which licence. */
  picture?: string;
  credit?: string;
  /** Their article on the English Wikipedia, or on another where English has none. */
  wiki?: string;
}

export interface PeopleShard {
  v: 1;
  shard: number;
  people: Record<string, PersonCard>;
  attribution: Attribution;
}

export interface PeopleManifest {
  v: 1;
  kind: "people";
  built: string;
  people: number;
  hashes: string[];
  attribution: Attribution;
}

/**
 * Where Commons keeps its thumbnails (its API hands them out on `thumb.wikimedia.org`, older
 * addresses are on `upload.wikimedia.org`); files keep only what comes after it.
 */
export const COMMONS_THUMBS = "https://thumb.wikimedia.org/wikipedia/commons/thumb/";
const OLD_THUMBS = "https://upload.wikimedia.org/wikipedia/commons/thumb/";

/** A picture as the files keep it, made whole again. */
export function commonsPicture(picture: string): string {
  return /^https?:\/\//.test(picture) ? picture : `${COMMONS_THUMBS}${picture}`;
}

/** A Commons thumbnail as the files keep it: without the part every one of them shares. */
export function shortPicture(url: string): string {
  for (const base of [COMMONS_THUMBS, OLD_THUMBS])
    if (url.startsWith(base)) return url.slice(base.length);
  return url;
}
