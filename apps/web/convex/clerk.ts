import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";

/**
 * Clerk's webhook: when a user is deleted at Clerk, whatever this store still holds for them
 * goes too (`account.ts`). The app clears it itself before it deletes an account; this catches
 * an account deleted anywhere else, in Clerk's dashboard or by a deletion that stopped half-way.
 *
 * Clerk sends its webhooks through Svix, which signs each one. The signature is checked here
 * with the runtime's own WebCrypto, as Svix describes it, rather than with Svix's package:
 *
 *   signed  = "<svix-id>.<svix-timestamp>.<body>"
 *   key     = the secret after "whsec_", base64-decoded
 *   header  = "v1,<base64 HMAC-SHA256 of signed>", several separated by spaces while the
 *             secret is being rolled over
 *
 * The secret is the endpoint's signing secret from Clerk's dashboard, kept on the deployment as
 * CLERK_WEBHOOK_SECRET. Without it every call is refused, and Clerk keeps retrying for a while.
 */

/** How far a message's timestamp may be from now: Svix's own tolerance against replays. */
export const TOLERANCE = 5 * 60;

const PREFIX = "whsec_";

function bytesOf(base64: string): Uint8Array<ArrayBuffer> {
  const text = atob(base64);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

function base64Of(bytes: ArrayBuffer): string {
  let text = "";
  for (const b of new Uint8Array(bytes)) text += String.fromCharCode(b);
  return btoa(text);
}

/** The same strings, compared in a time that does not tell how much of them matched. */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** The signature Svix would give a message: base64 of HMAC-SHA256, without its "v1,". */
export async function sign(
  secret: string,
  id: string,
  timestamp: string,
  body: string,
): Promise<string> {
  const raw = secret.startsWith(PREFIX) ? secret.slice(PREFIX.length) : secret;
  const key = await crypto.subtle.importKey(
    "raw",
    bytesOf(raw),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signed = new TextEncoder().encode(`${id}.${timestamp}.${body}`);
  return base64Of(await crypto.subtle.sign("HMAC", key, signed));
}

/**
 * Whether a message really comes from Clerk: signed with the secret, and sent within the
 * tolerance of `now` (in seconds).
 */
export async function verify(
  secret: string,
  headers: Headers,
  body: string,
  now: number,
): Promise<boolean> {
  const id = headers.get("svix-id");
  const timestamp = headers.get("svix-timestamp");
  const signatures = headers.get("svix-signature");
  if (!id || !timestamp || !signatures || !/^\d+$/.test(timestamp)) return false;
  if (Math.abs(now - Number(timestamp)) > TOLERANCE) return false;
  let expected: string;
  try {
    expected = await sign(secret, id, timestamp, body);
  } catch {
    // A secret that is not base64: nothing can match it.
    return false;
  }
  return signatures
    .split(" ")
    .some((part) => part.startsWith("v1,") && same(part.slice(3), expected));
}

/**
 * The identities a Clerk user id can have here. Convex names an identity "<issuer>|<subject>",
 * the issuer being the domain of Clerk's tokens (`auth.config.ts`) and the subject Clerk's user
 * id; the domain is taken with and without a final slash, however it was written.
 */
export function identitiesOf(domain: string, userId: string): string[] {
  const bare = domain.replace(/\/+$/, "");
  return [`${bare}|${userId}`, `${bare}/|${userId}`];
}

function answer(status: number, text: string): Response {
  return new Response(text, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/** POST /clerk/webhook: Clerk's events. Only `user.deleted` does anything. */
export const webhook = httpAction(async (ctx, request) => {
  const secret = process.env.CLERK_WEBHOOK_SECRET;
  const domain = process.env.CLERK_JWT_ISSUER_DOMAIN;
  if (!secret || !domain) return answer(500, "Not set up.");
  const body = await request.text();
  if (!(await verify(secret, request.headers, body, Math.floor(Date.now() / 1000)))) {
    return answer(401, "Not signed.");
  }
  let event: { type?: unknown; data?: { id?: unknown } };
  try {
    event = JSON.parse(body) as typeof event;
  } catch {
    return answer(400, "Not JSON.");
  }
  if (event.type !== "user.deleted") return answer(200, "Ignored.");
  const userId = event.data?.id;
  if (typeof userId !== "string" || !userId || userId.length > 200) {
    return answer(400, "No user.");
  }
  for (const user of identitiesOf(domain, userId)) {
    await ctx.runMutation(internal.account.eraseUser, { user });
  }
  return answer(200, "Deleted.");
});
