/**
 * The canonical archive to the files the app reads (layout in `@bearing/domain/chess-history`).
 * Two passes over the archive: the first reads every game's header, drops games broadcast twice
 * and settles who played; the second reads the moves, a round at a time. Then each player's
 * list and numbers, the directory shards, the header blocks, and the two manifests.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import readline from "node:readline";
import zlib from "node:zlib";
import {
  type Attribution,
  type BlockHeader,
  type DirectoryShard,
  GAME_BLOCKS,
  type HeaderBlock,
  type HistoryManifest,
  type HistoryPlayer,
  type HistorySource,
  LICHESS_BROADCASTS,
  type ListPerson,
  type ListRound,
  type ListRow,
  OWN_FILE_GAMES,
  PLAYER_SHARDS,
  type PlayerList,
  type RoundFile,
  type RoundGame,
  blockOf,
  fnv1a,
  gamesOf,
  historyKeys,
  historyRoot,
  shardOf,
  statsOf,
} from "@bearing/domain/chess-history";
import type { CanonicalGame } from "./canonical.ts";
import { Identities } from "./identity.ts";
import { IMMUTABLE, PackWriter, SHORT, contentHash, json } from "./store.ts";

/** What the build keeps of a game between its passes. */
interface Head {
  gid: string;
  same: string;
  day: string;
  time: string;
  board: number;
  white: CanonicalGame["white"];
  black: CanonicalGame["black"];
  wp: string | null;
  bp: string | null;
  result: CanonicalGame["result"];
  eco: string;
  opening: string;
  speed: CanonicalGame["speed"];
  plies: number;
  round: string;
  tour: string | null;
  url: string;
}

interface Round {
  name: string;
  event: string;
  url?: string;
  count: number;
  games: RoundGame[];
  hash?: string;
}

/** A row the Convex search is given for a player (`history:loadPlayers`). */
export interface SearchRow {
  key: string;
  name: string;
  handle: string;
  title?: string;
  country?: string;
  games: number;
}

export interface BuildSummary {
  source: HistorySource;
  built: string;
  from: string;
  to: string;
  games: number;
  duplicates: number;
  players: number;
  ownFiles: number;
  unresolved: number;
  rounds: number;
  objects: number;
  bytes: number;
  byKind: Record<string, { files: number; bytes: number }>;
  biggest: { id: string; games: number; bytes: number };
}

async function* linesOf(files: string[]): AsyncGenerator<CanonicalGame> {
  for (const file of files) {
    const rl = readline.createInterface({
      input: fs.createReadStream(file).pipe(zlib.createGunzip()),
      crlfDelay: Infinity,
    });
    for await (const line of rl) if (line) yield JSON.parse(line) as CanonicalGame;
  }
}

/** Games broadcast twice (two broadcasters relaying one event) are one game. */
function sameGame(g: CanonicalGame): string {
  return createHash("sha1")
    .update(
      [g.white.fide ?? g.white.name, g.black.fide ?? g.black.name, g.date ?? "", g.moves].join("|"),
    )
    .digest("base64")
    .slice(0, 16);
}

const resultFor = (result: string, colour: 0 | 1): ListRow[4] =>
  result === "1/2-1/2"
    ? "d"
    : result === "1-0"
      ? colour === 0
        ? "w"
        : "l"
      : result === "0-1"
        ? colour === 1
          ? "w"
          : "l"
        : "u";

/** The name most of a player's games give them, the newest title, the federation if any. */
function whoOf(id: string, seats: { side: CanonicalGame["white"]; day: string }[]): HistoryPlayer {
  const names = new Map<string, number>();
  let title: string | undefined;
  let fed: string | undefined;
  let titled = "";
  for (const { side, day } of seats) {
    names.set(side.name, (names.get(side.name) ?? 0) + 1);
    if (side.title && day >= titled) [title, titled] = [side.title, day];
    fed ??= side.fed;
  }
  const name = [...names].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0];
  const fide = id.startsWith("fide-") ? Number(id.slice(5)) : undefined;
  return {
    id,
    name,
    ...(fide && { fide }),
    ...(title && { title }),
    ...(fed && { fed }),
    ...(!fide && { unresolved: true as const }),
  };
}

/** "Carlsen, Magnus" is Magnus Carlsen, known as Carlsen. */
export function displayName(raw: string): { name: string; handle: string } {
  const [family = "", ...rest] = raw.split(",").map((s) => s.trim());
  const given = rest.join(" ").trim();
  return given ? { name: `${given} ${family}`, handle: family } : { name: raw, handle: raw };
}

export async function build(
  canonicalFiles: string[],
  outDir: string,
  log: (line: string) => void = console.log,
  source: HistorySource = "lichess-broadcast",
): Promise<{ summary: BuildSummary; search: SearchRow[] }> {
  const t0 = Date.now();
  const lap = (what: string) => log(`${what} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  const root = historyRoot(source);
  const attribution: Attribution = LICHESS_BROADCASTS;

  // ---- Pass 1: headers, duplicates, identities ----
  const heads: Head[] = [];
  const seenGame = new Set<string>();
  const seenContent = new Set<string>();
  const identities = new Identities();
  const rounds = new Map<string, Round>();
  let duplicates = 0;
  let from = "9999";
  let to = "0000";
  for await (const g of linesOf(canonicalFiles)) {
    const same = sameGame(g);
    if (seenGame.has(g.game) || seenContent.has(same)) {
      duplicates++;
      continue;
    }
    seenGame.add(g.game);
    seenContent.add(same);
    if (g.month < from) from = g.month;
    if (g.month > to) to = g.month;
    identities.see(g.white);
    identities.see(g.black);
    const event = g.broadcast ?? g.event ?? "";
    const round =
      g.round ?? `t${fnv1a([g.tour, event, g.roundName, g.date].join("|")).toString(36)}`;
    let r = rounds.get(round);
    if (!r)
      rounds.set(
        round,
        (r = {
          name: g.roundName ?? "",
          event,
          ...(g.url && g.round && { url: g.url.slice(0, g.url.lastIndexOf("/")) }),
          count: 0,
          games: [],
        }),
      );
    r.count++;
    heads.push({
      gid: g.game,
      same,
      day: g.date ?? `${g.month}-01`,
      time: g.time ?? "",
      board: g.board ?? 0,
      white: g.white,
      black: g.black,
      wp: null,
      bp: null,
      result: g.result,
      eco: g.eco ?? "",
      opening: g.opening ?? "",
      speed: g.speed,
      plies: g.plies,
      round,
      tour: g.tour,
      url: g.url ?? "",
    });
  }
  identities.close();
  const index = new Map<string, number>();
  heads.forEach((h, i) => {
    h.wp = identities.key(h.white, h.tour);
    h.bp = identities.key(h.black, h.tour);
    index.set(h.gid, i);
  });
  lap(`read ${heads.length} games (${duplicates} duplicates), ${rounds.size} rounds`);

  const pack = new PackWriter(outDir);
  const byKind: BuildSummary["byKind"] = {};
  const put = (kind: string, key: string, body: string, cache = IMMUTABLE) => {
    const before = pack.bytes;
    const count = pack.count;
    pack.put(key, body, cache);
    if (pack.count === count) return;
    const k = (byKind[kind] ??= { files: 0, bytes: 0 });
    k.files++;
    k.bytes += pack.bytes - before;
  };

  // ---- Pass 2: moves, a round at a time ----
  const emitRound = (id: string, r: Round) => {
    r.games.sort((a, b) => {
      const [x, y] = [heads[index.get(a[0])!]!, heads[index.get(b[0])!]!];
      return x.board - y.board || x.gid.localeCompare(y.gid);
    });
    const file: RoundFile = {
      v: 1,
      round: id,
      name: r.name,
      event: r.event,
      ...(r.url && { url: r.url }),
      g: r.games,
      attribution,
    };
    const body = json(file);
    r.hash = contentHash(body);
    put("rounds", historyKeys.round(root, id, r.hash), body);
    r.games = [];
  };
  const taken = new Set<string>();
  for await (const g of linesOf(canonicalFiles)) {
    const i = index.get(g.game);
    if (i === undefined || taken.has(g.game)) continue;
    const h = heads[i]!;
    // A copy the first pass dropped in favour of this id's other copy.
    if (sameGame(g) !== h.same) continue;
    taken.add(g.game);
    const r = rounds.get(h.round)!;
    if (r.hash) continue;
    r.games.push([g.game, h.wp ?? "", h.bp ?? "", g.result, g.moves, g.clocks, g.evals]);
    if (r.games.length === r.count) emitRound(h.round, r);
  }
  for (const [id, r] of rounds) if (!r.hash) emitRound(id, r);
  lap(
    `round files: ${byKind.rounds?.files} (${((byKind.rounds?.bytes ?? 0) / 1e6).toFixed(1)} MB)`,
  );

  // ---- Players ----
  const byPlayer = new Map<string, number[]>();
  heads.forEach((h, i) => {
    for (const p of new Set([h.wp, h.bp])) {
      if (!p) continue;
      let list = byPlayer.get(p);
      if (!list) byPlayer.set(p, (list = []));
      list.push(i);
    }
  });
  const who = new Map<string, HistoryPlayer>();
  for (const [pid, games] of byPlayer) {
    who.set(
      pid,
      whoOf(
        pid,
        games.map((i) => {
          const h = heads[i]!;
          return { side: h.wp === pid ? h.white : h.black, day: h.day };
        }),
      ),
    );
  }
  for (const p of who.values())
    if (p.unresolved) {
      const maybe = identities.maybe(p.name);
      if (maybe) p.maybe = maybe;
    }

  const shards: DirectoryShard[] = Array.from({ length: PLAYER_SHARDS }, (_, shard) => ({
    v: 1,
    shard,
    players: {},
  }));
  const search: SearchRow[] = [];
  let ownFiles = 0;
  let unresolved = 0;
  let biggest = { id: "", games: 0, bytes: 0 };
  for (const [pid, games] of byPlayer) {
    const player = who.get(pid)!;
    if (player.unresolved) unresolved++;
    games.sort((x, y) => {
      const [a, b] = [heads[x]!, heads[y]!];
      return (
        b.day.localeCompare(a.day) ||
        b.time.localeCompare(a.time) ||
        a.board - b.board ||
        a.gid.localeCompare(b.gid)
      );
    });
    const o: ListPerson[] = [];
    const e: string[] = [];
    const r: ListRound[] = [];
    const op: string[] = [];
    const oi = new Map<string, number>();
    const ei = new Map<string, number>();
    const ri = new Map<string, number>();
    const opi = new Map<string, number>();
    const at = <K>(map: Map<K, number>, key: K, add: () => number) => {
      let i = map.get(key);
      if (i === undefined) map.set(key, (i = add()));
      return i;
    };
    const rows: ListRow[] = games.map((i) => {
      const h = heads[i]!;
      const colour: 0 | 1 = h.wp === pid ? 0 : 1;
      const them = colour === 0 ? h.bp : h.wp;
      const mine = colour === 0 ? h.white : h.black;
      const theirs = colour === 0 ? h.black : h.white;
      const opp = them
        ? at(oi, them, () => {
            const t = who.get(them)!;
            return o.push([them, t.name, t.title ?? ""]) - 1;
          })
        : -1;
      const round = rounds.get(h.round)!;
      const ev = at(ei, round.event, () => e.push(round.event) - 1);
      const ro = at(ri, h.round, () => r.push([h.round, round.name, round.hash!, ev]) - 1);
      const opening = h.opening ? at(opi, h.opening, () => op.push(h.opening) - 1) : -1;
      return [
        h.gid,
        h.day,
        colour,
        opp,
        resultFor(h.result, colour),
        h.eco,
        h.plies,
        ro,
        mine.elo ?? 0,
        theirs.elo ?? 0,
        opening,
        h.speed,
      ];
    });
    const body = { player, o, e, r, op, g: rows };
    const shard = shards[shardOf(pid, PLAYER_SHARDS)]!;
    const entry = {
      n: rows.length,
      name: player.name,
      ...(player.title && { title: player.title }),
      ...(player.unresolved && { unresolved: true as const }),
    };
    if (rows.length < OWN_FILE_GAMES) {
      shard.players[pid] = { ...entry, games: body };
      continue;
    }
    ownFiles++;
    const list: PlayerList = { v: 1, ...body, attribution };
    const listBody = json(list);
    const listHash = contentHash(listBody);
    const before = pack.bytes;
    put("players", historyKeys.list(root, pid, listHash), listBody);
    if (rows.length > biggest.games)
      biggest = { id: pid, games: rows.length, bytes: pack.bytes - before };
    const stats = statsOf(player, gamesOf(body), { openings: 40, opponents: 40 });
    const statsBody = json(stats);
    const statsHash = contentHash(statsBody);
    put("stats", historyKeys.stats(root, pid, statsHash), statsBody);
    shard.players[pid] = { ...entry, list: listHash, stats: statsHash };
    if (player.fide) {
      const shown = displayName(player.name);
      search.push({
        key: pid,
        ...shown,
        ...(player.title && { title: player.title }),
        ...(player.fed && { country: player.fed }),
        games: rows.length,
      });
    }
  }
  lap(`players: ${byPlayer.size} (${ownFiles} with files of their own, ${unresolved} unresolved)`);

  const manifest = (kind: HistoryManifest["kind"], hashes: string[]): string =>
    json({
      v: 1,
      kind,
      source,
      built: new Date().toISOString(),
      games: heads.length,
      players: byPlayer.size,
      from,
      to,
      hashes,
      attribution,
    } satisfies HistoryManifest);

  const shardHashes = shards.map((s) => {
    const body = json(s);
    const hash = contentHash(body);
    put("shards", historyKeys.shard(root, s.shard, hash), body);
    return hash;
  });

  // ---- Header blocks ----
  const blocks: HeaderBlock[] = Array.from({ length: GAME_BLOCKS }, (_, block) => ({
    v: 1,
    block,
    e: [],
    g: {},
    attribution,
  }));
  const blockEvents = blocks.map(() => new Map<string, number>());
  for (const h of heads) {
    const round = rounds.get(h.round)!;
    const at = blockOf(h.gid, GAME_BLOCKS);
    const block = blocks[at]!;
    const events = blockEvents[at]!;
    let event = events.get(round.event);
    if (event === undefined) events.set(round.event, (event = block.e.push(round.event) - 1));
    const header: BlockHeader = [
      h.day,
      h.wp ?? "",
      h.white.name,
      h.white.title ?? "",
      h.white.elo ?? 0,
      h.bp ?? "",
      h.black.name,
      h.black.title ?? "",
      h.black.elo ?? 0,
      h.result,
      h.eco,
      h.opening,
      event,
      round.name,
      h.round,
      round.hash!,
      h.plies,
      h.speed,
    ];
    block.g[h.gid] = header;
  }
  const blockHashes = blocks.map((b) => {
    const body = json(b);
    const hash = contentHash(body);
    put("blocks", historyKeys.block(root, b.block, hash), body);
    return hash;
  });
  put("manifests", historyKeys.players(root), manifest("players", shardHashes), SHORT);
  put("manifests", historyKeys.games(root), manifest("games", blockHashes), SHORT);
  pack.close();
  lap(`${pack.count} files, ${(pack.bytes / 1e6).toFixed(1)} MB`);

  const summary: BuildSummary = {
    source,
    built: new Date().toISOString(),
    from,
    to,
    games: heads.length,
    duplicates,
    players: byPlayer.size,
    ownFiles,
    unresolved,
    rounds: rounds.size,
    objects: pack.count,
    bytes: pack.bytes,
    byKind,
    biggest,
  };
  search.sort((a, b) => b.games - a.games || a.key.localeCompare(b.key));
  return { summary, search };
}
