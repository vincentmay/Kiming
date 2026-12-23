/**
 * Sending the files to R2.
 *
 * The files go through the writer Worker (`writer/`) in signed batches: the Cloudflare API allows
 * a token about four writes a second, the binding hundreds. Each file is still one write (class
 * A), each time it is tried; a file whose name is already up is never sent again. Every upload
 * goes through `uploadBuild`, which keeps to the budget (`budget.ts`): one the storage has no room
 * for does not start, and one the period's writes do not cover stops there and carries on in the
 * next period. Manifests go last, and only once every file they name is up: until then the app
 * keeps reading the previous build, whole.
 */
import { spawnSync } from "node:child_process";
import { createHash, createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Budget } from "./budget.ts";
import { SHORT, type Pack, type StoredObject, openPack } from "./store.ts";

/**
 * Files and bytes a batch holds at most. On the free plan a Worker has 10 ms of CPU a request,
 * and hashing the body is most of it: a batch the writer cannot finish is split in two and sent
 * again (`sendSplitting`).
 */
const BATCH_FILES = 120;
const BATCH_BYTES = 600_000;
const PARALLEL = 8;
/** What R2 keeps of a file beside its body (name, type, cache time), in bytes: measured. */
const METADATA = 101;
/**
 * How long the files a build replaced stay after its manifests went up: a manifest is kept five
 * minutes by browsers and caches, and five more by an open page (`apps/web/src/data/history.ts`).
 */
const GRACE = 10 * 60_000;

const sizeOf = (objects: { length: number }[]) =>
  objects.reduce((n, o) => n + o.length + METADATA, 0);

/**
 * Which names are up, with the hash they went up with and their size (not known for those of
 * before December 2026): one line a file, appended as they go.
 */
export class Uploaded {
  private map = new Map<string, string>();
  private sizes = new Map<string, number>();
  private file: string;
  constructor(file: string) {
    this.file = file;
    if (fs.existsSync(file))
      for (const line of fs.readFileSync(file, "utf8").split("\n")) {
        const [sha, key, size] = line.split(" ");
        if (sha && key) this.map.set(key, sha);
        if (key && size) this.sizes.set(key, Number(size));
      }
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  has(key: string, sha: string): boolean {
    return this.map.get(key) === sha;
  }
  /** A file named by its content is up once it is up at all. */
  hasName(key: string): boolean {
    return this.map.has(key);
  }
  sizeOf(key: string): number | undefined {
    return this.sizes.get(key);
  }
  private line(key: string): string {
    const size = this.sizes.get(key);
    return `${this.map.get(key)} ${key}${size === undefined ? "" : ` ${size}`}\n`;
  }
  add(entries: { key: string; sha256: string; length: number }[]): void {
    if (!entries.length) return;
    for (const e of entries) {
      this.map.set(e.key, e.sha256);
      this.sizes.set(e.key, e.length);
    }
    fs.appendFileSync(this.file, entries.map((e) => this.line(e.key)).join(""));
  }
  get size(): number {
    return this.map.size;
  }
  keys(): string[] {
    return [...this.map.keys()];
  }
  /** Forget names taken away, and write the list again without them. */
  remove(keys: string[]): void {
    for (const key of keys) this.map.delete(key);
    fs.writeFileSync(
      this.file,
      this.keys()
        .map((key) => this.line(key))
        .join(""),
    );
  }
}

/** One kind of files the importer builds: the broadcasts', Lumbra's, an index, the ratings. */
export interface Build {
  /** What the log calls it. */
  what: string;
  /** The build to send; those before it are its neighbours in the same folder. */
  dir: string;
  /** The list of what is up of this kind: each has its own, so that one never prunes another. */
  list: string;
  /** Names to send first. */
  order?: string[];
}

/** The builds of a kind before this one, by their folders' names (the time they were made). */
export function before(build: Build): string[] {
  const home = path.dirname(build.dir);
  return fs
    .readdirSync(home)
    .filter((id) => id < path.basename(build.dir))
    .map((id) => path.join(home, id))
    .filter((dir) => fs.existsSync(path.join(dir, "index.ndjson")));
}

/**
 * The files a build replaces, with their sizes: what is up and what the builds before it name,
 * less what it names itself. A batch that failed may have put files the list does not have, so
 * the builds are asked too. A manifest is only ever replaced. `begun`: files of its own are up,
 * not only those it shares with the builds before it.
 */
function replaced(
  build: Build,
  pack: Pack,
  uploaded: Uploaded,
): { gone: Map<string, number>; bytes: number; begun: boolean } {
  const old = new Map<string, number>();
  for (const dir of before(build)) {
    const earlier = openPack(dir);
    for (const o of earlier.objects) old.set(o.key, o.length);
    earlier.close();
  }
  const named = /\.[0-9a-f]{12}\.json$/;
  const keep = new Set(pack.objects.map((o) => o.key));
  const gone = new Map<string, number>();
  for (const key of [...uploaded.keys(), ...old.keys()]) {
    if (keep.has(key) || !named.test(key)) continue;
    const length = uploaded.hasName(key) ? (uploaded.sizeOf(key) ?? old.get(key)) : undefined;
    gone.set(key, length === undefined ? 0 : sizeOf([{ length }]));
  }
  return {
    gone,
    bytes: [...gone.values()].reduce((a, b) => a + b, 0),
    begun: [...keep].some((key) => named.test(key) && uploaded.hasName(key) && !old.has(key)),
  };
}

/**
 * Once a build is wholly up: take away the files it replaced, which on R2 is free, and say which
 * local builds came before it. Two builds side by side would not fit the free storage for long.
 * Files nothing reads any more (`dead`) go before the build is up, and never lie beside it.
 */
export async function pruneBuild(
  build: Build,
  writer: Writer,
  budget: Budget,
  log: (line: string) => void,
  { dead = false, grace = GRACE }: { dead?: boolean; grace?: number } = {},
): Promise<string[]> {
  const pack = openPack(build.dir);
  pack.close();
  const uploaded = new Uploaded(build.list);
  if (!dead && !pack.objects.every((o) => uploaded.has(o.key, o.sha256)))
    throw new Error(`The latest build (${build.what}) is not wholly up yet: send it first.`);
  const gone = [...replaced(build, pack, uploaded).gone];
  // The list was last written when the manifests went up.
  const wait = gone.length && !dead ? fs.statSync(build.list).mtimeMs + grace - Date.now() : 0;
  if (wait > 0) {
    log(`  ${Math.ceil(wait / 60_000)} min until no page reads the files it replaced`);
    await new Promise((r) => setTimeout(r, wait));
  }
  for (let at = 0; at < gone.length; at += 500) {
    const some = gone.slice(at, at + 500);
    const keys = some.map(([key]) => key);
    const body = Buffer.from(JSON.stringify({ keys }));
    const ts = String(Date.now());
    const res = await fetch(`${writer.url}/delete`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-kiming-ts": ts,
        "x-kiming-sig": signBatch(writer.secret, ts, body),
      },
      body: new Uint8Array(body),
    });
    if (!res.ok) throw new Error(`writer: ${res.status} ${(await res.text()).slice(0, 200)}`);
    uploaded.remove(keys);
    budget.count(build.what, 0, -some.reduce((n, [, size]) => n + size, 0));
    log(`  ${at + some.length} of ${gone.length} taken away`);
  }
  log(`${build.what}: ${gone.length} replaced files taken away.`);
  return before(build);
}

/** A batch's body, as the writer reads it. */
export function encodeBatch(files: { key: string; cache: string; body: Buffer }[]): Buffer {
  const list = Buffer.from(
    JSON.stringify(files.map((f) => ({ key: f.key, length: f.body.length, cache: f.cache }))),
  );
  const head = Buffer.alloc(4);
  head.writeUInt32BE(list.length);
  return Buffer.concat([head, list, ...files.map((f) => f.body)]);
}

/** The signature the writer checks: HMAC-SHA256 over the time and the body's SHA-256. */
export function signBatch(secret: string, ts: string, body: Buffer): string {
  const digest = createHash("sha256").update(body).digest("hex");
  return createHmac("sha256", secret).update(`${ts}.${digest}`).digest("hex");
}

/**
 * The files of a pack still to send: everything not yet up, manifests apart; in the order
 * given (the keys named there first, as named), else the pack's own.
 */
export function plan(
  pack: Pack,
  uploaded: Uploaded,
  order?: string[],
): { files: StoredObject[]; manifests: StoredObject[] } {
  const files: StoredObject[] = [];
  const manifests: StoredObject[] = [];
  for (const o of pack.objects) {
    if (o.cache === SHORT) {
      if (!uploaded.has(o.key, o.sha256)) manifests.push(o);
    } else if (!uploaded.hasName(o.key)) files.push(o);
  }
  if (order) {
    const rank = new Map(order.map((key, i) => [key, i]));
    const at = (o: StoredObject) => rank.get(o.key) ?? order.length;
    files.sort((a, b) => at(a) - at(b));
  }
  return { files, manifests };
}

export interface Writer {
  url: string;
  secret: string;
}

class TooBig extends Error {}

/** Send a batch; one the writer has no time for goes again as two halves. */
async function sendSplitting(
  writer: Writer,
  pack: Pack,
  batch: StoredObject[],
  tried: (writes: number) => void,
): Promise<void> {
  try {
    await send(writer, pack, batch, tried);
  } catch (err) {
    if (!(err instanceof TooBig)) throw err;
    const half = Math.ceil(batch.length / 2);
    await sendSplitting(writer, pack, batch.slice(0, half), tried);
    await sendSplitting(writer, pack, batch.slice(half), tried);
  }
}

async function send(
  writer: Writer,
  pack: Pack,
  batch: StoredObject[],
  tried: (writes: number) => void,
): Promise<void> {
  const body = encodeBatch(batch.map((o) => ({ key: o.key, cache: o.cache, body: pack.read(o) })));
  for (let attempt = 1; ; attempt++) {
    // Counted before it is sent, and each time: a batch that fails may have put every file.
    tried(batch.length);
    const ts = String(Date.now());
    const res = await fetch(`${writer.url}/put`, {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "x-kiming-ts": ts,
        "x-kiming-sig": signBatch(writer.secret, ts, body),
      },
      body: new Uint8Array(body),
    }).catch((err: Error) => ({ ok: false, status: 0, text: async () => err.message }));
    if (res.ok) return;
    const text = await res.text();
    // Cloudflare's own error page names its error ("Error 1102": the Worker ran out of time).
    const why = `${res.status} ${/Error \d+/.exec(text)?.[0] ?? /<title>([^<]*)/.exec(text)?.[1] ?? text.slice(0, 200)}`;
    if (res.status === 503 && /resource limits/.test(why) && batch.length > 1) throw new TooBig();
    if (attempt >= 5 || res.status === 400 || res.status === 401) throw new Error(`writer: ${why}`);
    await new Promise((r) => setTimeout(r, 2_000 * attempt));
  }
}

/**
 * Send what is not up yet of a build, as far as the budget goes. True once it is wholly up
 * (manifests included): `pruneBuild` may follow.
 */
export async function uploadBuild(
  build: Build,
  writer: Writer,
  budget: Budget,
  log: (line: string) => void,
): Promise<boolean> {
  const t0 = Date.now();
  const pack = openPack(build.dir);
  try {
    const uploaded = new Uploaded(build.list);
    const { files, manifests } = plan(pack, uploaded, build.order);
    const all = files.length + manifests.length;
    log(
      `${build.what}: ${all} of ${pack.objects.length} files of ${path.basename(build.dir)} to send; ${budget.writesLeft} writes left.`,
    );
    // Only a build that goes up whole lets the files it replaces go; one cut short keeps both.
    const whole = all <= budget.writesLeft;
    const now = files.slice(0, budget.writesLeft);
    if (now.length || (whole && all)) {
      const old = replaced(build, pack, uploaded);
      const add = sizeOf(whole ? [...now, ...manifests] : now);
      budget.check(build.what, add, whole ? old.bytes : 0, old.begun);
    }
    const batches: StoredObject[][] = [];
    let batch: StoredObject[] = [];
    let bytes = 0;
    for (const o of now) {
      if (batch.length >= BATCH_FILES || (batch.length && bytes + o.length > BATCH_BYTES)) {
        batches.push(batch);
        batch = [];
        bytes = 0;
      }
      batch.push(o);
      bytes += o.length;
    }
    if (batch.length) batches.push(batch);
    let sent = 0;
    let next = 0;
    let shown = 0;
    const put = async (b: StoredObject[]) => {
      budget.count(build.what, 0, sizeOf(b));
      await sendSplitting(writer, pack, b, (writes) => budget.count(build.what, writes, 0));
      uploaded.add(b);
      sent += b.length;
    };
    const worker = async () => {
      // Batches tried again cost writes too: the budget is asked before each.
      while (next < batches.length && batches[next]!.length <= budget.writesLeft) {
        await put(batches[next++]!);
        if (sent - shown >= 2_000 || next === batches.length) {
          shown = sent;
          log(`  ${sent} of ${now.length} files up (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
        }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    if (sent === files.length && manifests.length && manifests.length <= budget.writesLeft)
      await put(manifests);
    const complete = sent === all;
    log(
      complete
        ? `${build.what}: wholly up.`
        : `${build.what}: ${all - sent} files left; run again ${budget.when(all - sent)}.`,
    );
    return complete;
  } finally {
    pack.close();
  }
}

/** Wrangler, as the owner has it logged in, run from the app's folder. */
export function wrangler(args: string[], cwd: string, input?: string): string {
  const run = spawnSync("npx", ["--yes", "wrangler@4.169.1", ...args], {
    cwd,
    shell: true,
    encoding: "utf8",
    input,
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
  });
  if (run.status !== 0)
    throw new Error(
      `wrangler ${args.slice(0, 3).join(" ")}: ${(run.stderr || run.stdout).slice(-600)}`,
    );
  return run.stdout;
}
