// GET /data/world.json?b=<five-minute bucket>: the snapshot of the world every screen starts
// from (events, teams, players, and the matches that are over or still to come), put together
// by the backend (`convex/lib/world/snapshot.ts`) about once in five minutes, however many people open Kiming
// and wherever they are. What changes by the second (the matches being played) does not come this
// way; the app reads it from the backend live and lays it over this.
//
// Each Cloudflare location keeps its own copy, and all of them share one more in R2: a location
// without a copy takes the shared one, and only where that is from an earlier five minutes is the
// backend asked, for what has changed since (`shared` below). A crawler spread over the world's
// locations had the backend put the same snapshot together at each of them (December 2026). Where
// the backend fails, the shared copy is given for up to a day.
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

import { DAY } from "@bearing/domain/days";
import { BUCKET, bucketOf, snapshotKey } from "@bearing/domain/freshness";
import { type Context, byPerson, kept, noteViewer, storeOf } from "../_edge.js";

const SECONDS = BUCKET / 1000;
/** How old a snapshot a program (a search engine drawing a page) may be given: an hour. */
const FOR_PROGRAMS = 3600;

/** How much may be added to a snapshot before what was added is read again as one part. */
const ADDED = 1_000_000;

/**
 * The shared copy while it is recent enough, else that copy with what has changed since added to
 * it, which becomes the shared copy; and the shared copy as it is where the backend fails. A
 * backend being loaded (503) says so itself and is believed.
 *
 * The backend puts the whole snapshot together only when there is none of today yet (the weeks
 * it covers move on with the day), or when it cannot say what changed. What it says changed is
 * added at the end every time, and once that has grown large asked for again from the whole on,
 * when a thing that changed twenty times in between is said once.
 *
 * The copy bears what is needed for this: when the last part was read (`generatedAt`), when the
 * whole was (`whole`) and how long it is (`length`), and how long it was with the parts after
 * they were last read as one (`joined`). Two locations adding at once do no harm: each writes the
 * copy it read with all that has changed since, and the last one stands.
 */
async function shared(context: Context, store: string, recent: (at: number) => boolean) {
  const bucket = context.env.SHARED;
  const key = snapshotKey(store);
  const held = bucket ? await bucket.get(key).catch(() => null) : null;
  const noted = (name: string) => Number(held?.customMetadata?.[name]) || 0;
  const at = noted("generatedAt");
  const whole = noted("whole");
  let bytes: ArrayBuffer | null = null;
  const copy = () =>
    new Response(bytes ?? held!.body, {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "X-Generated-At": String(whole || at),
      },
    });
  if (held && recent(at)) return copy();

  if (held && Math.floor(whole / DAY) === Math.floor(Date.now() / DAY))
    bytes = await held.arrayBuffer().catch(() => null);
  const join = !!bytes && bytes.byteLength - noted("joined") > ADDED;
  const since = bytes ? (join ? whole : at) : 0;
  const fresh = await fetch(`${store}/world.json${since ? `?since=${since}` : ""}`, {
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  if (!fresh?.ok) {
    if (held && fresh?.status !== 503 && Date.now() - at < DAY) return copy();
    return fresh ?? new Response(null, { status: 504 });
  }
  const generatedAt = fresh.headers.get("X-Generated-At");
  if (!bucket || !generatedAt) return fresh;
  let body = new Uint8Array(await fresh.arrayBuffer());
  let length = body.length;
  let joined = length;
  const part = bytes !== null && fresh.headers.get("X-Since") === String(since);
  if (part) {
    length = noted("length");
    const before = new Uint8Array(bytes!, 0, join ? length : undefined);
    body = added(before, body, before.length === length);
    joined = join ? body.length : noted("joined");
  }
  context.waitUntil(
    bucket
      .put(key, body, {
        httpMetadata: {
          contentType: "application/json; charset=utf-8",
          cacheControl: `public, max-age=${SECONDS}`,
        },
        customMetadata: {
          generatedAt,
          whole: part ? String(whole) : openEnded(body) ? generatedAt : "0",
          length: String(length),
          joined: String(joined),
        },
      })
      .catch(() => undefined),
  );
  return new Response(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Generated-At": part ? String(whole) : generatedAt,
    },
  });
}

/** How a snapshot put together whole ends, which is what parts are added to. */
const END = '"changes":[]}';

/** Whether it ends so: one from a backend that knows no parts does not, and stays as it is. */
function openEnded(snapshot: Uint8Array): boolean {
  return new TextDecoder().decode(snapshot.subarray(-END.length)) === END;
}

/**
 * A snapshot with one more part at its end. Its text ends with the list of its changes,
 * `"changes":[…]}` (`WorldSnapshot` in `convex/lib/world/snapshot.ts`), so the part is put in before the last
 * two characters, and nothing of the megabytes before them is read.
 */
function added(snapshot: Uint8Array, part: Uint8Array, first: boolean): Uint8Array<ArrayBuffer> {
  const end = snapshot.length - 2;
  const out = new Uint8Array(snapshot.length + part.length + (first ? 0 : 1));
  out.set(snapshot.subarray(0, end));
  if (!first) out[end] = 0x2c; // ","
  out.set(part, out.length - 2 - part.length);
  out.set([0x5d, 0x7d], out.length - 2); // "]}"
  return out;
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
      // How long ago the snapshot was put together whole, by one clock: the browser's own may be
      // wrong. Each part added since says how much later it was read (`WorldPart`).
      "X-Age": String(Math.max(0, Date.now() - Number(answer.headers.get("X-Generated-At")))),
      // Which backend it is from, so that a copy of the app built for another one does not
      // take it for its own.
      "X-Store": store,
    }),
  );
}
