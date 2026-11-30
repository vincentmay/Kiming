/**
 * One month of the source to one month of the canonical archive. Months are independent, so
 * several are made at once, each on a thread of its own (`month-worker.ts`).
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";
import zlib from "node:zlib";
import { pgnReader } from "./pgn.ts";

export interface MonthResult {
  month: string;
  games: number;
  skipped: Record<string, number>;
  bytes: number;
  sha256: string;
}

/** Read the month's PGN (zstd) and write its canonical file (NDJSON, gzip), atomically. */
export async function writeMonth(raw: string, month: string, out: string): Promise<MonthResult> {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const part = `${out}.part`;
  const gzip = zlib.createGzip({ level: 9 });
  const sink = fs.createWriteStream(part);
  gzip.pipe(sink);
  const lines: string[] = [];
  let games = 0;
  const skipped: Record<string, number> = {};
  const reader = pgnReader(month, (read) => {
    if ("skip" in read) skipped[read.skip] = (skipped[read.skip] ?? 0) + 1;
    else {
      games++;
      lines.push(JSON.stringify(read.game));
    }
  });
  const flush = async () => {
    if (!lines.length) return;
    const text = lines.join("\n") + "\n";
    lines.length = 0;
    if (!gzip.write(text)) await new Promise((r) => gzip.once("drain", r));
  };
  const source = fs.createReadStream(raw).pipe(zlib.createZstdDecompress());
  source.setEncoding("utf8");
  for await (const chunk of source) {
    reader.push(chunk as string);
    await flush();
  }
  reader.end();
  await flush();
  gzip.end();
  await new Promise<void>((resolve, reject) => {
    sink.on("finish", resolve);
    sink.on("error", reject);
  });
  const body = fs.readFileSync(part);
  fs.renameSync(part, out);
  return {
    month,
    games,
    skipped,
    bytes: body.length,
    sha256: createHash("sha256").update(body).digest("hex"),
  };
}

/** Make several months at once, `threads` at a time; results in the order the jobs were given. */
export async function writeMonths(
  jobs: { raw: string; month: string; out: string }[],
  threads: number,
  done: (r: MonthResult) => void,
): Promise<MonthResult[]> {
  const results: MonthResult[] = [];
  let next = 0;
  const worker = new URL("./month-worker.ts", import.meta.url);
  const run = async () => {
    while (next < jobs.length) {
      const job = jobs[next++]!;
      const result = await new Promise<MonthResult>((resolve, reject) => {
        const w = new Worker(worker, { workerData: job });
        w.once("message", resolve);
        w.once("error", reject);
        w.once("exit", (code) => code && reject(new Error(`${job.month}: worker exit ${code}`)));
      });
      results.push(result);
      done(result);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, threads) }, run));
  return jobs.map((j) => results.find((r) => r.month === j.month)!);
}
