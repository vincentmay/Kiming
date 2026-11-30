/**
 * Kiming's chess history importer. From the repository's root:
 *
 *     pnpm --filter @bearing/history history run        # everything still to do, resumable
 *     pnpm --filter @bearing/history history fetch      # Lichess's monthly files
 *     pnpm --filter @bearing/history history canonical  # the canonical archive, a month a file
 *     pnpm --filter @bearing/history history people     # chess people from Wikidata, pictures from Commons
 *     pnpm --filter @bearing/history history build      # the served files, from the archive
 *     pnpm --filter @bearing/history history upload     # the served files to kiming-history
 *     pnpm --filter @bearing/history history archive    # canonical and raw files to kiming-archive
 *     pnpm --filter @bearing/history history prune      # files no current build names, taken away
 *     pnpm --filter @bearing/history history serve      # the latest build on localhost:5830
 *     pnpm --filter @bearing/history history writer     # deploy the writer Worker, set its secret
 *     pnpm --filter @bearing/history history convex --prod   # players and people to the search (finds)
 *
 * Options: --data <dir> (default ~/kiming-history-data, or KIMING_HISTORY_DATA), --from and
 * --to <yyyy-mm>, --seed <dir> (earlier downloads to copy instead of fetching), --threads <n>,
 * --max-writes <n> (writes to R2 this run, default 900000), --build <id>. `convex` needs --prod or
 * --deployment <name>: it never picks a deployment by itself; --people-only loads the people of
 * note alone (to try search on a development deployment without the whole list).
 *
 * Downloads are untrusted data: they stay in the data folder, apart from these scripts.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { build } from "./build.ts";
import { type Manifest, type MonthEntry, SCHEMA, canonicalPath } from "./canonical.ts";
import { ensureRaw, fetchChecksums, fileOfMonth, monthOfFile } from "./fetch.ts";
import { writeMonths } from "./month.ts";
import { openPack } from "./store.ts";
import { Uploaded, type Writer, prune, uploadArchive, uploadPack, wrangler } from "./upload.ts";
import { fetchPeople, readPeople } from "./wikidata.ts";

const SOURCE = "lichess-broadcast" as const;
const PUBLIC = "kiming-history";
const PRIVATE = "kiming-archive";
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
    "max-writes": { type: "string", default: "900000" },
    build: { type: "string" },
    prod: { type: "boolean", default: false },
    deployment: { type: "string" },
    "people-only": { type: "boolean", default: false },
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
const log = (line: string) => console.log(line);
let writesLeft = Number(opt["max-writes"]);

const inRange = (month: string) => month >= opt.from && (!opt.to || month <= opt.to);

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

async function uploadServed(): Promise<boolean> {
  const pack = openPack(latestBuild());
  const uploaded = new Uploaded(path.join(dirs.state, `uploaded-${PUBLIC}.txt`));
  log(
    `Uploading ${path.basename(pack.dir)}: ${pack.objects.length} files, ${uploaded.size} up before.`,
  );
  const r = await uploadPack(pack, writerOf(), uploaded, writesLeft, log);
  pack.close();
  writesLeft -= r.writes;
  log(
    `${r.writes} writes in ${r.seconds.toFixed(0)} s; ${r.complete ? "the build is wholly up" : "more to send: run again"}.`,
  );
  return r.complete;
}

/**
 * Once the latest build is wholly up: take away the files neither it nor the build before it
 * names, and the local copies of builds older than those two.
 */
async function pruneOld(): Promise<void> {
  const latest = latestBuild();
  const builds = fs
    .readdirSync(dirs.served)
    .filter((d) => fs.existsSync(path.join(dirs.served, d, "index.ndjson")))
    .sort();
  const at = builds.indexOf(path.basename(latest));
  const kept = builds.slice(Math.max(0, at - 1), at + 1);
  const keep = new Set<string>();
  for (const id of kept) {
    const p = openPack(path.join(dirs.served, id));
    for (const o of p.objects) keep.add(o.key);
    p.close();
  }
  const uploaded = new Uploaded(path.join(dirs.state, `uploaded-${PUBLIC}.txt`));
  const pack = openPack(latest);
  const up = pack.objects.every((o) => uploaded.has(o.key, o.sha256));
  pack.close();
  if (!up) throw new Error("The latest build is not wholly up yet: run `history upload` first.");
  const gone = await prune(writerOf(), uploaded, keep, log);
  for (const id of builds.slice(0, Math.max(0, at - 1)))
    fs.rmSync(path.join(dirs.served, id), { recursive: true, force: true });
  log(`Pruned ${gone} files; builds kept: ${kept.join(", ")}.`);
}

function uploadPrivate(manifest: Manifest): void {
  const uploaded = new Uploaded(path.join(dirs.state, `uploaded-${PRIVATE}.txt`));
  const files = [
    ...manifest.months.map((m) => ({
      key: m.path,
      file: path.join(dirs.archive, m.path),
      type: "application/x-ndjson",
    })),
    ...manifest.months.map((m) => ({
      key: `raw/${m.source}/${m.raw.name}`,
      file: path.join(dirs.raw, m.raw.name),
      type: "application/zstd",
    })),
    {
      key: `raw/${SOURCE}/sha256sums.txt`,
      file: path.join(dirs.raw, "sha256sums.txt"),
      type: "text/plain",
    },
    { key: "canonical/MANIFEST.json", file: manifestFile, type: "application/json" },
  ].filter((f) => fs.existsSync(f.file));
  const writes = uploadArchive(files, PRIVATE, APP, uploaded, writesLeft, log);
  writesLeft -= writes;
  log(`Archive: ${writes} writes.`);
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
  const rows = fs
    .readFileSync(path.join(latestBuild(), "search.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as { person?: unknown })
    .filter((row) => !opt["people-only"] || row.person);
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
  const pack = openPack(latestBuild());
  const byKey = new Map(pack.objects.map((o) => [o.key, o]));
  http
    .createServer((req, res) => {
      const key = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname.slice(1));
      const o = byKey.get(key);
      res.setHeader("Access-Control-Allow-Origin", "*");
      if (!o) return void res.writeHead(404).end();
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Content-Encoding": "gzip",
        "Cache-Control": o.cache,
      });
      res.end(pack.read(o));
    })
    .listen(5830, () => log(`Serving ${path.basename(pack.dir)} at http://localhost:5830`));
}

switch (command) {
  case "serve":
    await serve();
    break;
  case "fetch":
    await fetchAll();
    break;
  case "canonical":
    await canonicalAll(await fetchChecksums());
    break;
  case "people": {
    const { summary } = await fetchPeople(data, log);
    log(JSON.stringify(summary, null, 1));
    break;
  }
  case "build":
    await buildAll(readManifest());
    break;
  case "upload":
    await uploadServed();
    break;
  case "prune":
    await pruneOld();
    break;
  case "archive":
    uploadPrivate(readManifest());
    break;
  case "writer":
    setUpWriter();
    break;
  case "convex":
    loadSearch();
    break;
  case "run": {
    const t0 = Date.now();
    const sums = await fetchAll();
    const manifest = await canonicalAll(sums);
    const latest = fs.existsSync(path.join(dirs.served, "latest.txt"));
    const before = latest ? fs.statSync(path.join(dirs.served, "latest.txt")).mtimeMs : 0;
    // A new build only when the archive has changed since the last one.
    if (!latest || fs.statSync(manifestFile).mtimeMs > before) await buildAll(manifest);
    if (await uploadServed()) await pruneOld();
    uploadPrivate(manifest);
    log(`Done in ${((Date.now() - t0) / 60_000).toFixed(1)} min.`);
    break;
  }
  default:
    throw new Error(`Unknown command: ${command}`);
}
