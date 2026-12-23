/**
 * Web Push without a library: the message encrypted for one browser (RFC 8291, `aes128gcm`)
 * and the server's signature that the push service checks (VAPID, RFC 8292). Only WebCrypto
 * is used, so it runs in Convex's own runtime. The push service (Apple, Google, Mozilla) sees
 * the endpoint and the ciphertext, never the text.
 *
 * Keys: KIMING_VAPID_PUBLIC_KEY is the uncompressed P-256 point (65 bytes) and
 * KIMING_VAPID_PRIVATE_KEY its scalar `d` (32 bytes), both base64url. `pnpm alert-keys` makes
 * a pair and prints how to set them.
 */

/** The keys from the deployment's environment, or null when alerts are not set up. */
export function vapidKeys(): VapidKeys | null {
  const publicKey = process.env.KIMING_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.KIMING_VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  // Apple wants a way to reach whoever sends; the site's address is one.
  const subject = process.env.KIMING_VAPID_SUBJECT?.trim() || "https://kiming.vincentmay.com";
  return { publicKey, privateKey, subject };
}

const encoder = new TextEncoder();

export function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

async function hkdf(
  salt: Uint8Array<ArrayBuffer>,
  ikm: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  length: number,
) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt, info },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

/** A fresh P-256 key pair. The DOM and Node typings disagree on what generateKey returns. */
async function keyPair(name: "ECDH" | "ECDSA", usages: ("deriveBits" | "sign")[]) {
  const pair = await crypto.subtle.generateKey({ name, namedCurve: "P-256" }, true, usages);
  if (!("privateKey" in pair)) throw new Error("no key pair");
  return pair;
}

export interface PushTarget {
  readonly endpoint: string;
  /** The browser's public key (base64url, 65 bytes). */
  readonly p256dh: string;
  /** The browser's auth secret (base64url, 16 bytes). */
  readonly auth: string;
}

/** The request body for one browser: a header (salt, record size, sender key) and one record. */
export async function encrypt(
  payload: string,
  target: PushTarget,
): Promise<Uint8Array<ArrayBuffer>> {
  const receiver = fromBase64Url(target.p256dh);
  const secret = fromBase64Url(target.auth);
  if (receiver.length !== 65 || secret.length !== 16) throw new Error("invalid subscription keys");
  // Every message has a key pair of its own, so that no two messages share a secret.
  const sender = await keyPair("ECDH", ["deriveBits"]);
  const senderPublic = new Uint8Array(await crypto.subtle.exportKey("raw", sender.publicKey));
  const receiverKey = await crypto.subtle.importKey(
    "raw",
    receiver,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: receiverKey }, sender.privateKey, 256),
  );
  const ikm = await hkdf(
    secret,
    shared,
    concat(encoder.encode("WebPush: info\0"), receiver, senderPublic),
    32,
  );
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  // One record, ended by the delimiter 0x02 and not padded: an alert is far below 4 KB.
  const record = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce },
      key,
      concat(encoder.encode(payload), new Uint8Array([2])),
    ),
  );
  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = senderPublic.length;
  return concat(header, senderPublic, record);
}

export interface VapidKeys {
  readonly publicKey: string;
  readonly privateKey: string;
  /** A `mailto:` or `https:` contact for the push services. */
  readonly subject: string;
}

/** The `Authorization` header for one endpoint: a token for its origin, valid twelve hours. */
export async function vapidAuthorization(endpoint: string, keys: VapidKeys, now = Date.now()) {
  const point = fromBase64Url(keys.publicKey);
  if (point.length !== 65) throw new Error("invalid VAPID public key");
  const key = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x: toBase64Url(point.slice(1, 33)),
      y: toBase64Url(point.slice(33, 65)),
      d: keys.privateKey,
      ext: true,
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const part = (value: object) => toBase64Url(encoder.encode(JSON.stringify(value)));
  const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part({
    aud: new URL(endpoint).origin,
    exp: Math.floor(now / 1000) + 12 * 3600,
    sub: keys.subject,
  })}`;
  // WebCrypto signs ECDSA as r‖s, which is the form a JSON web signature wants.
  const signature = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, encoder.encode(unsigned)),
  );
  return `vapid t=${unsigned}.${toBase64Url(signature)}, k=${keys.publicKey}`;
}

/** The request that delivers `payload` to one browser. */
export async function pushRequest(
  target: PushTarget,
  payload: string,
  keys: VapidKeys,
  options: { ttlSeconds?: number; topic?: string } = {},
): Promise<{ url: string; init: RequestInit }> {
  const body = await encrypt(payload, target);
  const headers: Record<string, string> = {
    authorization: await vapidAuthorization(target.endpoint, keys),
    "content-encoding": "aes128gcm",
    "content-type": "application/octet-stream",
    ttl: String(options.ttlSeconds ?? 3600),
    urgency: "high",
  };
  // A newer message with the same topic replaces one that the phone has not fetched yet.
  if (options.topic) headers["topic"] = options.topic.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
  return { url: target.endpoint, init: { method: "POST", headers, body } };
}

/** A fresh key pair for KIMING_VAPID_PUBLIC_KEY and KIMING_VAPID_PRIVATE_KEY. */
export async function generateVapidKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const pair = await keyPair("ECDSA", ["sign"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return {
    publicKey: toBase64Url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))),
    privateKey: jwk.d!,
  };
}
