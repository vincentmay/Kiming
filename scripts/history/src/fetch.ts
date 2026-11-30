/**
 * Lichess's monthly broadcast files, fetched the polite way: one at a time, each only once,
 * resumed where a download broke off, and checked against the checksums Lichess publishes.
 * The files are untrusted data and stay in their own folder, apart from the scripts.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export const LICHESS = "https://database.lichess.org/broadcast";
const AGENT = {
  "User-Agent": "Kiming history importer/1.0 (https://kiming.vincentmay.com; non-commercial)",
};

/** "lichess_db_broadcast_2026-10.pgn.zst" is the month "2026-10". */
export function monthOfFile(name: string): string | undefined {
  return /^lichess_db_broadcast_(\d{4}-\d{2})\.pgn\.zst$/.exec(name)?.[1];
}

export const fileOfMonth = (month: string) => `lichess_db_broadcast_${month}.pgn.zst`;

/** Lichess's `sha256sums.txt`: the published files and their checksums, by file name. */
export function parseChecksums(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split("\n")) {
    const m = /^([0-9a-f]{64})\s+\*?(\S+)$/.exec(line.trim());
    if (m && monthOfFile(m[2]!)) out.set(m[2]!, m[1]!);
  }
  return out;
}

export async function fetchChecksums(): Promise<Map<string, string>> {
  const res = await fetch(`${LICHESS}/sha256sums.txt`, { headers: AGENT });
  if (!res.ok) throw new Error(`sha256sums.txt: HTTP ${res.status}`);
  return parseChecksums(await res.text());
}

export async function sha256File(file: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(fs.createReadStream(file), hash);
  return hash.digest("hex");
}

/**
 * The month's file in `rawDir`, downloaded unless a copy with the right checksum is there or
 * in `seedDir` (an earlier download elsewhere on this machine). A broken-off download resumes
 * with a range request.
 */
export async function ensureRaw(
  month: string,
  sha256: string,
  rawDir: string,
  seedDir?: string,
): Promise<{ file: string; fetched: boolean }> {
  const name = fileOfMonth(month);
  const file = path.join(rawDir, name);
  fs.mkdirSync(rawDir, { recursive: true });
  if (fs.existsSync(file) && (await sha256File(file)) === sha256) return { file, fetched: false };
  const seed = seedDir ? path.join(seedDir, name) : undefined;
  if (seed && fs.existsSync(seed) && (await sha256File(seed)) === sha256) {
    fs.copyFileSync(seed, file);
    return { file, fetched: false };
  }
  const part = `${file}.part`;
  for (let attempt = 1; ; attempt++) {
    const have = fs.existsSync(part) ? fs.statSync(part).size : 0;
    const res = await fetch(`${LICHESS}/${name}`, {
      headers: { ...AGENT, ...(have && { Range: `bytes=${have}-` }) },
    });
    if (res.status === 416) fs.rmSync(part, { force: true });
    else if (!res.ok || !res.body) throw new Error(`${name}: HTTP ${res.status}`);
    else {
      const append = res.status === 206;
      try {
        await pipeline(
          Readable.fromWeb(res.body as never),
          fs.createWriteStream(part, { flags: append ? "a" : "w" }),
        );
      } catch (err) {
        if (attempt >= 5) throw err;
        await new Promise((r) => setTimeout(r, 5_000 * attempt));
        continue;
      }
      if ((await sha256File(part)) === sha256) {
        fs.renameSync(part, file);
        return { file, fetched: true };
      }
      fs.rmSync(part, { force: true });
    }
    if (attempt >= 5) throw new Error(`${name}: checksum never matched`);
    await new Promise((r) => setTimeout(r, 5_000 * attempt));
  }
}
