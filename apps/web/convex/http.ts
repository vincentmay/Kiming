import { matchEntry, writeCalendar } from "@bearing/domain/calendar";
import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { type ActionCtx, httpAction } from "./_generated/server";
import { assemble } from "./calendars";
import { webhook as clerkWebhook } from "./clerk";
import { worldChanges, worldSnapshot } from "./edge";
import { page as seoPage, sitemap } from "./seoHttp";
import {
  type ShareCard,
  type ShareKind,
  SHARE_KINDS,
  TICK,
  previewAge,
  previewOf,
} from "./shareCard";

/**
 * What the backend answers at plain addresses, outside the app: calendars, as iCalendar files.
 *
 *   /ics/me/<secret>.ics   everything an account follows, as the account chose
 *   /ics/match/<id>.ics    one match, to add once
 *   /ics/team/<id>.ics     a team's matches
 *   /ics/player/<id>.ics   a player's matches, and their team's
 *   /ics/event/<id>.ics    an event's matches, and the event over its days
 *
 * The app offers the calendars of a team, a player and an event no more (an account has one
 * calendar of everything it follows); they keep working for whoever subscribed to one.
 *
 * what a shared page shows in a preview (/share/), and the snapshot of the world that the
 * edge keeps for everyone (/world.json); see below.
 *
 * Nobody signs in to read one: a calendar app cannot. The account's calendar is found by its
 * secret, which only the account has (see `calendars.ts`).
 */

const http = httpRouter();
const DAY = 24 * 60 * 60 * 1000;

const KINDS = { team: "team", player: "player", event: "tournament" } as const;
const PATH = /^\/ics\/(team|player|event|me|match)\/([^/]+)\.ics$/;

/** A file's name, in letters a download keeps everywhere: "g2-esports-vs-fnatic.ics". */
function fileName(summary: string): string {
  const plain = summary
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 60);
  return `${plain || "match"}.ics`;
}

/**
 * One match as a file that adds it to a calendar once: who plays and when, a reminder a
 * quarter of an hour before, and never how it went. No account is needed.
 */
async function oneMatch(ctx: ActionCtx, id: string): Promise<Response> {
  const found = await ctx.runQuery(internal.calendars.single, { id });
  if (!found) return plain(404, "There is no such match.");
  const names = new Map(found.names.map((n) => [n.id, n.name]));
  const entry = matchEntry(found.fixture, found.event ?? undefined, (c) => names.get(c));
  const text = writeCalendar({
    name: "Kiming",
    description: entry.summary,
    stamp: Date.now(),
    entries: [entry],
    reminder: 15,
    once: true,
  });
  return new Response(text, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileName(entry.summary)}"`,
      "Cache-Control": "public, max-age=900",
    },
  });
}

function plain(status: number, text: string): Response {
  return new Response(text, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

http.route({
  pathPrefix: "/ics/",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const found = PATH.exec(new URL(request.url).pathname);
    let id: string | undefined;
    try {
      id = found?.[2] ? decodeURIComponent(found[2]) : undefined;
    } catch {
      id = undefined;
    }
    if (!found || !id || id.length > 200) return plain(404, "There is no calendar here.");
    const kind = found[1] as keyof typeof KINDS | "me" | "match";
    if (kind === "match") return oneMatch(ctx, id);
    const feed = kind === "me" ? { kind, token: id } : ({ kind: KINDS[kind], id } as const);

    const now = Date.now();
    // The same for every calendar all day: the matches are read once and kept in the cache.
    const today = Math.floor(now / DAY) * DAY;
    const [fixtures, playing, scope] = await Promise.all([
      ctx.runQuery(internal.calendars.fixtures, { today }),
      ctx.runQuery(internal.calendars.playing, {}),
      ctx.runQuery(internal.calendars.scope, { feed }),
    ]);
    if (!scope)
      return plain(404, "There is no calendar here. It may have been replaced by a new one.");
    // While the store is being reloaded it reads as empty; an app that is told to come back
    // later keeps what it has, where an empty calendar would wipe it.
    if (!fixtures) {
      return new Response("Kiming is being updated. Ask again in a few minutes.", {
        status: 503,
        headers: { "Retry-After": "300", "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    const calendar = await assemble(
      scope,
      [...playing, ...fixtures],
      (competitors, tournaments) =>
        ctx.runQuery(internal.calendars.details, { competitors, tournaments }),
      now,
    );
    return new Response(writeCalendar(calendar), {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `inline; filename="kiming.ics"`,
        // Calendar apps ask every hour at most; a quarter of an hour in between is plenty. An
        // account's calendar is its own and is not kept by anything shared along the way.
        "Cache-Control": `${kind === "me" ? "private" : "public"}, max-age=900`,
      },
    });
  }),
});

// ---- Shared pages ----

/** A picture that is out of date is still shown for this long, so that a live score is not drawn anew on every point. */
const FRESH_ENOUGH = 2 * 60_000;

/**
 * GET /share/<kind>/<id>.json: what a preview of the page says, and where its picture is.
 * GET /share/<kind>/<id>.jpg: the picture. `.png`, the address of the pictures before they were
 * JPEG, answers the same, so that links shared before still show one.
 */
http.route({
  pathPrefix: "/share/",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const path = new URL(request.url).pathname.slice("/share/".length);
    const m = path.match(/^([a-z]+)\/(.+)\.(json|jpg|png)$/);
    const kind = m?.[1] as ShareKind | undefined;
    if (!m || !kind || !SHARE_KINDS.includes(kind))
      return new Response("Not found", { status: 404 });
    let id: string;
    try {
      id = decodeURIComponent(m[2]!);
    } catch {
      return new Response("Not found", { status: 404 });
    }
    if (id.length > 300) return new Response("Not found", { status: 404 });
    const now = Math.floor(Date.now() / TICK) * TICK;
    const found = await ctx.runQuery(internal.share.card, { kind, id, now });
    if (!found) return new Response("Not found", { status: 404 });
    const card = found.card as ShareCard;
    const headers = { "Cache-Control": `public, max-age=${previewAge(card)}` };

    if (m[3] === "json") return Response.json(previewOf(card, found.hash), { headers });

    const key = `${kind}:${id}`;
    const kept = await ctx.runQuery(internal.share.kept, { key });
    let file: Id<"_storage"> | undefined =
      kept && (kept.hash === found.hash || Date.now() - kept.at < FRESH_ENOUGH)
        ? kept.file
        : undefined;
    file ??= await ctx.runAction(internal.shareRender.render, {
      key,
      hash: found.hash,
      card,
    });
    const blob = await ctx.storage.get(file);
    if (!blob) return new Response("Not found", { status: 404 });
    // A picture kept from before the pictures were JPEG says what it is.
    const type = blob.type || "image/jpeg";
    return new Response(blob, { headers: { ...headers, "Content-Type": type } });
  }),
});

// ---- The world, for the edge ----

/**
 * GET /world.json: the snapshot of the world every screen starts from (`edge.ts`). Asked for by
 * the app's own server at Cloudflare (`functions/data/world.json.ts`), which keeps the answer for
 * everyone for a few minutes, and by the app itself only when that server cannot answer; nothing
 * else should keep it, hence `no-store` here.
 *
 * GET /world.json?since=<ms>: only what changed since the snapshot of that moment, a `WorldPart`,
 * said by `X-Since` on the answer; or the whole again, without it, where that will not do.
 */
http.route({
  path: "/world.json",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const now = Date.now();
    const since = Number(new URL(request.url).searchParams.get("since"));
    const part = since > 0 ? await worldChanges(ctx, since, now) : null;
    if (part) {
      return new Response(JSON.stringify(part), {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Generated-At": String(part.at),
          "X-Since": String(since),
        },
      });
    }
    const snapshot = await worldSnapshot(ctx, now);
    if (!snapshot) {
      return new Response("Kiming is being updated. Ask again in a moment.", {
        status: 503,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Retry-After": "5",
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    }
    return new Response(JSON.stringify(snapshot), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        // The app asks here itself when there is no edge (`src/lib/world.tsx`, `fromStore`).
        "Access-Control-Allow-Origin": "*",
        "X-Generated-At": String(snapshot.generatedAt),
      },
    });
  }),
});

// ---- Whether anyone is looking ----

/**
 * POST /here: a person has Kiming open (`viewers.ts`). Sent by the edge when a person asks it for
 * the world, and by the app itself where there is no edge (a beacon, which reads no answer).
 */
http.route({
  path: "/here",
  method: "POST",
  handler: httpAction(async (ctx) => {
    await ctx.runMutation(internal.viewers.seen, {});
    return new Response(null, {
      status: 204,
      headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" },
    });
  }),
});

// ---- Pages written out, and the sitemaps ----

// What a page says of itself to a reader that runs no script, and the lists of every address
// (`seoHttp.ts`). Asked for by the app's own server at Cloudflare, which keeps the answers.
http.route({ path: "/seo", method: "GET", handler: seoPage });
http.route({ pathPrefix: "/sitemap/", method: "GET", handler: sitemap });

// ---- Accounts ----

// Clerk's webhook: an account deleted at Clerk is cleared here too (`clerk.ts`).
http.route({ path: "/clerk/webhook", method: "POST", handler: clerkWebhook });

export default http;
