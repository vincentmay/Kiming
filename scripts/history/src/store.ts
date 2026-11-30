/**
 * The served files of one build, before they go to R2: one pack of gzipped bodies and an index
 * a line each, rather than hundreds of thousands of small files on disk. A file's name carries
 * the hash of its content, so a file that did not change keeps its name and is not sent again.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

/** How long a file may be kept: a year and never asked again, or five minutes for a manifest. */
export const IMMUTABLE = "public, max-age=31536000, immutable";
export const SHORT = "public, max-age=300";

export interface StoredObject {
  key: string;
  offset: number;
  length: number;
  /** Changes with the content; for a manifest, what tells whether it must be sent again. */
  sha256: string;
  cache: string;
}

/** The first characters of the content's hash, for a file's name: 48 bits are plenty. */
export function contentHash(body: string): string {
  return createHash("sha256").update(body).digest("hex").slice(0, 12);
}

/** JSON as the files write it: no spaces. */
export const json = (value: unknown) => JSON.stringify(value);

export class PackWriter {
  private fd: number;
  private offset = 0;
  private index: StoredObject[] = [];
  private keys = new Set<string>();
  private dir: string;
  bytes = 0;

  constructor(dir: string) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    this.fd = fs.openSync(path.join(dir, "objects.bin"), "w");
  }

  /** Add one file; a key already added is not added twice. */
  put(key: string, body: string, cache: string = IMMUTABLE): void {
    // The writer takes plain names only (`writer/worker.ts`); better to fail here than mid-upload.
    if (!/^[A-Za-z0-9._~/-]+$/.test(key)) throw new Error(`Not a plain name: ${key}`);
    if (this.keys.has(key)) return;
    this.keys.add(key);
    const gz = zlib.gzipSync(body, { level: 9 });
    fs.writeSync(this.fd, gz);
    this.index.push({
      key,
      offset: this.offset,
      length: gz.length,
      sha256: createHash("sha256").update(gz).digest("hex"),
      cache,
    });
    this.offset += gz.length;
    this.bytes += gz.length;
  }

  get count(): number {
    return this.index.length;
  }

  close(): void {
    fs.closeSync(this.fd);
    fs.writeFileSync(
      path.join(this.dir, "index.ndjson"),
      this.index.map((o) => JSON.stringify(o)).join("\n") + "\n",
    );
  }
}

export interface Pack {
  dir: string;
  objects: StoredObject[];
  read(o: StoredObject): Buffer;
  close(): void;
}

export function openPack(dir: string): Pack {
  const objects = fs
    .readFileSync(path.join(dir, "index.ndjson"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as StoredObject);
  const fd = fs.openSync(path.join(dir, "objects.bin"), "r");
  return {
    dir,
    objects,
    read(o) {
      const buf = Buffer.alloc(o.length);
      fs.readSync(fd, buf, 0, o.length, o.offset);
      return buf;
    },
    close: () => fs.closeSync(fd),
  };
}
