// GET /data/world.json?b=<five-minute bucket>: the snapshot of the world every screen starts
// from (events, teams, players, and the matches that are over or still to come), put together
// by the backend (`convex/edge.ts`) about once in five minutes, however many people open Kiming
// and wherever they are. What changes by the second (the matches being played) does not come this
// way; the app reads it from the backend live and lays it over this.
//
// Each Cloudflare location keeps its own copy, and all of them share one more in R2: a location
// without a copy takes the shared one, and only where that is from an earlier five minutes is the
// backend asked. A crawler spread over the world's locations had the backend put the same
// snapshot together at each of them (December 2026). Where the backend fails, the shared copy
// is given for up to a day.
//
// Which five minutes this is, is decided here, by the server's clock, and not by the `b` the
// browser sends: a made-up `b` cannot have the backend work anything out afresh. The `b` is
// there for the browser alone, so that its own copy, kept under the address, is never mistaken
// for the next one.
//
// For the same reason the browser may keep its copy for the whole five minutes (and a reload
// in that time asks nobody), but no longer is of any use: the next five minutes are another
// address. Unlike the app's files (see `public/_headers`), nothing can be kept here under the
// wrong name: an address that is not this function's is never answered with a snapshot, and a
// snapshot's address is never answered with anything else that would be kept.

import { BUCKET, DAY, bucketOf, snapshotKey } from "@bearing/domain/freshness";
import { type Context, byPerson, kept, noteViewer, storeOf } from "../_edge.js";

const SECONDS = BUCKET / 1000;
/** How old a snapshot a program (a search engine drawing a page) may be given: an hour. */
const FOR_PROGRAMS = 3600;

/**
 * The shared copy while it is recent enough, else the backend's answer, which becomes the shared
 * copy; and the shared copy again where the backend fails. A backend being loaded (503) says so
 * itself and is believed.
 */
async function shared(context: Context, store: string, recent: (at: number) => boolean) {
  const bucket = context.env.SHARED;
  const key = snapshotKey(store);
  const held = bucket ? await bucket.get(key).catch(() => null) : null;
  const at = Number(held?.customMetadata?.generatedAt) || 0;
  const copy = () =>
    new Response(held!.body, {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "X-Generated-At": String(at),
      },
    });
  if (held && recent(at)) return copy();

  const fresh = await fetch(`${store}/world.json`, { signal: AbortSignal.timeout(20_000) }).catch(
    () => null,
  );
  if (!fresh?.ok) {
    if (held && fresh?.status !== 503 && Date.now() - at < DAY) return copy();
    return fresh ?? new Response(null, { status: 504 });
  }
  const generatedAt = fresh.headers.get("X-Generated-At");
  if (!bucket || !generatedAt) return fresh;
  const body = await fresh.arrayBuffer();
  context.waitUntil(
    bucket
      .put(key, body, {
        httpMetadata: {
          contentType: "application/json; charset=utf-8",
          cacheControl: `public, max-age=${SECONDS}`,
        },
        customMetadata: { generatedAt },
      })
      .catch(() => undefined),
  );
  return new Response(body, { headers: fresh.headers });
}

// A person asking is a sign that someone is looking, which keeps the live sources at their
// quick pace (`convex/viewers.ts`). A program is given the last snapshot this location holds,
// up to an hour old, if it holds one: a search engine drawing pages day and night would
// otherwise have the backend put a snapshot together every five minutes, for nobody.
export function onRequestGet(context: Context): Promise<Response> {
  const store = storeOf(context.env);
  const origin = new URL(context.request.url).origin;
  const bucket = bucketOf(Date.now());
  const person = byPerson(context.request);
  if (person) noteViewer(context, origin, bucket);
  const last = `${origin}/data/world.json?last`;
  return kept(
    context,
    `${origin}/data/world.json?b=${bucket}`,
    {
      keep: SECONDS,
      also: { key: last, keep: FOR_PROGRAMS },
      ...(person ? {} : { first: last }),
    },
    () =>
      shared(context, store, (at) =>
        person ? bucketOf(at) === bucket : Date.now() - at < FOR_PROGRAMS * 1000,
      ),
    (answer) => ({
      "Cache-Control": `public, max-age=${SECONDS}`,
      // How old the snapshot is, by one clock: the browser's own may be wrong.
      "X-Age": String(Math.max(0, Date.now() - Number(answer.headers.get("X-Generated-At")))),
      // Which backend it is from, so that a copy of the app built for another one does not
      // take it for its own.
      "X-Store": store,
    }),
  );
}
