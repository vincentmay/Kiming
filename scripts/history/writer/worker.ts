/**
 * The history bucket's writer: a Worker that puts batches of files into `kiming-history`, for
 * the importer on the owner's machine, and takes away files no build names any more. It exists because the Cloudflare API lets a token write
 * about four objects a second (1,200 requests in five minutes), which made the first upload a
 * matter of half a day; through a binding the same writes take minutes. It can only put files
 * under `chess/` and `ratings/` and delete files named by a hash (never a manifest), never read or list, and only
 * for requests signed with the shared secret (HMAC-SHA256 over the time and the body's hash), at
 * most five minutes old.
 *
 * A request's body: four bytes giving the length of a JSON list of the files
 * (`{ key, length, cache }`, bodies already gzipped), the list, then the bodies one after another.
 * A request to `/delete`: JSON, `{ keys }`.
 */

interface R2PutOptions {
  httpMetadata?: { contentType?: string; contentEncoding?: string; cacheControl?: string };
}
interface R2Bucket {
  put(key: string, value: ArrayBuffer | Uint8Array, options?: R2PutOptions): Promise<unknown>;
  delete(keys: string[]): Promise<void>;
}
interface Env {
  HISTORY: R2Bucket;
  HMAC_SECRET: string;
}

export interface BatchFile {
  key: string;
  length: number;
  cache: string;
}

/**
 * What may be written: the served files of a chess source, or of the team games' rating history
 * (`ratings/v1/<game>/…`, `packages/domain/src/ratings-history.ts`), by the layouts' names.
 */
export const KEY =
  /^(?:chess\/[a-z0-9-]+\/v\d+|ratings\/v\d+\/[a-z0-9-]+)\/(?:[a-z]\/)?[A-Za-z0-9._~-]+\.json$/;
/** What may be deleted: a file named by its content's hash. A manifest is only ever replaced. */
export const HASHED = /\.[0-9a-f]{12}\.json$/;
const CACHES = new Set(["public, max-age=31536000, immutable", "public, max-age=300"]);
const MAX_FILES = 500;
const MAX_AGE_MS = 5 * 60_000;

const hex = (buf: ArrayBuffer) =>
  [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function signature(secret: string, ts: string, body: ArrayBuffer): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = hex(await crypto.subtle.digest("SHA-256", body));
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${ts}.${digest}`)));
}

/** Constant-time comparison of two hex strings. */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const answer = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (request.method !== "POST" || (path !== "/put" && path !== "/delete"))
      return answer(404, { error: "not found" });
    const ts = request.headers.get("x-kiming-ts") ?? "";
    const sig = request.headers.get("x-kiming-sig") ?? "";
    if (!/^\d+$/.test(ts) || Math.abs(Date.now() - Number(ts)) > MAX_AGE_MS)
      return answer(401, { error: "stale" });
    const body = await request.arrayBuffer();
    if (!env.HMAC_SECRET || !same(await signature(env.HMAC_SECRET, ts, body), sig))
      return answer(401, { error: "signature" });

    if (path === "/delete") {
      const { keys } = JSON.parse(new TextDecoder().decode(body)) as { keys?: unknown };
      if (!Array.isArray(keys) || keys.length > MAX_FILES) return answer(400, { error: "list" });
      for (const key of keys)
        if (typeof key !== "string" || !KEY.test(key) || key.includes("..") || !HASHED.test(key))
          return answer(400, { error: `refused ${String(key)}` });
      await env.HISTORY.delete(keys as string[]);
      return answer(200, { deleted: keys.length });
    }

    const view = new DataView(body);
    const listLength = view.getUint32(0);
    const files = JSON.parse(
      new TextDecoder().decode(new Uint8Array(body, 4, listLength)),
    ) as BatchFile[];
    if (!Array.isArray(files) || files.length > MAX_FILES) return answer(400, { error: "list" });
    let at = 4 + listLength;
    const puts: { file: BatchFile; bytes: Uint8Array }[] = [];
    for (const file of files) {
      if (!KEY.test(file.key) || file.key.includes("..") || !CACHES.has(file.cache))
        return answer(400, { error: `refused ${file.key}` });
      if (!(file.length > 0) || at + file.length > body.byteLength)
        return answer(400, { error: "length" });
      puts.push({ file, bytes: new Uint8Array(body, at, file.length) });
      at += file.length;
    }
    if (at !== body.byteLength) return answer(400, { error: "trailing bytes" });
    await Promise.all(
      puts.map(({ file, bytes }) =>
        env.HISTORY.put(file.key, bytes, {
          httpMetadata: {
            contentType: "application/json",
            contentEncoding: "gzip",
            cacheControl: file.cache,
          },
        }),
      ),
    );
    return answer(200, { written: puts.length });
  },
};
