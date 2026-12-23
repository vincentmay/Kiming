/**
 * Lumbra's canonical games to the files the app reads, under their own root (`chess/lumbra/v1`),
 * in the broadcasts' layout (`@bearing/domain/chess-history`): a player's page reads both roots
 * and shows one career, a game's id says which root it is in.
 *
 * Three passes over the canonical parts:
 *
 * 0. The broadcasts' archive (phase A): the games it already has, to leave out here; and which
 *    opening each ECO code is, as Lichess names it, since Lumbra gives the code alone.
 * 1. Every seat of every game, for identity (`lumbra-identity.ts`).
 * 2. A part (a year) at a time: each seat's player, the games already in the broadcasts and the
 *    copies Lumbra has under two spellings of a name left out, the moves packed a few hundred
 *    games to a file (an event's games together, small events sharing a file), and what the lists
 *    and headers need kept in columns.
 *
 * Then the players' lists (no stats files: the page works the numbers out from both lists), the
 * directory shards, the header blocks, the manifests, the search rows and the order the upload
 * goes in: the best-known players first.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import zlib from "node:zlib";
import {
  type BlockHeader,
  type DirectoryShard,
  type GameMark,
  type HeaderBlock,
  type HistoryManifest,
  type HistoryPlayer,
  LUMBRA_GIGABASE,
  type ListPerson,
  type ListRound,
  type ListRow,
  OWN_FILE_GAMES,
  type PlayerList,
  type RoundFile,
  type RoundGame,
  blockOf,
  fnv1a,
  commonsPicture,
  historyKeys,
  historyRoot,
  openingFamily,
  shardOf,
} from "@bearing/domain/chess-history";
import { foldText } from "@bearing/domain";
import { type SearchRow, displayName, markOf } from "./build.ts";
import type { CanonicalGame } from "./canonical.ts";
import { nameSlug } from "./identity.ts";
import { LumbraIdentity, type How, eventKey, knownOf } from "./lumbra-identity.ts";
import type { LumbraGame, LumbraSide } from "./lumbra.ts";
import { type WikiPerson, akaFor, cardOf } from "./people.ts";
import { IMMUTABLE, PackWriter, SHORT, contentHash, json } from "./store.ts";
import { DAY } from "@bearing/domain/days";

export const LUMBRA_ROOT = historyRoot("lumbra");
/** Directory shards and header blocks: some 300 players and 700 games each. */
export const LUMBRA_SHARDS = 4096;
export const LUMBRA_BLOCKS = 16384;
/** Games a moves file holds at most. */
export const PACK_GAMES = 250;
/** Games a player known by name alone needs for a page of their own, and to be found by search. */
export const NAME_PAGE = 20;
export const NAME_SEARCH = 100;
/** Games a FIDE player who is no person of note needs to be found by search (as for phase A). */
export const FIDE_SEARCH = 10;
/** The first year of FIDE's ratings: an Elo written on an older game is someone's estimate. */
export const RATED_FROM = 1970;

/** The world champions, the first whose files go up: FIDE's and the women's, by Wikidata name. */
export const CHAMPIONS = [
  "Wilhelm Steinitz",
  "Emanuel Lasker",
  "José Raúl Capablanca",
  "Alexander Alekhine",
  "Max Euwe",
  "Mikhail Botvinnik",
  "Vasily Smyslov",
  "Mikhail Tal",
  "Tigran Petrosian",
  "Boris Spassky",
  "Bobby Fischer",
  "Anatoly Karpov",
  "Garry Kasparov",
  "Vladimir Kramnik",
  "Viswanathan Anand",
  "Magnus Carlsen",
  "Ding Liren",
  "Gukesh Dommaraju",
  "Alexander Khalifman",
  "Ruslan Ponomariov",
  "Rustam Kasimdzhanov",
  "Veselin Topalov",
  "Paul Morphy",
  "Adolf Anderssen",
  "Vera Menchik",
  "Lyudmila Rudenko",
  "Elisaveta Bykova",
  "Olga Rubtsova",
  "Nona Gaprindashvili",
  "Maia Chiburdanidze",
  "Xie Jun",
  "Susan Polgar",
  "Zhu Chen",
  "Antoaneta Stefanova",
  "Xu Yuhua",
  "Alexandra Kosteniuk",
  "Hou Yifan",
  "Anna Ushenina",
  "Mariya Muzychuk",
  "Tan Zhongyi",
  "Ju Wenjun",
];

/** Correspondence games: Lumbra's "OTB Complete" has them too, marked; they are not over the board. */
export function correspondence(g: Pick<LumbraGame, "mode" | "event">): boolean {
  return /^corr/i.test(g.mode ?? "") || /^corr\b/i.test(g.event ?? "");
}

const BLITZ = /\b(blitz\w*|bullet|lightning|armageddon|speed ?chess|schnellschach-?blitz)\b/i;
const RAPID =
  /\b(rapid\w*|quick ?play|quickplay|schnellschach|semi-?rapid|active ?chess|tie-?breaks?|play-?off)\b/i;

/**
 * FIDE's class of a Lumbra game: its control where Lumbra gives one, else the event's name
 * ("World Blitz", "Rapidplay"), else standard, as chess databases take a game of an
 * over-the-board event to be unless they are told otherwise.
 */
export function speedOfLumbra(g: Pick<LumbraGame, "speed" | "event">): "s" | "r" | "b" {
  if (g.speed) return g.speed;
  if (g.event && BLITZ.test(g.event)) return "b";
  if (g.event && RAPID.test(g.event)) return "r";
  return "s";
}

const yearOf = (date: string | null) => (date ? Number(date.slice(0, 4)) || 0 : 0);
const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY;
const family = (name: string) =>
  foldText(name.split(",")[0] ?? "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .at(-1) ?? "";
const short = (text: string) => createHash("sha1").update(text).digest("base64url").slice(0, 12);
/** A name Lumbra gives, or nothing where it says it does not know. */
const known = (text: string | null) =>
  text && !/^(unknown|\?+|-+)$/i.test(text.trim()) ? text : undefined;

async function* lines<T>(file: string): AsyncGenerator<T> {
  const rl = readline.createInterface({
    input: fs.createReadStream(file, { highWaterMark: 1 << 20 }).pipe(zlib.createGunzip()),
    crlfDelay: Infinity,
  });
  for await (const line of rl) if (line) yield JSON.parse(line) as T;
}

// ---------------------------------------------------------------------------------------------
// Phase A: what the broadcasts already have, and the openings' names

/** The broadcasts' games, to tell a game Lumbra has from them, and the names of the openings. */
export class Broadcasts {
  /** By the moves' hash: the day and both sides (FIDE id or family name) of each game. */
  private byMoves = new Map<string, [number, string, string, string, string][]>();
  /** By pairing (family names) and the first twenty plies: the day and the moves. */
  private byStart = new Map<string, [number, string][]>();
  /** By ECO code: the opening families Lichess named, counted. */
  private openings = new Map<string, Map<string, number>>();
  games = 0;

  add(g: Pick<CanonicalGame, "date" | "white" | "black" | "moves" | "eco" | "opening">): void {
    this.games++;
    if (g.eco && g.opening) {
      let m = this.openings.get(g.eco);
      if (!m) this.openings.set(g.eco, (m = new Map()));
      const fam = openingFamily(g.opening);
      m.set(fam, (m.get(fam) ?? 0) + 1);
    }
    if (!g.date) return;
    const day = dayNumber(g.date);
    const key = short(g.moves);
    let list = this.byMoves.get(key);
    if (!list) this.byMoves.set(key, (list = []));
    list.push([
      day,
      String(g.white.fide ?? ""),
      family(g.white.name),
      String(g.black.fide ?? ""),
      family(g.black.name),
    ]);
    const start = `${family(g.white.name)}|${family(g.black.name)}|${short(g.moves.split(" ").slice(0, 20).join(" "))}`;
    let days = this.byStart.get(start);
    if (!days) this.byStart.set(start, (days = []));
    days.push([day, g.moves]);
  }

  /**
   * Whether the broadcasts have this game: the same moves within two days by the same pairing
   * (each side the same FIDE id or family name), or the same pairing within a day where one
   * record is the other cut short, twenty plies or more of it (a board that stopped relaying).
   */
  has(g: Pick<LumbraGame, "date" | "white" | "black" | "moves">): "moves" | "start" | undefined {
    if (!g.date || g.date.length < 10) return undefined;
    const day = dayNumber(g.date);
    const [wf, bf] = [family(g.white.name), family(g.black.name)];
    const side = (fide: number | undefined, fam: string, theirFide: string, theirFam: string) =>
      (fide && String(fide) === theirFide) || fam === theirFam;
    for (const [d, wfide, wfam, bfide, bfam] of this.byMoves.get(short(g.moves)) ?? [])
      if (
        Math.abs(d - day) <= 2 &&
        side(g.white.fide, wf, wfide, wfam) &&
        side(g.black.fide, bf, bfide, bfam)
      )
        return "moves";
    const days = this.byStart.get(
      `${wf}|${bf}|${short(g.moves.split(" ").slice(0, 20).join(" "))}`,
    );
    const within = (a: string, b: string) => a === b || b.startsWith(`${a} `);
    if (
      days?.some(
        ([d, moves]) =>
          Math.abs(d - day) <= 1 && (within(moves, g.moves) || within(g.moves, moves)),
      )
    )
      return "start";
    return undefined;
  }

  /** Let go of the games, keeping the openings' names. */
  release(): void {
    this.byMoves.clear();
    this.byStart.clear();
  }

  /**
   * The opening family an ECO code stands for, where nine of ten broadcast games of the code or
   * more were given that family by Lichess: "B90" is the Sicilian Defense; "A00" is no one family.
   */
  openingOf(eco: string | null): string {
    if (!eco) return "";
    const m = this.openings.get(eco);
    if (!m) return "";
    let all = 0;
    let best = ["", 0] as [string, number];
    for (const [fam, n] of m) {
      all += n;
      if (n > best[1]) best = [fam, n];
    }
    return all >= 5 && best[1] >= 0.9 * all ? best[0] : "";
  }
}

export async function readBroadcasts(files: string[]): Promise<Broadcasts> {
  const b = new Broadcasts();
  for (const file of files) for await (const g of lines<CanonicalGame>(file)) b.add(g);
  return b;
}

/**
 * A part's games (sorted by event, day and round) in moves files whose names do not move when a
 * game is added or taken away elsewhere: an event of more than `PACK_GAMES` games has files of
 * its own (`<part>-e<event hash>-<n>`); smaller events share one of a fixed number of buckets
 * by their name's hash (`<part>-<bucket>`, about 75 to 150 games each). So a correction touches
 * the files of its own event, and not every file of its year after it.
 */
export function packsOf<T>(part: string, sorted: T[], eventOf: (t: T) => string): [string, T[]][] {
  const byEvent = new Map<string, T[]>();
  for (const t of sorted) {
    const e = eventOf(t);
    let list = byEvent.get(e);
    if (!list) byEvent.set(e, (list = []));
    list.push(t);
  }
  const small = [...byEvent].filter(([, list]) => list.length <= PACK_GAMES);
  const smallGames = small.reduce((n, [, list]) => n + list.length, 0);
  const buckets = 2 ** Math.ceil(Math.log2(Math.max(1, smallGames / 150)));
  const out: [string, T[]][] = [];
  const shared = new Map<number, T[]>();
  for (const [event, list] of byEvent) {
    if (list.length > PACK_GAMES) {
      const tag = fnv1a(event).toString(36);
      for (let at = 0, k = 0; at < list.length; at += PACK_GAMES, k++)
        out.push([`${part}-e${tag}-${k}`, list.slice(at, at + PACK_GAMES)]);
      continue;
    }
    const b = fnv1a(event) % buckets;
    let bucket = shared.get(b);
    if (!bucket) shared.set(b, (bucket = []));
    bucket.push(...list);
  }
  for (const [b, list] of [...shared].sort((x, y) => x[0] - y[0])) out.push([`${part}-${b}`, list]);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Columns: what is kept of each game between the passes, in typed arrays

class Strings {
  private map = new Map<string, number>();
  list: string[] = [];
  id(s: string): number {
    let i = this.map.get(s);
    if (i === undefined) {
      i = this.list.length;
      this.map.set(s, i);
      this.list.push(s);
    }
    return i;
  }
}

class Column {
  data: Int32Array;
  constructor(size = 1 << 20) {
    this.data = new Int32Array(size);
  }
  set(i: number, v: number): void {
    if (i >= this.data.length) {
      const bigger = new Int32Array(Math.ceil(this.data.length * 1.5) + i);
      bigger.set(this.data);
      this.data = bigger;
    }
    this.data[i] = v;
  }
  get(i: number): number {
    return this.data[i]!;
  }
}

const RESULTS = ["1-0", "0-1", "1/2-1/2", "*"] as const;
const SPEEDS = ["s", "r", "b", ""] as const;
const MARKS = [undefined, "e", "s"] as const;

export interface LumbraSummary {
  edition: string;
  built: string;
  /** Games in the canonical parts, and what happened to them. */
  read: number;
  correspondence: number;
  /** Games the broadcasts have: by the same moves, by the same start. */
  inBroadcasts: {
    moves: number;
    start: number;
    broadcastSource: number;
    broadcastSourceKept: number;
  };
  /** The same game twice in Lumbra, under two spellings of a name. */
  twice: number;
  kept: number;
  undated: number;
  marked: { e: number };
  /** Seats, by how their player was found. */
  seats: Record<How, number>;
  adopted: number;
  players: {
    all: number;
    people: number;
    fide: number;
    names: number;
    namesBelow: number;
    ownFiles: number;
    inline: number;
  };
  packs: number;
  objects: number;
  bytes: number;
  byKind: Record<string, { files: number; bytes: number }>;
  search: { rows: number; people: number; fide: number; names: number };
  /** Games of the best-known players, for checking against what is known of their careers. */
  careers: {
    id: string;
    name: string;
    games: number;
    from: string;
    to: string;
    byYear: Record<string, number>;
  }[];
}

/** The build: canonical parts in, the served pack, its summary, search rows and upload order out. */
export async function buildLumbra(opts: {
  parts: string[];
  broadcasts: string[];
  people: WikiPerson[];
  /** Phase A's search rows, to add the games here to. */
  searchA: SearchRow[];
  edition: string;
  out: string;
  log: (line: string) => void;
}): Promise<{
  summary: LumbraSummary;
  search: SearchRow[];
  order: string[];
  adoptions: { fide: number; id: string }[];
}> {
  const { parts, people, out, log, edition } = opts;
  const t0 = Date.now();
  const mb = () => (process.memoryUsage().heapUsed / 2 ** 20).toFixed(0);
  const lap = (what: string) =>
    log(`${what} (${((Date.now() - t0) / 1000).toFixed(0)} s, ${mb()} MB)`);

  // ---- Pass 0: the broadcasts ----
  const broadcasts = await readBroadcasts(opts.broadcasts);
  lap(`broadcasts: ${broadcasts.games} games read`);

  // ---- Pass 1: seats ----
  const identity = new LumbraIdentity(people.map(knownOf));
  let read = 0;
  let corr = 0;
  for (const file of parts)
    for await (const g of lines<LumbraGame>(file)) {
      read++;
      if (correspondence(g)) {
        corr++;
        continue;
      }
      const year = yearOf(g.date);
      const ev = eventKey(g.event, year);
      identity.see(g.white.name, g.white.fide, year, ev, g.white.elo);
      identity.see(g.black.name, g.black.fide, year, ev, g.black.elo);
    }
  lap(`seats: ${identity.size} names read from ${read} games (${corr} by correspondence)`);
  identity.close();
  lap(`identities settled: ${identity.adoptions().length} FIDE ids taken by people of note`);

  // ---- Pass 2: a part at a time ----
  const pack = new PackWriter(out);
  const byKind: LumbraSummary["byKind"] = {};
  const put = (kind: string, key: string, body: string, cache = IMMUTABLE) => {
    const before = pack.bytes;
    const count = pack.count;
    pack.put(key, body, cache);
    if (pack.count === count) return;
    const k = (byKind[kind] ??= { files: 0, bytes: 0 });
    k.files++;
    k.bytes += pack.bytes - before;
  };
  const pids = new Strings();
  pids.id(""); // 0: no one
  const names = new Strings();
  const titles = new Strings();
  titles.id("");
  const ecos = new Strings();
  ecos.id("");
  const days = new Strings();
  const events = new Strings();
  const roundNames = new Strings();
  roundNames.id("");
  const packIds: string[] = [];
  const packHashes: string[] = [];
  const gids: string[] = [];
  const col = {
    wp: new Column(),
    bp: new Column(),
    wn: new Column(),
    bn: new Column(),
    wt: new Column(),
    bt: new Column(),
    we: new Column(),
    be: new Column(),
    res: new Column(),
    eco: new Column(),
    day: new Column(),
    event: new Column(),
    round: new Column(),
    pack: new Column(),
    plies: new Column(),
    speed: new Column(),
    mark: new Column(),
  };
  const seats = Object.fromEntries(
    (
      [
        "fide",
        "adopted",
        "full",
        "undated",
        "event",
        "context",
        "fide-other",
        "name",
        "none",
      ] as How[]
    ).map((h) => [h, 0]),
  ) as Record<How, number>;
  const inBroadcasts = { moves: 0, start: 0, broadcastSource: 0, broadcastSourceKept: 0 };
  let twice = 0;
  let undated = 0;
  let marked = 0;
  let n = 0;
  /** What is kept of a game until its year is packed: the rest of the record is let go. */
  type Slim = Pick<
    LumbraGame,
    "game" | "date" | "round" | "result" | "moves" | "plies" | "eco" | "speed" | "event"
  > & {
    white: Pick<LumbraSide, "name" | "title" | "elo">;
    black: Pick<LumbraSide, "name" | "title" | "elo">;
  };
  const slim = (g: LumbraGame): Slim => ({
    game: g.game,
    date: g.date,
    round: g.round,
    result: g.result,
    moves: g.moves,
    plies: g.plies,
    eco: g.eco,
    speed: g.speed,
    event: g.event,
    white: { name: g.white.name, title: g.white.title, elo: g.white.elo },
    black: { name: g.black.name, title: g.black.title, elo: g.black.elo },
  });
  interface Kept {
    g: Slim;
    wp: number;
    bp: number;
    event: string;
  }
  for (const file of parts) {
    const kept: Kept[] = [];
    const seen = new Set<string>();
    const alike = new Map<string, [number, string][]>();
    for await (const g of lines<LumbraGame>(file)) {
      if (correspondence(g)) continue;
      const year = yearOf(g.date);
      const ev = eventKey(g.event, year);
      const w = identity.resolve(g.white.name, g.white.fide, year, ev, g.white.elo);
      const b = identity.resolve(g.black.name, g.black.fide, year, ev, g.black.elo);
      const fromBroadcast = g.origin === "LichessBroadcastAPI";
      if (fromBroadcast) inBroadcasts.broadcastSource++;
      if (year >= 2019) {
        const has = broadcasts.has(g);
        if (has) {
          inBroadcasts[has]++;
          continue;
        }
      }
      // One game under two spellings of a name: the same moves in the same year by the same
      // player (short games also by the same day and both family names).
      const keys =
        g.plies >= 30
          ? [w.pid, b.pid]
              .filter((p): p is string => !!p && !p.startsWith("name-"))
              .map((p) => `${year}|${p}|${short(g.moves)}`)
          : [];
      keys.push(
        `${g.date ?? ""}|${family(g.white.name)}|${family(g.black.name)}|${short(g.moves)}`,
      );
      // Or written down twice, a move apart somewhere: the same pairing, year and result, the
      // same first thirty plies, and as long within two plies (two sources of one game of Tal's
      // at Barcelona 1992, 123 plies each, one move transcribed otherwise).
      // A shorter game (twenty plies or more) only where it is as long, its first twenty plies
      // the same, and one record's day is the other's made more precise ("1988", "1988-10-01").
      const head = g.plies >= 40 ? 30 : g.plies >= 20 ? 20 : 0;
      const like = head
        ? `${head}|${year}|${family(g.white.name)}|${family(g.black.name)}|${g.result}|${short(g.moves.split(" ").slice(0, head).join(" "))}`
        : undefined;
      const others = like ? alike.get(like) : undefined;
      const day = g.date ?? "";
      const same = (p: number, d: string) =>
        head === 30
          ? Math.abs(p - g.plies) <= 2
          : p === g.plies && (d.startsWith(day) || day.startsWith(d));
      if (keys.some((k) => seen.has(k)) || others?.some(([p, d]) => same(p, d))) {
        twice++;
        continue;
      }
      for (const k of keys) seen.add(k);
      if (like) {
        if (others) others.push([g.plies, day]);
        else alike.set(like, [[g.plies, day]]);
      }
      if (fromBroadcast) inBroadcasts.broadcastSourceKept++;
      seats[w.how]++;
      seats[b.how]++;
      kept.push({
        g: slim(g),
        wp: w.pid ? pids.id(w.pid) : 0,
        bp: b.pid ? pids.id(b.pid) : 0,
        // An event Lumbra does not know ("Unknown") is named by its place, where there is one.
        event: known(g.event) ?? known(g.site) ?? "",
      });
    }
    // The moves, an event's games together, a few hundred to a file.
    kept.sort(
      (a, b) =>
        a.event.localeCompare(b.event) ||
        (a.g.date ?? "").localeCompare(b.g.date ?? "") ||
        (a.g.round ?? "").localeCompare(b.g.round ?? "", undefined, { numeric: true }) ||
        a.g.game.localeCompare(b.g.game),
    );
    const part = path.basename(file).replace(/\.ndjson\.gz$/, "");
    for (const [id, chunk] of packsOf(part, kept, (c) => c.event)) {
      const body: RoundFile = {
        v: 1,
        round: id,
        name: "",
        event: "",
        g: chunk.map((c): RoundGame => [
          c.g.game,
          pids.list[c.wp]!,
          pids.list[c.bp]!,
          c.g.result,
          c.g.moves,
          null,
          null,
        ]),
        attribution: LUMBRA_GIGABASE,
      };
      const text = json(body);
      const hash = contentHash(text);
      put("packs", historyKeys.round(LUMBRA_ROOT, id, hash), text);
      const p = packIds.push(id) - 1;
      packHashes.push(hash);
      for (const c of chunk) {
        const g = c.g;
        const year = yearOf(g.date);
        const rated = year >= RATED_FROM;
        const mark = markOf({
          broadcast: null,
          event: g.event,
          tour: null,
          result: g.result,
          clocks: [],
        });
        if (!g.date) undated++;
        if (mark) marked++;
        gids.push(g.game);
        col.wp.set(n, c.wp);
        col.bp.set(n, c.bp);
        col.wn.set(n, names.id(g.white.name));
        col.bn.set(n, names.id(g.black.name));
        col.wt.set(n, titles.id(g.white.title ?? ""));
        col.bt.set(n, titles.id(g.black.title ?? ""));
        col.we.set(n, rated ? (g.white.elo ?? 0) : 0);
        col.be.set(n, rated ? (g.black.elo ?? 0) : 0);
        col.res.set(n, RESULTS.indexOf(g.result));
        // The code itself ("B17"): some sources add a letter of their own ("B17e").
        col.eco.set(n, ecos.id(/^[A-E]\d\d/.exec(g.eco ?? "")?.[0] ?? ""));
        col.day.set(n, days.id(g.date ?? ""));
        col.event.set(n, events.id(c.event));
        col.round.set(n, roundNames.id(g.round ?? ""));
        col.pack.set(n, p);
        col.plies.set(n, g.plies);
        col.speed.set(n, SPEEDS.indexOf(speedOfLumbra(g)));
        col.mark.set(n, MARKS.indexOf(mark));
        n++;
      }
    }
    lap(`${part}: ${kept.length} games kept; ${n} in all`);
  }
  lap(`packs: ${packIds.length} (${((byKind.packs?.bytes ?? 0) / 1e6).toFixed(0)} MB)`);
  const adoptions = identity.adoptions();
  identity.release();
  broadcasts.release();

  // ---- Players ----
  const count = new Int32Array(pids.list.length);
  for (let i = 0; i < n; i++) {
    const w = col.wp.get(i);
    const b = col.bp.get(i);
    if (w) count[w]!++;
    if (b && b !== w) count[b]!++;
  }
  const personById = new Map(people.map((p) => [p.id, p]));
  /** Who has a page: everyone with a FIDE id or of note; a name alone needs `NAME_PAGE` games. */
  const paged = (pid: number) => {
    const id = pids.list[pid]!;
    return pid > 0 && (!id.startsWith("name-") || count[pid]! >= NAME_PAGE);
  };
  // Each player's games, as offsets into one array.
  const start = new Int32Array(pids.list.length + 1);
  for (let p = 0; p < pids.list.length; p++) start[p + 1] = start[p]! + (paged(p) ? count[p]! : 0);
  const fill = start.slice(0, -1);
  const games = new Int32Array(start[pids.list.length]!);
  for (let i = 0; i < n; i++) {
    const w = col.wp.get(i);
    const b = col.bp.get(i);
    if (w && paged(w)) games[fill[w]!++] = i;
    if (b && b !== w && paged(b)) games[fill[b]!++] = i;
  }
  const opening = new Map<number, string>();
  const openingOf = (eco: number) => {
    let o = opening.get(eco);
    if (o === undefined) opening.set(eco, (o = broadcasts.openingOf(ecos.list[eco]!)));
    return o;
  };

  /** Who a player is: a person's name as Wikidata has it, else the name most games give. */
  const who = new Map<number, HistoryPlayer>();
  const whoOf = (pid: number): HistoryPlayer => {
    let h = who.get(pid);
    if (h) return h;
    const id = pids.list[pid]!;
    const person = personById.get(id);
    const seen = new Map<string, number>();
    let title = "";
    let titled = "";
    for (let k = start[pid]!; k < start[pid + 1]!; k++) {
      const i = games[k]!;
      const white = col.wp.get(i) === pid;
      const name = names.list[(white ? col.wn : col.bn).get(i)]!;
      seen.set(name, (seen.get(name) ?? 0) + 1);
      const t = titles.list[(white ? col.wt : col.bt).get(i)]!;
      const day = days.list[col.day.get(i)]!;
      if (t && day >= titled) [title, titled] = [t, day];
    }
    let name = [...seen].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? id;
    if (person) {
      const fam = person.family ?? person.name.split(" ").at(-1)!;
      const given = person.name.endsWith(` ${fam}`) ? person.name.slice(0, -fam.length - 1) : "";
      name = given ? `${fam}, ${given}` : person.name;
    }
    const fide = id.startsWith("fide-") ? Number(id.slice(5)) : undefined;
    const maybe = id.startsWith("name-") ? identityMaybe(name) : undefined;
    h = {
      id,
      name,
      ...(fide && { fide }),
      ...(person && { qid: person.q }),
      ...((title || person?.title) && { title: title || person!.title }),
      ...(!fide && !person && { unresolved: true as const }),
      ...(maybe && { maybe }),
    };
    who.set(pid, h);
    return h;
  };
  // A FIDE player of exactly this name, where only one carries it: maybe the same person.
  const fideNames = new Map<string, Set<string>>();
  const identityMaybe = (name: string) => {
    const ids = fideNames.get(nameSlug(name));
    return ids?.size === 1 ? [...ids][0] : undefined;
  };
  for (let p = 1; p < pids.list.length; p++) {
    const id = pids.list[p]!;
    if (!id.startsWith("fide-") || !paged(p) || personById.has(id)) continue;
    const slug = nameSlug(whoOf(p).name);
    let set = fideNames.get(slug);
    if (!set) fideNames.set(slug, (set = new Set()));
    set.add(id);
  }

  lap("players: who they are, settled");
  const shards: DirectoryShard[] = Array.from({ length: LUMBRA_SHARDS }, (_, shard) => ({
    v: 1,
    shard,
    players: {},
  }));
  const playerCounts = {
    all: 0,
    people: 0,
    fide: 0,
    names: 0,
    namesBelow: 0,
    ownFiles: 0,
    inline: 0,
  };
  const listKey = new Map<number, string>();
  for (let p = 1; p < pids.list.length; p++) {
    const id = pids.list[p]!;
    if (!count[p]) continue;
    if (!paged(p)) {
      playerCounts.namesBelow++;
      continue;
    }
    playerCounts.all++;
    if (playerCounts.all % 50_000 === 0) lap(`  ${playerCounts.all} players written`);
    if (personById.has(id)) playerCounts.people++;
    else if (id.startsWith("fide-")) playerCounts.fide++;
    else playerCounts.names++;
    const player = whoOf(p);
    const mine = Array.from(games.subarray(start[p]!, start[p + 1]!));
    mine.sort((x, y) => {
      const a = days.list[col.day.get(x)]!;
      const b = days.list[col.day.get(y)]!;
      return (
        b.localeCompare(a) ||
        col.round.get(x) - col.round.get(y) ||
        gids[x]!.localeCompare(gids[y]!)
      );
    });
    const o: ListPerson[] = [];
    const e: string[] = [];
    const r: ListRound[] = [];
    const op: string[] = [];
    const oi = new Map<string, number>();
    const ei = new Map<number, number>();
    const ri = new Map<string, number>();
    const opi = new Map<string, number>();
    const at = <K>(map: Map<K, number>, key: K, add: () => number) => {
      let i = map.get(key);
      if (i === undefined) map.set(key, (i = add()));
      return i;
    };
    const rows: ListRow[] = mine.map((i) => {
      const colour: 0 | 1 = col.wp.get(i) === p ? 0 : 1;
      const them = colour === 0 ? col.bp.get(i) : col.wp.get(i);
      const theirName = names.list[(colour === 0 ? col.bn : col.wn).get(i)]!;
      const theirTitle = titles.list[(colour === 0 ? col.bt : col.wt).get(i)]!;
      // An opponent without a page is shown by the name the game gives, without an id.
      const oppKey = them && paged(them) ? pids.list[them]! : `~${theirName}`;
      const opp = at(oi, oppKey, () => {
        if (them && paged(them)) {
          const t = whoOf(them);
          const picture = personById.get(t.id)?.picture;
          const person: ListPerson = [t.id, t.name, t.title ?? ""];
          if (picture) person.push(picture);
          return o.push(person) - 1;
        }
        return o.push(["", theirName, theirTitle]) - 1;
      });
      const ev = at(ei, col.event.get(i), () => e.push(events.list[col.event.get(i)]!) - 1);
      const pk = col.pack.get(i);
      const rn = roundNames.list[col.round.get(i)]!;
      const ro = at(
        ri,
        `${pk}|${rn}|${ev}`,
        () => r.push([packIds[pk]!, rn, packHashes[pk]!, ev]) - 1,
      );
      const fam = openingOf(col.eco.get(i));
      const opening = fam ? at(opi, fam, () => op.push(fam) - 1) : -1;
      const res = RESULTS[col.res.get(i)]!;
      const mark = MARKS[col.mark.get(i)];
      return [
        gids[i]!,
        days.list[col.day.get(i)]!,
        colour,
        opp,
        res === "1/2-1/2"
          ? "d"
          : res === "*"
            ? "u"
            : (res === "1-0") === (colour === 0)
              ? "w"
              : "l",
        ecos.list[col.eco.get(i)]!,
        col.plies.get(i),
        ro,
        (colour === 0 ? col.we : col.be).get(i),
        (colour === 0 ? col.be : col.we).get(i),
        opening,
        SPEEDS[col.speed.get(i)]!,
        ...(mark ? [mark as GameMark] : []),
      ] as ListRow;
    });
    const body = { player, o, e, r, op, g: rows };
    const shard = shards[shardOf(id, LUMBRA_SHARDS)]!;
    const entry = {
      n: rows.length,
      name: player.name,
      ...(player.title && { title: player.title }),
      ...(player.unresolved && { unresolved: true as const }),
    };
    if (rows.length < OWN_FILE_GAMES) {
      playerCounts.inline++;
      shard.players[id] = { ...entry, games: body };
      continue;
    }
    playerCounts.ownFiles++;
    const list: PlayerList = { v: 1, ...body, attribution: LUMBRA_GIGABASE };
    const text = json(list);
    const hash = contentHash(text);
    const key = historyKeys.list(LUMBRA_ROOT, id, hash);
    put("players", key, text);
    listKey.set(p, key);
    shard.players[id] = { ...entry, list: hash };
  }
  lap(`players: ${JSON.stringify(playerCounts)}`);

  const shardHashes = shards.map((s) => {
    const body = json(s);
    const hash = contentHash(body);
    put("shards", historyKeys.shard(LUMBRA_ROOT, s.shard, hash), body);
    return hash;
  });

  // ---- Header blocks ----
  // A block at a time: eleven million headers at once would not fit in memory.
  const shown = (pid: number) => (pid && paged(pid) ? pids.list[pid]! : "");
  const blockOfGame = new Int32Array(n);
  const blockStart = new Int32Array(LUMBRA_BLOCKS + 1);
  for (let i = 0; i < n; i++) {
    const b = blockOf(gids[i]!, LUMBRA_BLOCKS);
    blockOfGame[i] = b;
    blockStart[b + 1]!++;
  }
  for (let b = 0; b < LUMBRA_BLOCKS; b++) blockStart[b + 1]! += blockStart[b]!;
  const blockFill = blockStart.slice(0, -1);
  const blockGames = new Int32Array(n);
  for (let i = 0; i < n; i++) blockGames[blockFill[blockOfGame[i]!]!++] = i;
  const blockHashes: string[] = [];
  for (let at = 0; at < LUMBRA_BLOCKS; at++) {
    const block: HeaderBlock = { v: 1, block: at, e: [], g: {}, attribution: LUMBRA_GIGABASE };
    const evs = new Map<number, number>();
    for (let k = blockStart[at]!; k < blockStart[at + 1]!; k++) {
      const i = blockGames[k]!;
      header(block, evs, i);
    }
    const body = json(block);
    const hash = contentHash(body);
    put("blocks", historyKeys.block(LUMBRA_ROOT, at, hash), body);
    blockHashes.push(hash);
  }
  function header(block: HeaderBlock, evs: Map<number, number>, i: number): void {
    const evId = col.event.get(i);
    let ev = evs.get(evId);
    if (ev === undefined) evs.set(evId, (ev = block.e.push(events.list[evId]!) - 1));
    const pk = col.pack.get(i);
    const mark = MARKS[col.mark.get(i)];
    block.g[gids[i]!] = [
      days.list[col.day.get(i)]!,
      shown(col.wp.get(i)),
      names.list[col.wn.get(i)]!,
      titles.list[col.wt.get(i)]!,
      col.we.get(i),
      shown(col.bp.get(i)),
      names.list[col.bn.get(i)]!,
      titles.list[col.bt.get(i)]!,
      col.be.get(i),
      RESULTS[col.res.get(i)]!,
      ecos.list[col.eco.get(i)]!,
      openingOf(col.eco.get(i)),
      ev,
      roundNames.list[col.round.get(i)]!,
      packIds[pk]!,
      packHashes[pk]!,
      col.plies.get(i),
      SPEEDS[col.speed.get(i)]!,
      ...(mark ? [mark as GameMark] : []),
    ] as BlockHeader;
  }
  let firstDay = "9999";
  let lastDay = "";
  for (const d of days.list)
    if (d) {
      if (d < firstDay) firstDay = d;
      if (d > lastDay) lastDay = d;
    }
  const manifest = (kind: HistoryManifest["kind"], hashes: string[]) =>
    json({
      v: 1,
      kind,
      source: "lumbra",
      built: new Date().toISOString(),
      games: n,
      players: playerCounts.all,
      from: firstDay.slice(0, 7),
      to: lastDay.slice(0, 7),
      hashes,
      attribution: LUMBRA_GIGABASE,
    } satisfies HistoryManifest);
  put("manifests", historyKeys.players(LUMBRA_ROOT), manifest("players", shardHashes), SHORT);
  put("manifests", historyKeys.games(LUMBRA_ROOT), manifest("games", blockHashes), SHORT);
  pack.close();
  lap(`${pack.count} files, ${(pack.bytes / 1e6).toFixed(0)} MB`);

  lap("blocks written");
  // ---- Search ----
  const search: SearchRow[] = [];
  const searchCounts = { rows: 0, people: 0, fide: 0, names: 0 };
  const lumbraGames = new Map<string, number>();
  for (let p = 1; p < pids.list.length; p++)
    if (paged(p)) lumbraGames.set(pids.list[p]!, count[p]!);
  const seenKeys = new Set<string>();
  for (const row of opts.searchA) {
    const add = lumbraGames.get(row.key) ?? 0;
    search.push(add ? { ...row, games: row.games + add } : row);
    seenKeys.add(row.key);
    if (row.person) searchCounts.people++;
    else searchCounts.fide++;
  }
  for (let p = 1; p < pids.list.length; p++) {
    const id = pids.list[p]!;
    if (!paged(p) || seenKeys.has(id)) continue;
    const c = count[p]!;
    const person = personById.get(id);
    if (person) {
      // Phase A's rows have every person of note; one missing there is added as it would be.
      const card = cardOf(person);
      search.push({
        key: id,
        name: person.name,
        handle: person.family ?? person.name,
        ...(card.title && { title: card.title }),
        ...(card.country && { country: card.country }),
        games: c,
        // As the broadcasts' build gives a person, so that search finds them by every name.
        person: {
          q: person.q,
          aka: akaFor(person),
          fame: person.links,
          ...(person.picture && { image: commonsPicture(person.picture) }),
          ...(person.picture && person.credit && { credit: person.credit }),
          ...(person.born && { born: person.born }),
          ...(person.died && { died: person.died }),
        },
      });
      searchCounts.people++;
      continue;
    }
    const player = whoOf(p);
    const isName = id.startsWith("name-");
    if (c < (isName ? NAME_SEARCH : FIDE_SEARCH)) continue;
    search.push({
      key: id,
      ...displayName(player.name),
      ...(player.title && { title: player.title }),
      games: c,
    });
    if (isName) searchCounts.names++;
    else searchCounts.fide++;
  }
  search.sort((a, b) => b.games - a.games || a.key.localeCompare(b.key));
  searchCounts.rows = search.length;

  lap("search rows");
  // ---- The order the upload goes in ----
  const champions = CHAMPIONS.flatMap((name) => {
    const found = people.filter((p) => p.name === name);
    return found.length === 1 ? [found[0]!.id] : [];
  });
  const rank = new Map<string, number>();
  champions.forEach((id, i) => rank.set(id, i));
  const byFame = [...Array(pids.list.length).keys()]
    .slice(1)
    .filter((p) => listKey.has(p) || (paged(p) && count[p]))
    .sort((a, b) => {
      const [x, y] = [pids.list[a]!, pids.list[b]!];
      const rx = rank.get(x) ?? Infinity;
      const ry = rank.get(y) ?? Infinity;
      if (rx !== ry) return rx - ry;
      const px = personById.get(x)?.links ?? -1;
      const py = personById.get(y)?.links ?? -1;
      return py - px || count[b]! - count[a]! || x.localeCompare(y);
    });
  const order: string[] = [];
  const sent = new Set<number>();
  for (const p of byFame) {
    for (let k = start[p]!; k < start[p + 1]!; k++) {
      const pk = col.pack.get(games[k]!);
      if (sent.has(pk)) continue;
      sent.add(pk);
      order.push(historyKeys.round(LUMBRA_ROOT, packIds[pk]!, packHashes[pk]!));
    }
    const key = listKey.get(p);
    if (key) order.push(key);
  }
  for (let pk = 0; pk < packIds.length; pk++)
    if (!sent.has(pk)) order.push(historyKeys.round(LUMBRA_ROOT, packIds[pk]!, packHashes[pk]!));
  shardHashes.forEach((h, s) => order.push(historyKeys.shard(LUMBRA_ROOT, s, h)));
  blockHashes.forEach((h, b) => order.push(historyKeys.block(LUMBRA_ROOT, b, h)));

  // ---- Careers of the best known, for checking ----
  const careers = champions.slice(0, 24).map((id) => {
    const p = pids.list.indexOf(id);
    const byYear: Record<string, number> = {};
    let from = "9999";
    let to = "";
    if (p > 0)
      for (let k = start[p]!; k < start[p + 1]!; k++) {
        const d = days.list[col.day.get(games[k]!)]!;
        const y = d.slice(0, 4) || "undated";
        byYear[y] = (byYear[y] ?? 0) + 1;
        if (d && d < from) from = d;
        if (d > to) to = d;
      }
    return {
      id,
      name: personById.get(id)!.name,
      games: p > 0 ? count[p]! : 0,
      from: from === "9999" ? "" : from,
      to,
      byYear,
    };
  });

  const summary: LumbraSummary = {
    edition,
    built: new Date().toISOString(),
    read,
    correspondence: corr,
    inBroadcasts,
    twice,
    kept: n,
    undated,
    marked: { e: marked },
    seats,
    adopted: adoptions.length,
    players: playerCounts,
    packs: packIds.length,
    objects: pack.count,
    bytes: pack.bytes,
    byKind,
    search: searchCounts,
    careers,
  };
  return { summary, search, order, adoptions };
}
