/**
 * Kiming's chess history importer. From the repository's root:
 *
 *     pnpm --filter @bearing/history history run        # everything still to do, resumable
 *     pnpm --filter @bearing/history history fetch      # Lichess's monthly files
 *     pnpm --filter @bearing/history history canonical  # the canonical archive, a month a file
 *     pnpm --filter @bearing/history history people     # chess people from Wikidata, pictures from Commons
 *     pnpm --filter @bearing/history history build      # the served files, from the archive
 *     pnpm --filter @bearing/history history upload     # the served files to kiming-history
 *     pnpm --filter @bearing/history history prune      # files the latest build does not name, taken away
 *     pnpm --filter @bearing/history history usage      # what R2's free plan has left this period
 *     pnpm --filter @bearing/history history serve      # the latest build on localhost:5830
 *     pnpm --filter @bearing/history history writer     # deploy the writer Worker, set its secret
 *     pnpm --filter @bearing/history history convex --prod   # players and people to the search (finds)
 *
 * Lumbra's Gigabase (phase C; `lumbra.ts`, `lumbra-build.ts`, README.md):
 *
 *     pnpm --filter @bearing/history history lumbra-canonical  # the PGN to canonical parts
 *     pnpm --filter @bearing/history history lumbra-build      # the served files, under chess/lumbra/v1
 *     pnpm --filter @bearing/history history lumbra-upload     # as many as the budget allows, best known first
 *     pnpm --filter @bearing/history history lumbra-prune      # files no Lumbra build names any more, taken away
 *     pnpm --filter @bearing/history history continue          # the monthly run: Lichess's new month, then Lumbra's next share
 *
 * The position index ("games that reached this position", `positions.ts`), a source at a time
 * (--source lichess-broadcast, the default, or lumbra); the monthly commands keep it with its build:
 *
 *     pnpm --filter @bearing/history history positions          # the index, from the source's latest build
 *     pnpm --filter @bearing/history history positions-upload   # its shards, then its manifest
 *     pnpm --filter @bearing/history history positions-prune    # the shards of earlier indexes, away
 *
 * Kiming's rating history of the team games (`ratings.ts`, README.md "Ratings"):
 *
 *     pnpm --filter @bearing/history history ratings-renames   # League's renames from Leaguepedia, into the ratings data
 *     pnpm --filter @bearing/history history ratings-build     # every game's files, from the ratings data
 *     pnpm --filter @bearing/history history ratings-serve     # the latest ratings build on localhost:5831
 *     pnpm --filter @bearing/history history ratings-upload    # its files to kiming-history (the owner runs it)
 *     pnpm --filter @bearing/history history ratings-prune     # files the latest ratings build does not name
 *
 * Options: --data <dir> (default ~/kiming-history-data, or KIMING_HISTORY_DATA), --from and
 * --to <yyyy-mm>, --seed <dir> (earlier downloads to copy instead of fetching), --threads <n>,
 * --max-writes <n> (fewer writes to R2 this run than the billing period has left; `budget.ts`),
 * --build <id>. `convex` needs --prod or --deployment <name>:
 * it never picks a deployment by itself; --people-only loads the people of note alone (to try
 * search on a development deployment without the whole list); --source lumbra loads the rows of
 * the Lumbra build (the broadcasts' rows with Lumbra's games added, and the players Lumbra adds).
 * Lumbra: --lumbra <pgn>, --edition <yyyy-mm-dd>, --lumbra-served <dir> (where its builds go, for
 * a roomier disk; remembered in `state/lumbra.json`).
 *
 * Ratings: --ratings-data <dir> (the copy of results and line-ups; default RATINGS_DATA or
 * ~/kiming-ratings-data), --games <a,b> (some games only), --at <yyyy-mm-dd> (build as of a day),
 * --sample (the sample world's files instead, to serve to the app on the sample).
 *
 * Downloads are untrusted data: they stay in the data folder, apart from these scripts.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { gunzipSync } from "node:zlib";
import type { PositionsManifest } from "@bearing/domain/positions";
import { type Budget, NoRoom, openBudget } from "./budget.ts";
import { type SearchRow, build } from "./build.ts";
import { type Manifest, type MonthEntry, SCHEMA, canonicalPath } from "./canonical.ts";
import { ensureRaw, fetchChecksums, fileOfMonth, monthOfFile } from "./fetch.ts";
import { buildLumbra } from "./lumbra-build.ts";
import { type LumbraManifest, lumbraDir, writeLumbra } from "./lumbra.ts";
import { writeMonths } from "./month.ts";
import { allRenamesUrl, type LpRename } from "@bearing/domain/leaguepedia-career";
import { rowsOf } from "@bearing/domain/leaguepedia";
import { RATED_GAMES, RENAMES_FILE, buildRatings, buildSampleRatings } from "./ratings.ts";
import { buildPositions } from "./positions.ts";
import { openPack } from "./store.ts";
import {
  type Build,
  Uploaded,
  type Writer,
  before,
  pruneBuild,
  uploadBuild,
  wrangler,
} from "./upload.ts";
import { accountUsage } from "./usage.ts";
import { fetchPeople, readPeople } from "./wikidata.ts";

const SOURCE = "lichess-broadcast" as const;
const PUBLIC = "kiming-history";
const APP = path.resolve(import.meta.dirname, "../../../apps/web");
const WRITER_CONFIG = path.resolve(import.meta.dirname, "../writer/wrangler.jsonc");

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    data: { type: "string" },
    from: { type: "string", default: "2020-01" },
    to: { type: "string" },
    seed: { type: "string" },
    threads: { type: "string", default: String(Math.max(1, os.availableParallelism() - 2)) },
    "max-writes": { type: "string" },
    build: { type: "string" },
    prod: { type: "boolean", default: false },
    deployment: { type: "string" },
    "people-only": { type: "boolean", default: false },
    lumbra: { type: "string" },
    edition: { type: "string" },
    "lumbra-served": { type: "string" },
    source: { type: "string" },
    "ratings-data": { type: "string" },
    games: { type: "string" },
    at: { type: "string" },
    sample: { type: "boolean", default: false },
  },
});
const command = positionals[0] ?? "run";
const data = path.resolve(
  opt.data ?? process.env.KIMING_HISTORY_DATA ?? path.join(os.homedir(), "kiming-history-data"),
);
const dirs = {
  raw: path.join(data, "raw", SOURCE),
  archive: path.join(data, "archive"),
  served: path.join(data, "served"),
  state: path.join(data, "state"),
};
const manifestFile = path.join(dirs.archive, "canonical", "MANIFEST.json");
/** The ratings' builds: one pack each, as the broadcasts' (`ratings.ts`). */
const ratingsServed = path.join(data, "served-ratings");
const log = (line: string) => console.log(line);

/** What R2's free plan has left for this run, asked of Cloudflare once and kept as files go up. */
let opened: Promise<Budget> | undefined;
const theBudget = () =>
  (opened ??= openBudget({
    state: dirs.state,
    bucket: PUBLIC,
    ...(opt["max-writes"] && { maxWrites: Number(opt["max-writes"]) }),
    usage: (period) => accountUsage(period, APP),
  }).then((budget) => {
    log(budget.report());
    return budget;
  }));

const inRange = (month: string) => month >= opt.from && (!opt.to || month <= opt.to);

/** Lumbra's "OTB Complete" PGN, unpacked from its 7z by hand (7-Zip), in `raw/lumbra/`. */
function lumbraFile(): string {
  const file = opt.lumbra ?? path.join(data, "raw", "lumbra", "LumbrasGigabase_OTB_Complete.pgn");
  if (!fs.existsSync(file)) throw new Error(`No Lumbra file at ${file}: unpack the 7z there.`);
  return file;
}

/** The edition: --edition, else the day the PGN inside the 7z was written ("2026-11-11"). */
function lumbraEdition(file = lumbraFile()): string {
  return opt.edition ?? fs.statSync(file).mtime.toISOString().slice(0, 10);
}

function readManifest(): Manifest {
  return fs.existsSync(manifestFile)
    ? (JSON.parse(fs.readFileSync(manifestFile, "utf8")) as Manifest)
    : { schema: SCHEMA, updated: "", months: [] };
}

async function fetchAll(): Promise<Map<string, string>> {
  const sums = await fetchChecksums();
  fs.mkdirSync(dirs.raw, { recursive: true });
  fs.writeFileSync(
    path.join(dirs.raw, "sha256sums.txt"),
    [...sums].map(([name, sha]) => `${sha}  ${name}`).join("\n") + "\n",
  );
  const months = [...sums.keys()]
    .map((n) => monthOfFile(n)!)
    .filter(inRange)
    .sort();
  log(`Lichess publishes ${sums.size} monthly files; ${months.length} in range.`);
  for (const month of months) {
    const t0 = Date.now();
    const { fetched } = await ensureRaw(month, sums.get(fileOfMonth(month))!, dirs.raw, opt.seed);
    if (fetched) log(`  fetched ${month} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }
  return sums;
}

async function canonicalAll(sums: Map<string, string>): Promise<Manifest> {
  const manifest = readManifest();
  const jobs: { raw: string; month: string; out: string; sha: string }[] = [];
  for (const [name, sha] of sums) {
    const month = monthOfFile(name)!;
    if (!inRange(month)) continue;
    const raw = path.join(dirs.raw, name);
    if (!fs.existsSync(raw)) continue;
    const entry = manifest.months.find((m) => m.source === SOURCE && m.month === month);
    const out = path.join(dirs.archive, canonicalPath(SOURCE, month));
    if (entry && entry.raw.sha256 === sha && fs.existsSync(out)) continue;
    jobs.push({ raw, month, out, sha });
  }
  if (!jobs.length) {
    log("Canonical archive: up to date.");
    return manifest;
  }
  log(`Canonical archive: ${jobs.length} months to write on ${opt.threads} threads.`);
  const t0 = Date.now();
  await writeMonths(jobs, Number(opt.threads), (r) => {
    const job = jobs.find((j) => j.month === r.month)!;
    const entry: MonthEntry = {
      source: SOURCE,
      month: r.month,
      path: canonicalPath(SOURCE, r.month),
      games: r.games,
      skipped: r.skipped,
      bytes: r.bytes,
      sha256: r.sha256,
      raw: { name: fileOfMonth(r.month), sha256: job.sha },
    };
    manifest.months = [
      ...manifest.months.filter((m) => !(m.source === SOURCE && m.month === r.month)),
      entry,
    ].sort((a, b) => a.source.localeCompare(b.source) || a.month.localeCompare(b.month));
    manifest.updated = new Date().toISOString();
    fs.mkdirSync(path.dirname(manifestFile), { recursive: true });
    fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 1) + "\n");
    log(`  ${r.month}: ${r.games} games`);
  });
  log(`Canonical archive written in ${((Date.now() - t0) / 1000).toFixed(0)} s.`);
  return manifest;
}

async function buildAll(manifest: Manifest): Promise<string> {
  const months = manifest.months.filter((m) => m.source === SOURCE && inRange(m.month));
  const id = new Date().toISOString().replace(/[:.]/g, "-");
  const out = path.join(dirs.served, id);
  log(`Building from ${months.length} months into ${out}`);
  const people = readPeople(data);
  if (!people) log("No people from Wikidata yet: `history people` adds them.");
  const { summary, search } = await build(
    months.map((m) => path.join(dirs.archive, m.path)),
    out,
    log,
    "lichess-broadcast",
    people,
  );
  fs.writeFileSync(path.join(out, "summary.json"), JSON.stringify(summary, null, 1) + "\n");
  fs.writeFileSync(
    path.join(out, "search.jsonl"),
    search.map((r) => JSON.stringify(r)).join("\n") + "\n",
  );
  fs.writeFileSync(path.join(dirs.served, "latest.txt"), id);
  log(JSON.stringify(summary, null, 1));
  return id;
}

function latestBuild(): string {
  const id = opt.build ?? fs.readFileSync(path.join(dirs.served, "latest.txt"), "utf8").trim();
  return path.join(dirs.served, id);
}

function writerOf(): Writer {
  const file = path.join(dirs.state, "writer.json");
  if (!fs.existsSync(file)) throw new Error("No writer yet: run `history writer` first.");
  return JSON.parse(fs.readFileSync(file, "utf8")) as Writer;
}

/** The list of what is up of one kind of files. */
const listOf = (kind = "") => path.join(dirs.state, `uploaded-${PUBLIC}${kind}.txt`);

const send = async (b: Build) => uploadBuild(b, writerOf(), await theBudget(), log);

/** The files the build replaced, away from R2; and the local copies of the builds before it. */
async function takeAway(b: Build, dead = false): Promise<void> {
  for (const dir of await pruneBuild(b, writerOf(), await theBudget(), log, { dead }))
    fs.rmSync(dir, { recursive: true, force: true });
}

const broadcasts = (): Build => ({ what: "lichess", dir: latestBuild(), list: listOf() });

// ---------------------------------------------------------------------------------------------
// Lumbra's Gigabase

interface LumbraState {
  /** Where its builds go, and the latest. */
  served: string;
  build?: string;
  edition?: string;
}

function lumbraState(): LumbraState {
  const file = path.join(dirs.state, "lumbra.json");
  const saved = fs.existsSync(file)
    ? (JSON.parse(fs.readFileSync(file, "utf8")) as LumbraState)
    : undefined;
  return {
    ...saved,
    served: opt["lumbra-served"] ?? saved?.served ?? path.join(data, "served-lumbra"),
  };
}

function saveLumbraState(state: LumbraState): void {
  fs.mkdirSync(dirs.state, { recursive: true });
  fs.writeFileSync(path.join(dirs.state, "lumbra.json"), JSON.stringify(state, null, 1) + "\n");
}

/** The edition the canonical archive has: --edition, else the newest written. */
function lumbraManifest(): LumbraManifest {
  const root = path.join(dirs.archive, "canonical", "lumbra");
  const edition =
    opt.edition ??
    (fs.existsSync(root)
      ? fs
          .readdirSync(root)
          .filter((d) => fs.existsSync(path.join(root, d, "MANIFEST.json")))
          .sort()
          .at(-1)
      : undefined);
  if (!edition)
    throw new Error("No Lumbra edition in the archive: run `history lumbra-canonical`.");
  return JSON.parse(
    fs.readFileSync(path.join(dirs.archive, lumbraDir(edition), "MANIFEST.json"), "utf8"),
  ) as LumbraManifest;
}

async function lumbraBuildAll(): Promise<void> {
  const manifest = lumbraManifest();
  const people = readPeople(data);
  if (!people) throw new Error("No people from Wikidata yet: run `history people` first.");
  const broadcast = readManifest().months.filter((m) => m.source === SOURCE);
  const searchA = fs
    .readFileSync(path.join(latestBuild(), "search.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as SearchRow);
  const state = lumbraState();
  const id = new Date().toISOString().replace(/[:.]/g, "-");
  const out = path.join(state.served, id);
  log(`Building Lumbra ${manifest.edition} (${manifest.games} games) into ${out}`);
  const { summary, search, order, adoptions } = await buildLumbra({
    parts: manifest.parts.map((p) => path.join(dirs.archive, p.path)),
    broadcasts: broadcast.map((m) => path.join(dirs.archive, m.path)),
    people,
    searchA,
    edition: manifest.edition,
    out,
    log,
  });
  fs.writeFileSync(path.join(out, "summary.json"), JSON.stringify(summary, null, 1) + "\n");
  fs.writeFileSync(
    path.join(out, "search.jsonl"),
    search.map((r) => JSON.stringify(r)).join("\n") + "\n",
  );
  fs.writeFileSync(path.join(out, "order.txt"), order.join("\n") + "\n");
  // FIDE ids Wikidata does not know that the build gave a person of note, for checking.
  fs.writeFileSync(path.join(out, "adoptions.json"), JSON.stringify(adoptions) + "\n");
  saveLumbraState({ ...state, build: id, edition: manifest.edition });
  const { careers, ...rest } = summary;
  log(JSON.stringify(rest, null, 1));
  for (const c of careers) log(`  ${c.name}: ${c.games} games, ${c.from} to ${c.to}`);
}

function lumbraBuildDir(): string {
  const state = lumbraState();
  if (!state.build) throw new Error("No Lumbra build yet: run `history lumbra-build`.");
  return path.join(state.served, state.build);
}

/** Lumbra's build, the best-known players' files first. */
function lumbra(): Build {
  const dir = lumbraBuildDir();
  const order = fs.readFileSync(path.join(dir, "order.txt"), "utf8").split("\n").filter(Boolean);
  return { what: "lumbra", dir, list: listOf("-lumbra"), order };
}

/** Deploy the writer and give it a new secret, kept in the data folder's state. */
function setUpWriter(): void {
  const secret = randomBytes(32).toString("hex");
  const out = wrangler(["deploy", "-c", WRITER_CONFIG], APP);
  const url = /https:\/\/kiming-history-writer\.[a-z0-9-]+\.workers\.dev/.exec(out)?.[0];
  if (!url) throw new Error(`No workers.dev address in:\n${out}`);
  wrangler(["secret", "put", "HMAC_SECRET", "-c", WRITER_CONFIG], APP, secret);
  fs.mkdirSync(dirs.state, { recursive: true });
  fs.writeFileSync(path.join(dirs.state, "writer.json"), JSON.stringify({ url, secret }));
  log(`Writer at ${url}; its secret is in ${path.join(dirs.state, "writer.json")}.`);
}

/**
 * The FIDE players with files of their own and the people from Wikidata, to the search:
 * `history:loadPlayers`, a batch a run, on the deployment named. Rows already right are not
 * written again.
 */
function loadSearch(): void {
  const target = opt.prod ? ["--prod"] : opt.deployment ? ["--deployment", opt.deployment] : null;
  if (!target) throw new Error("Say where: --prod, or --deployment <name>.");
  // The Lumbra build's rows are the broadcasts' with Lumbra's games added, and the players only
  // Lumbra has: once it is built, they are the rows to load.
  const from = opt.source === "lumbra" ? lumbraBuildDir() : latestBuild();
  const rows = fs
    .readFileSync(path.join(from, "search.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { person?: unknown })
    .filter((row) => !opt["people-only"] || row.person);
  log(`Search rows from ${from}: ${rows.length}`);
  const cli = path.join(APP, "node_modules", "convex", "bin", "main.js");
  // A batch is one command line, and Windows allows a line of 32,767 characters: rows with
  // a person's names are long, so a batch is cut by length, at 150 rows at most.
  const BATCH = 150;
  const LINE = 24_000;
  const total = { written: 0, kept: 0, same: 0, pictured: 0 };
  for (let at = 0; at < rows.length;) {
    const batch: unknown[] = [];
    let length = 0;
    while (at < rows.length && batch.length < BATCH) {
      const size = JSON.stringify(rows[at]).length + 1;
      if (batch.length && length + size > LINE) break;
      batch.push(rows[at++]);
      length += size;
    }
    const run = spawnSync(
      process.execPath,
      [cli, "run", "history:loadPlayers", JSON.stringify({ rows: batch }), ...target],
      { cwd: APP, encoding: "utf8" },
    );
    if (run.status !== 0) throw new Error(run.stderr || run.stdout);
    const out = JSON.parse(run.stdout) as Partial<typeof total>;
    for (const k of ["written", "kept", "same", "pictured"] as const) total[k] += out[k] ?? 0;
    log(`  ${at} of ${rows.length}: ${JSON.stringify(total)}`);
  }
}

/**
 * The latest build served on this machine, as R2 would serve it, for the app's development server
 * (`VITE_HISTORY_URL=http://localhost:5830 vp dev`): a build can be looked at before it goes up.
 */
async function serve(): Promise<void> {
  const http = await import("node:http");
  // The broadcasts' latest build, and Lumbra's where there is one: each under its own root.
  const packs = [openPack(latestBuild())];
  if (lumbraState().build) packs.push(openPack(lumbraBuildDir()));
  // And each source's position index, where one is built.
  for (const source of POSITION_SOURCES) {
    const dir = latestPositions(source);
    if (dir) packs.push(openPack(dir));
  }
  const byKey = new Map(packs.flatMap((pack) => pack.objects.map((o) => [o.key, { o, pack }])));
  http
    .createServer((req, res) => {
      const key = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname.slice(1));
      const found = byKey.get(key);
      res.setHeader("Access-Control-Allow-Origin", "*");
      if (!found) return void res.writeHead(404).end();
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Content-Encoding": "gzip",
        "Cache-Control": found.o.cache,
      });
      res.end(found.pack.read(found.o));
    })
    .listen(5830, () =>
      log(
        `Serving ${packs.map((p) => path.basename(p.dir)).join(" and ")} at http://localhost:5830`,
      ),
    );
}

// ---------------------------------------------------------------------------------------------
// The position index (`positions.ts`): "games that reached this position", a source at a time

const POSITION_SOURCES = ["lichess-broadcast", "lumbra"] as const;
type PositionSource = (typeof POSITION_SOURCES)[number];
/** Shards per tier: about 40 KB a cold shard, whatever the size of the source. */
const POSITION_SHARDS: Record<PositionSource, number> = {
  "lichess-broadcast": 4096,
  lumbra: 32768,
};
/** The index goes to move 30: past it, nearly every position is one game's alone. */
const POSITION_PLIES = 60;

function positionSource(): PositionSource {
  const source = (opt.source ?? "lichess-broadcast") as PositionSource;
  if (!POSITION_SOURCES.includes(source))
    throw new Error(`--source: ${POSITION_SOURCES.join(" or ")}`);
  return source;
}

/** Where a source's index builds go: Lumbra's beside its builds, on the roomier disk. */
function positionsHome(source: PositionSource): string {
  return source === "lumbra"
    ? path.join(path.dirname(lumbraState().served), "served-positions-lumbra")
    : path.join(data, "served-positions");
}

function latestPositions(source: PositionSource): string | undefined {
  const file = path.join(positionsHome(source), "latest.txt");
  if (!fs.existsSync(file)) return undefined;
  return path.join(positionsHome(source), fs.readFileSync(file, "utf8").trim());
}

/** The index of a source, from the source's latest build. */
async function positionsBuild(source: PositionSource): Promise<string> {
  const from = source === "lumbra" ? lumbraBuildDir() : latestBuild();
  const id = new Date().toISOString().replace(/[:.]/g, "-");
  const home = positionsHome(source);
  const out = path.join(home, id);
  log(`Position index of ${source}, from ${path.basename(from)}, into ${out}`);
  const summary = await buildPositions({
    source,
    buildDir: from,
    out,
    scratch: home,
    threads: Number(opt.threads),
    shards: POSITION_SHARDS[source],
    maxPly: POSITION_PLIES,
    log,
  });
  fs.writeFileSync(path.join(out, "from.txt"), path.basename(from));
  fs.writeFileSync(path.join(home, "latest.txt"), id);
  log(JSON.stringify(summary, null, 1));
  return out;
}

function positions(source: PositionSource): Build {
  const dir = latestPositions(source);
  if (!dir) throw new Error(`No position index of ${source} yet: run \`history positions\`.`);
  return { what: `positions ${source}`, dir, list: listOf(`-positions-${source}`) };
}

/** The digest of the games an index was made for: the app reads it only while they are served. */
function blocksOf(dir: string): string {
  const pack = openPack(dir);
  const manifest = pack.objects.find((o) => o.key.endsWith("/positions.json"))!;
  const body = gunzipSync(pack.read(manifest)).toString();
  pack.close();
  return (JSON.parse(body) as PositionsManifest).blocks;
}

/**
 * The latest index of a source to the public bucket: its shards, then its manifest. An index made
 * for games no longer served is read by nobody, so it goes first: Lumbra's two side by side
 * would be 7 GB.
 */
async function positionsUpload(source: PositionSource): Promise<boolean> {
  const index = positions(source);
  // An index names games by their place in its build: it goes up only once that build is up.
  const from = fs.readFileSync(path.join(index.dir, "from.txt"), "utf8").trim();
  const games = openPack(path.join(source === "lumbra" ? lumbraState().served : dirs.served, from));
  const live = new Uploaded(listOf(source === "lumbra" ? "-lumbra" : ""));
  const servedUp = games.objects.every((o) => live.has(o.key, o.sha256));
  games.close();
  if (!servedUp)
    throw new Error(
      `The ${source} build ${from} the index was made from is not wholly up yet: send it first.`,
    );
  const blocks = blocksOf(index.dir);
  if (before(index).every((dir) => blocksOf(dir) !== blocks)) await takeAway(index, true);
  return send(index);
}

/**
 * The broadcasts' index, kept with their build: built again when the build is newer than it,
 * sent, and the old one taken away. Run by the monthly commands after the build is up.
 */
async function positionsFollow(source: PositionSource): Promise<void> {
  const from = source === "lumbra" ? lumbraState().build : path.basename(latestBuild());
  if (!from) return;
  const dir = latestPositions(source);
  const built =
    dir && fs.existsSync(path.join(dir, "from.txt"))
      ? fs.readFileSync(path.join(dir, "from.txt"), "utf8").trim()
      : undefined;
  if (built !== from) await positionsBuild(source);
  if (await positionsUpload(source)) await takeAway(positions(source));
}

// ---------------------------------------------------------------------------------------------
// Kiming's rating history (`ratings.ts`)

function latestRatings(): string {
  const id = opt.build ?? fs.readFileSync(path.join(ratingsServed, "latest.txt"), "utf8").trim();
  return path.join(ratingsServed, id);
}

/** Every game's files from the copy of the store's results and line-ups, timed. */
/** The copy of results and line-ups the ratings are built from. */
const ratingsInput = () =>
  path.resolve(
    opt["ratings-data"] ??
      process.env.RATINGS_DATA ??
      path.join(os.homedir(), "kiming-ratings-data"),
  );

/**
 * Leaguepedia's whole table of team renames (about 1,300 rows, three questions three seconds
 * apart), kept in the ratings data for `ratings-build` as the daily job keeps it
 * (`leaguepedia.renames`): League's renamed teams are joined by it (RATINGS-V2.md §5.5).
 */
async function ratingsRenames(): Promise<void> {
  const PAGE = 500;
  const rows: LpRename[] = [];
  for (let offset = 0; offset < 20 * PAGE; offset += PAGE) {
    if (offset) await new Promise((r) => setTimeout(r, 3000));
    const res = await fetch(allRenamesUrl(offset), {
      headers: { "User-Agent": "Kiming/1.0 (https://kiming.vincentmay.com; non-commercial)" },
    });
    if (!res.ok) throw new Error(`Leaguepedia: HTTP ${res.status}`);
    const page = rowsOf<LpRename>(await res.json());
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  if (rows.length < PAGE) throw new Error(`Leaguepedia gave only ${rows.length} renames.`);
  const kept = rows.map((r) => ({
    day: String(r.day).slice(0, 10),
    oldName: r.oldName,
    newName: r.newName,
    ...(r.verb && { verb: r.verb }),
  }));
  const file = path.join(ratingsInput(), RENAMES_FILE);
  fs.writeFileSync(file, JSON.stringify(kept));
  log(`${kept.length} renames kept in ${file}.`);
}

async function ratingsBuild(): Promise<void> {
  if (opt.sample) {
    log(`Built the sample's files: ${buildSampleRatings(ratingsServed)}.`);
    return;
  }
  const input = ratingsInput();
  const report = await buildRatings({
    input,
    out: ratingsServed,
    games: opt.games ? opt.games.split(",") : RATED_GAMES,
    ...(opt.at && { now: Date.parse(`${opt.at}T00:00:00Z`) }),
    threads: Number(opt.threads),
    log,
  });
  const mb = (n: number) => (n / 1e6).toFixed(1);
  for (const g of report.games)
    log(
      `  ${g.game}: ${g.series} series, ${g.teams} teams, ${g.thenPoints} points then, ${g.months} months now, ${g.files} files, ${mb(g.bytes)} MB (${mb(g.gzipped)} MB gzipped)`,
    );
  log(`Built ${report.id} in ${(report.seconds / 60).toFixed(1)} min.`);
}

/** The latest ratings build on this machine, as R2 would serve it (`VITE_HISTORY_URL`). */
async function ratingsServe(): Promise<void> {
  const http = await import("node:http");
  const pack = openPack(latestRatings());
  const byKey = new Map(pack.objects.map((o) => [o.key, o]));
  http
    .createServer((req, res) => {
      const key = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname.slice(1));
      const found = byKey.get(key);
      res.setHeader("Access-Control-Allow-Origin", "*");
      if (!found) return void res.writeHead(404).end();
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Content-Encoding": "gzip",
        "Cache-Control": found.cache,
      });
      res.end(pack.read(found));
    })
    .listen(5831, () => log(`Serving ${path.basename(pack.dir)} at http://localhost:5831`));
}

/** The latest ratings build; its local builds stay, small as they are. */
const ratings = (): Build => ({
  what: "ratings",
  dir: latestRatings(),
  list: listOf("-ratings"),
});

/** The broadcasts: what Lichess has published since, the archive, a new build where it changed. */
async function broadcastsFollow(): Promise<void> {
  const manifest = await canonicalAll(await fetchAll());
  const latest = path.join(dirs.served, "latest.txt");
  const built = fs.existsSync(latest) ? fs.statSync(latest).mtimeMs : 0;
  if (!built || fs.statSync(manifestFile).mtimeMs > built) await buildAll(manifest);
  if (!(await send(broadcasts()))) return;
  await takeAway(broadcasts());
  // The position index names the build's games: built again with it, sent after it.
  await positionsFollow("lichess-broadcast");
}

/** Lumbra: the latest build, where it is not wholly up yet, and its index. */
async function lumbraFollow(): Promise<void> {
  if (!lumbraState().build || !(await send(lumbra()))) return;
  await takeAway(lumbra());
  await positionsFollow("lumbra");
}

/**
 * Each in turn; one the storage has no room for waits for the others, which may make some (a run
 * stopped before it took away what it had replaced), and is tried again as long as any gets on.
 */
async function inTurn(steps: (() => Promise<void>)[]): Promise<void> {
  const refused: typeof steps = [];
  let why: NoRoom | undefined;
  for (const step of steps)
    try {
      await step();
    } catch (err) {
      if (!(err instanceof NoRoom)) throw err;
      why = err;
      log(err.message);
      refused.push(step);
    }
  if (refused.length === steps.length && why) throw why;
  if (refused.length) await inTurn(refused);
}

switch (command) {
  case "ratings-renames":
    await ratingsRenames();
    break;
  case "ratings-build":
    await ratingsBuild();
    break;
  case "ratings-serve":
    await ratingsServe();
    break;
  case "ratings-upload":
    await send(ratings());
    break;
  case "ratings-prune":
    await pruneBuild(ratings(), writerOf(), await theBudget(), log);
    break;
  case "serve":
    await serve();
    break;
  case "fetch":
    await fetchAll();
    break;
  case "canonical":
    await canonicalAll(await fetchChecksums());
    break;
  case "lumbra-canonical": {
    const file = lumbraFile();
    await writeLumbra(file, dirs.archive, lumbraEdition(file), Number(opt.threads), log);
    break;
  }
  case "people": {
    const { summary } = await fetchPeople(data, log);
    log(JSON.stringify(summary, null, 1));
    break;
  }
  case "build":
    await buildAll(readManifest());
    break;
  case "upload":
    await send(broadcasts());
    break;
  case "prune":
    await takeAway(broadcasts());
    break;
  case "usage":
    await theBudget();
    break;
  case "writer":
    setUpWriter();
    break;
  case "convex":
    loadSearch();
    break;
  case "run": {
    const t0 = Date.now();
    // Asked first: without a budget nothing could go up, and the building would be for nothing.
    await theBudget();
    await broadcastsFollow();
    log(`Done in ${((Date.now() - t0) / 60_000).toFixed(1)} min.`);
    break;
  }
  case "lumbra-build":
    await lumbraBuildAll();
    break;
  case "lumbra-upload":
    await send(lumbra());
    break;
  case "lumbra-prune":
    await takeAway(lumbra());
    break;
  case "positions":
    await positionsBuild(positionSource());
    break;
  case "positions-upload":
    await positionsUpload(positionSource());
    break;
  case "positions-prune":
    await takeAway(positions(positionSource()));
    break;
  case "continue": {
    // The monthly run, unattended: the broadcasts' new month first (a few tens of thousands of
    // writes), then as much of Lumbra as the budget has left. Safe to run again: what is up is
    // never sent twice.
    const t0 = Date.now();
    await theBudget();
    await inTurn([broadcastsFollow, lumbraFollow]);
    log(`Done in ${((Date.now() - t0) / 60_000).toFixed(1)} min.`);
    break;
  }
  default:
    throw new Error(`Unknown command: ${command}`);
}
