/**
 * Sending the files to R2.
 *
 * The public files go through the writer Worker (`writer/`) in signed batches of up to 300:
 * the Cloudflare API allows a token about four writes a second, the binding hundreds. Each
 * file is still one write (class A); a file whose name is already up is never sent again, and
 * a run can stop after a given number of writes, so the first upload can be spread over months
 * to stay inside the free million writes a month. Manifests go last, and only once every file
 * they name is up: until then the app keeps reading the previous build, whole.
 *
 * The private archive (canonical months, raw downloads) goes through Wrangler, a file at a
 * time: a few hundred files, most of them too large for a batch.
 */
import { spawnSync } from "node:child_process";
import { createHash, createHmac } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { SHORT, type Pack, type StoredObject } from "./store.ts";

/**
 * Files and bytes a batch holds at most. On the free plan a Worker has 10 ms of CPU a request,
 * and hashing the body is most of it: a batch the writer cannot finish is split in two and sent
 * again (`sendSplitting`).
 */
const BATCH_FILES = 120;
const BATCH_BYTES = 600_000;
const PARALLEL = 8;

/** Which names are up, with the hash they went up with: one line a file, appended as they go. */
export class Uploaded {
  private map = new Map<string, string>();
  private file: string;
  constructor(file: string) {
    this.file = file;
    if (fs.existsSync(file))
      for (const line of fs.readFileSync(file, "utf8").split("\n")) {
        const [sha, key] = line.split(" ");
        if (sha && key) this.map.set(key, sha);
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
  add(entries: { key: string; sha256: string }[]): void {
    if (!entries.length) return;
    for (const e of entries) this.map.set(e.key, e.sha256);
    fs.appendFileSync(this.file, entries.map((e) => `${e.sha256} ${e.key}\n`).join(""));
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
    fs.writeFileSync(this.file, [...this.map].map(([key, sha]) => `${sha} ${key}\n`).join(""));
  }
}

/**
 * Take away files that no build of the two newest names: what a month's build replaced. The
 * build before stays a while, for a browser that read the old manifest a moment ago. Deletes
 * are free on R2.
 */
export async function prune(
  writer: Writer,
  uploaded: Uploaded,
  keep: Set<string>,
  log: (line: string) => void,
): Promise<number> {
  const gone = uploaded.keys().filter((k) => !keep.has(k) && /\.[0-9a-f]{12}\.json$/.test(k));
  for (let at = 0; at < gone.length; at += 500) {
    const keys = gone.slice(at, at + 500);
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
    log(`  ${Math.min(at + 500, gone.length)} of ${gone.length} taken away`);
  }
  return gone.length;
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
async function sendSplitting(writer: Writer, pack: Pack, batch: StoredObject[]): Promise<void> {
  try {
    await send(writer, pack, batch);
  } catch (err) {
    if (!(err instanceof TooBig)) throw err;
    const half = Math.ceil(batch.length / 2);
    await sendSplitting(writer, pack, batch.slice(0, half));
    await sendSplitting(writer, pack, batch.slice(half));
  }
}

async function send(writer: Writer, pack: Pack, batch: StoredObject[]): Promise<void> {
  const body = encodeBatch(batch.map((o) => ({ key: o.key, cache: o.cache, body: pack.read(o) })));
  for (let attempt = 1; ; attempt++) {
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
 * Send what is not up yet, at most `maxWrites` files. Returns the writes made and whether the
 * build is now wholly up (manifests included).
 */
export async function uploadPack(
  pack: Pack,
  writer: Writer,
  uploaded: Uploaded,
  maxWrites: number,
  log: (line: string) => void,
  order?: string[],
  /** Told of each batch's writes as it goes up: a run that is stopped has still counted them. */
  wrote?: (n: number) => void,
): Promise<{ writes: number; complete: boolean; seconds: number; left: number }> {
  const t0 = Date.now();
  const { files, manifests } = plan(pack, uploaded, order);
  const budget = Math.max(0, maxWrites);
  const now = files.slice(0, budget);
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
  let writes = 0;
  let next = 0;
  let shown = 0;
  const worker = async () => {
    while (next < batches.length) {
      const b = batches[next++]!;
      await sendSplitting(writer, pack, b);
      uploaded.add(b);
      wrote?.(b.length);
      writes += b.length;
      if (writes - shown >= 2_000 || next === batches.length) {
        shown = writes;
        log(`  ${writes} of ${now.length} files up (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
      }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  let complete = now.length === files.length;
  if (complete && manifests.length && writes + manifests.length <= budget) {
    await sendSplitting(writer, pack, manifests);
    uploaded.add(manifests);
    wrote?.(manifests.length);
    writes += manifests.length;
  } else if (manifests.length) complete = false;
  return {
    writes,
    complete,
    seconds: (Date.now() - t0) / 1000,
    left: files.length - now.length + (complete ? 0 : manifests.length),
  };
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

/** Put local files into the private archive bucket, those not up yet, at most `maxWrites`. */
export function uploadArchive(
  files: { key: string; file: string; type: string }[],
  bucket: string,
  cwd: string,
  uploaded: Uploaded,
  maxWrites: number,
  log: (line: string) => void,
): number {
  let writes = 0;
  for (const f of files) {
    if (writes >= maxWrites) break;
    const sha = createHash("sha256").update(fs.readFileSync(f.file)).digest("hex");
    if (uploaded.has(f.key, sha)) continue;
    wrangler(
      [
        "r2",
        "object",
        "put",
        `${bucket}/${f.key}`,
        "--file",
        JSON.stringify(f.file),
        "--content-type",
        f.type,
        "--remote",
      ],
      cwd,
    );
    uploaded.add([{ key: f.key, sha256: sha }]);
    writes++;
    log(`  archive: ${f.key}`);
  }
  return writes;
}
