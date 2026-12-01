/**
 * Lumbra's Gigabase ("OTB Complete", one PGN of every over-the-board game Lumbra has) to the
 * canonical archive, a source of its own: `canonical/lumbra/<edition>/<part>.ndjson.gz`, a part
 * a year from 1900 on, a decade before, and one for undated games. Lumbra is CC BY-NC 4.0, so its
 * games never share a file with the Lichess broadcasts (CC BY-SA 4.0): it can be licensed or
 * taken out on its own.
 *
 * Every move is replayed with chessops, as for the broadcasts; comments, variations and Lumbra's
 * move judgements ($2, $4, ...) are dropped. Lumbra's own tags are kept as they are: where a game
 * came from (`Source`, `SourceQuality`), whom Lumbra thinks the players are (`WhiteFideId`,
 * `IdentityEvidenceWhite`), its id (`DeduplicatorId`), and correspondence games (`Mode`), which
 * the archive keeps and the served files leave out.
 *
 * The file is 12 GB: it is read as a stream, cut into as many byte ranges as there are threads,
 * each range starting at a game, and the parts each thread writes are joined (a gzip file may be
 * several gzip members one after another).
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";
import zlib from "node:zlib";
import { Chess } from "chessops/chess";
import { type Game, type PgnNodeData, PgnParser } from "chessops/pgn";
import { makeSanAndPlay, parseSan } from "chessops/san";
import { foldText } from "@bearing/domain";
import { speedOf } from "./pgn.ts";

export const LUMBRA_SCHEMA = 1;
export const LUMBRA_LICENSE = "CC-BY-NC-4.0";

/** One side of a game, as Lumbra writes it. */
export interface LumbraSide {
  /** "Fischer, Robert James"; Lumbra numbers namesakes it tells apart ("Fischer, Thomas1"). */
  name: string;
  fide?: number;
  elo?: number;
  title?: string;
  /** Lumbra's judgement of who the player is: "Confirmed", "Strong", "Probable", "NoMatch", ... */
  evidence?: string;
}

export interface LumbraGame {
  /** "lumbra:L…": never changes for the same game, whatever edition it comes from. */
  id: string;
  schema: typeof LUMBRA_SCHEMA;
  license: typeof LUMBRA_LICENSE;
  source: "lumbra";
  /** The release of Lumbra's Gigabase the game was read from: "2026-11-11". */
  edition: string;
  /** Kiming's id of the game: "L" and eleven characters of a hash of what the game is. */
  game: string;
  /** Lumbra's own id (`DeduplicatorId`). */
  dedup: string | null;
  event: string | null;
  site: string | null;
  /** As precise as the game says: "1972-07-11", "1972-07", "1972", or null. */
  date: string | null;
  round: string | null;
  white: LumbraSide;
  black: LumbraSide;
  result: "1-0" | "0-1" | "1/2-1/2" | "*";
  eco: string | null;
  /** Lumbra's class ("Classical", "Rapid", "Blitz") or the control as written. */
  timeControl: string | null;
  /** FIDE's class, from the control where there is one: standard, rapid, blitz, or "". */
  speed: "s" | "r" | "b" | "";
  /** "Correspondence" for games played by post or server; null over the board. */
  mode: string | null;
  /** Where Lumbra had the game from (`Source`) and how good it judges that source. */
  origin: string | null;
  quality: number | null;
  imported: string | null;
  /** The moves in SAN, separated by spaces, every one legal. */
  moves: string;
  plies: number;
  /** Moves beyond the first illegal one, dropped. */
  dropped?: number;
}

export type LumbraSkip = "variant" | "position" | "empty" | "unreadable";
export type LumbraRead = { game: LumbraGame } | { skip: LumbraSkip };

const tag = (h: Map<string, string>, key: string): string | undefined => {
  const value = h.get(key)?.trim();
  return value && value !== "?" && value !== "-" && !/^\?+$/.test(value) ? value : undefined;
};

const positive = (text: string | undefined): number | undefined => {
  const n = Number(text);
  return text && Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
};

/** "1972.07.11" is "1972-07-11", "1858.??.??" is "1858", "????.??.??" is nothing. */
export function lumbraDate(text: string | undefined): string | null {
  const m = text ? /^(\d{4}|\?{4})[.-](\d{2}|\?\?)[.-](\d{2}|\?\?)$/.exec(text.trim()) : null;
  if (!m || m[1]!.startsWith("?")) return text && /^\d{4}$/.test(text.trim()) ? text.trim() : null;
  const [, y, mo, d] = m;
  if (mo!.startsWith("?") || mo === "00") return y!;
  if (d!.startsWith("?") || d === "00") return `${y}-${mo}`;
  return `${y}-${mo}-${d}`;
}

function sideOf(h: Map<string, string>, colour: "White" | "Black"): LumbraSide {
  const fide = positive(tag(h, `${colour}FideId`));
  const elo = positive(tag(h, `${colour}Elo`));
  const title = tag(h, `${colour}Title`);
  const evidence = tag(h, `IdentityEvidence${colour}`);
  return {
    name: tag(h, colour) ?? "",
    ...(fide && { fide }),
    ...(elo && { elo }),
    ...(title && { title: title.toUpperCase() }),
    ...(evidence && { evidence }),
  };
}

/** The first word of a family name, folded: what tells two games of one pairing apart. */
const familyOf = (name: string) =>
  foldText(name.split(",")[0] ?? "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")[0] ?? "";

/**
 * Kiming's id of a Lumbra game: "L" and 66 bits of a hash of the day, round, result, the two
 * family names and the moves. It stays the same in a later edition unless one of those changes.
 */
export function lumbraId(g: {
  date: string | null;
  round: string | null;
  result: string;
  white: string;
  black: string;
  moves: string;
}): string {
  const hash = createHash("sha1")
    .update(
      [g.date ?? "", g.round ?? "", g.result, familyOf(g.white), familyOf(g.black), g.moves].join(
        "|",
      ),
    )
    .digest("base64url");
  return `L${hash.slice(0, 11)}`;
}

/** A Lumbra class of control ("Classical") or a control as written ("40/5400+30"). */
export function lumbraSpeed(control: string | undefined): LumbraGame["speed"] {
  if (!control) return "";
  const c = control.toLowerCase();
  if (c === "classical" || c === "standard") return "s";
  if (c === "rapid") return "r";
  if (c === "blitz" || c === "bullet") return "b";
  return speedOf(control, null);
}

const RESULTS = new Set(["1-0", "0-1", "1/2-1/2"]);

/** One game of the file as the archive keeps it, or why it is left out. */
export function lumbraOf(pgn: Game<PgnNodeData>, edition: string): LumbraRead {
  const h = pgn.headers;
  const variant = tag(h, "Variant");
  if (variant && variant.toLowerCase() !== "standard") return { skip: "variant" };
  if (tag(h, "FEN") || tag(h, "SetUp") === "1") return { skip: "position" };
  const pos = Chess.default();
  const moves: string[] = [];
  let written = 0;
  let legal = true;
  for (const node of pgn.moves.mainline()) {
    written++;
    if (!legal) continue;
    const move = parseSan(pos, node.san);
    if (!move) {
      legal = false;
      continue;
    }
    moves.push(makeSanAndPlay(pos, move));
  }
  if (!moves.length) return { skip: "empty" };
  const white = sideOf(h, "White");
  const black = sideOf(h, "Black");
  const date = lumbraDate(h.get("Date"));
  const round = tag(h, "Round") ?? null;
  const raw = tag(h, "Result");
  const result = raw && RESULTS.has(raw) ? (raw as LumbraGame["result"]) : "*";
  const text = moves.join(" ");
  const game = lumbraId({ date, round, result, white: white.name, black: black.name, moves: text });
  const control = tag(h, "TimeControl");
  const quality = Number(tag(h, "SourceQuality"));
  return {
    game: {
      id: `lumbra:${game}`,
      schema: LUMBRA_SCHEMA,
      license: LUMBRA_LICENSE,
      source: "lumbra",
      edition,
      game,
      dedup: tag(h, "DeduplicatorId") ?? null,
      event: tag(h, "Event") ?? null,
      site: tag(h, "Site") ?? null,
      date,
      round,
      white,
      black,
      result,
      eco: tag(h, "ECO") ?? null,
      timeControl: control ?? null,
      speed: lumbraSpeed(control),
      mode: tag(h, "Mode") ?? null,
      origin: tag(h, "Source") ?? null,
      quality: Number.isFinite(quality) ? quality : null,
      imported: tag(h, "ImportDate") ?? null,
      moves: text,
      plies: moves.length,
      ...(written > moves.length && { dropped: written - moves.length }),
    },
  };
}

/** The part of the archive a game goes to: its year from 1900, its decade before, or undated. */
export function partOf(date: string | null): string {
  const year = date ? Number(date.slice(0, 4)) : NaN;
  if (!Number.isFinite(year)) return "undated";
  return year >= 1900 ? String(year) : `${Math.floor(year / 10) * 10}s`;
}

/** Where an edition's parts live in the archive, relative to its root. */
export const lumbraDir = (edition: string) => `canonical/lumbra/${edition}`;

// ---------------------------------------------------------------------------------------------
// The file, a range a thread

/**
 * Where the file is cut for `n` threads: at the first game that starts after each n-th of it
 * (a game starts with its `[Event` line, after an empty line).
 */
export function cuts(file: string, n: number): number[] {
  const size = fs.statSync(file).size;
  const fd = fs.openSync(file, "r");
  const at = [0];
  const buf = Buffer.alloc(1 << 20);
  for (let i = 1; i < n; i++) {
    const from = Math.floor((size * i) / n);
    const read = fs.readSync(fd, buf, 0, buf.length, from);
    const text = buf.subarray(0, read).toString("latin1");
    const m = /\r?\n\r?\n(?=\[Event ")/.exec(text);
    if (m) at.push(from + m.index + m[0].length);
  }
  fs.closeSync(fd);
  at.push(size);
  return [...new Set(at)].sort((a, b) => a - b);
}

export interface RangeJob {
  file: string;
  start: number;
  /** Exclusive. */
  end: number;
  dir: string;
  edition: string;
}

export interface RangeResult {
  games: number;
  skipped: Record<string, number>;
  parts: Record<string, number>;
}

/** One thread's range: every game read, each part written to `dir/<part>.ndjson.gz`. */
export async function writeRange(job: RangeJob): Promise<RangeResult> {
  fs.mkdirSync(job.dir, { recursive: true });
  const out = new Map<string, { gzip: zlib.Gzip; done: Promise<void>; lines: string[] }>();
  const parts: Record<string, number> = {};
  const skipped: Record<string, number> = {};
  let games = 0;
  const sink = (part: string) => {
    let s = out.get(part);
    if (!s) {
      const gzip = zlib.createGzip({ level: 9 });
      const file = fs.createWriteStream(path.join(job.dir, `${part}.ndjson.gz`));
      gzip.pipe(file);
      const done = new Promise<void>((resolve, reject) => {
        file.on("finish", resolve);
        file.on("error", reject);
      });
      out.set(part, (s = { gzip, done, lines: [] }));
    }
    return s;
  };
  const parser = new PgnParser((pgn, err) => {
    if (err) {
      skipped.unreadable = (skipped.unreadable ?? 0) + 1;
      return;
    }
    const read = lumbraOf(pgn, job.edition);
    if ("skip" in read) {
      skipped[read.skip] = (skipped[read.skip] ?? 0) + 1;
      return;
    }
    games++;
    const part = partOf(read.game.date);
    parts[part] = (parts[part] ?? 0) + 1;
    sink(part).lines.push(JSON.stringify(read.game));
  });
  const flush = async () => {
    for (const s of out.values()) {
      if (!s.lines.length) continue;
      const text = s.lines.join("\n") + "\n";
      s.lines.length = 0;
      if (!s.gzip.write(text)) await new Promise((r) => s.gzip.once("drain", r));
    }
  };
  const stream = fs.createReadStream(job.file, {
    start: job.start,
    end: job.end - 1,
    encoding: "utf8",
    highWaterMark: 1 << 20,
  });
  for await (const chunk of stream) {
    parser.parse(chunk as string, { stream: true });
    await flush();
  }
  parser.parse("");
  await flush();
  for (const s of out.values()) s.gzip.end();
  await Promise.all([...out.values()].map((s) => s.done));
  return { games, skipped, parts };
}

export interface LumbraPart {
  part: string;
  path: string;
  games: number;
  bytes: number;
  sha256: string;
}

export interface LumbraManifest {
  schema: typeof LUMBRA_SCHEMA;
  source: "lumbra";
  edition: string;
  license: typeof LUMBRA_LICENSE;
  raw: { name: string; bytes: number; sha256?: string };
  written: string;
  games: number;
  skipped: Record<string, number>;
  parts: LumbraPart[];
}

/**
 * The whole file to the canonical archive, on `threads` threads. The parts of each thread are
 * joined in the order of the file and taken away; returns what the manifest says.
 */
export async function writeLumbra(
  file: string,
  archive: string,
  edition: string,
  threads: number,
  log: (line: string) => void,
): Promise<LumbraManifest> {
  const dir = path.join(archive, lumbraDir(edition));
  const tmp = path.join(dir, ".parts");
  fs.rmSync(tmp, { recursive: true, force: true });
  const at = cuts(file, threads);
  const jobs: RangeJob[] = at.slice(0, -1).map((start, i) => ({
    file,
    start,
    end: at[i + 1]!,
    dir: path.join(tmp, String(i).padStart(3, "0")),
    edition,
  }));
  log(`Lumbra ${edition}: ${jobs.length} ranges on ${threads} threads`);
  const t0 = Date.now();
  const worker = new URL("./lumbra-worker.ts", import.meta.url);
  let done = 0;
  const results = await Promise.all(
    jobs.map(
      (job) =>
        new Promise<RangeResult>((resolve, reject) => {
          const w = new Worker(worker, { workerData: job });
          w.once("message", (r: RangeResult) => {
            done++;
            log(
              `  range ${done} of ${jobs.length}: ${r.games} games (${((Date.now() - t0) / 1000).toFixed(0)} s)`,
            );
            resolve(r);
          });
          w.once("error", reject);
          w.once("exit", (code) => code && reject(new Error(`range ${job.start}: exit ${code}`)));
        }),
    ),
  );
  const names = [...new Set(results.flatMap((r) => Object.keys(r.parts)))].sort();
  const parts: LumbraPart[] = [];
  for (const part of names) {
    const target = path.join(dir, `${part}.ndjson.gz`);
    const hash = createHash("sha256");
    const fd = fs.openSync(target, "w");
    let bytes = 0;
    for (const job of jobs) {
      const piece = path.join(job.dir, `${part}.ndjson.gz`);
      if (!fs.existsSync(piece)) continue;
      const body = fs.readFileSync(piece);
      fs.writeSync(fd, body);
      hash.update(body);
      bytes += body.length;
      fs.rmSync(piece);
    }
    fs.closeSync(fd);
    parts.push({
      part,
      path: `${lumbraDir(edition)}/${part}.ndjson.gz`,
      games: results.reduce((n, r) => n + (r.parts[part] ?? 0), 0),
      bytes,
      sha256: hash.digest("hex"),
    });
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  const skipped: Record<string, number> = {};
  for (const r of results)
    for (const [k, v] of Object.entries(r.skipped)) skipped[k] = (skipped[k] ?? 0) + v;
  const manifest: LumbraManifest = {
    schema: LUMBRA_SCHEMA,
    source: "lumbra",
    edition,
    license: LUMBRA_LICENSE,
    raw: { name: path.basename(file), bytes: fs.statSync(file).size },
    written: new Date().toISOString(),
    games: parts.reduce((n, p) => n + p.games, 0),
    skipped,
    parts,
  };
  fs.writeFileSync(path.join(dir, "MANIFEST.json"), JSON.stringify(manifest, null, 1) + "\n");
  log(`Lumbra ${edition}: ${manifest.games} games in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  return manifest;
}
