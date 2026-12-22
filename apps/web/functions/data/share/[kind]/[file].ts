// PUT /data/share/<kind>/<id>.<fingerprint>.jpg: a shared page's picture, put into the bucket it
// is read from (`@bearing/domain/share`). For the backend alone, which draws the pictures
// (`convex/shareRender.ts`) and has no other way to the bucket: it shows the key the two share.
// Without that key in the project's settings nothing is taken from anyone.
//
// Nothing is read here. A picture's address is the bucket's own.

import { PICTURE_KEY } from "@bearing/domain/share";
import type { Context } from "../../../_edge.js";

/** The largest picture taken: several times what one comes to. */
const MOST = 600_000;

const said = (status: number) =>
  new Response(null, { status, headers: { "Cache-Control": "no-store" } });

/** Whether two texts are the same, in a time that does not tell how far they agree. */
async function same(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all(
    [a, b].map(
      async (text) =>
        new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))),
    ),
  );
  return x!.reduce((differ, byte, i) => differ | (byte ^ y![i]!), 0) === 0;
}

export async function onRequestPut({ request, env, params }: Context): Promise<Response> {
  if (!env.KIMING_SHARE_KEY || !env.SHARED) return said(503);
  const given = request.headers.get("Authorization") ?? "";
  if (!(await same(given, `Bearer ${env.KIMING_SHARE_KEY}`))) return said(401);
  const key = `share/${String(params.kind)}/${String(params.file)}`;
  if (!PICTURE_KEY.test(key)) return said(400);
  if (Number(request.headers.get("Content-Length")) > MOST) return said(413);
  const body = await request.arrayBuffer();
  if (body.byteLength > MOST) return said(413);
  // A JPEG begins with these three bytes; nothing else is ever put there.
  const [a, b, c] = new Uint8Array(body, 0, Math.min(3, body.byteLength));
  if (a !== 0xff || b !== 0xd8 || c !== 0xff) return said(415);
  await env.SHARED.put(key, body, {
    httpMetadata: {
      contentType: "image/jpeg",
      // The address names what the picture shows: it never becomes another one.
      cacheControl: "public, max-age=31536000, immutable",
    },
    customMetadata: {},
  });
  return said(201);
}
