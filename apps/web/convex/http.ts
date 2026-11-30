import { writeCalendar } from "@bearing/domain/calendar";
import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { httpAction } from "./_generated/server";
import { assemble } from "./calendars";
import { worldSnapshot } from "./edge";
import { type ShareCard, type ShareKind, SHARE_KINDS, TICK } from "./shareCard";

/**
 * What the backend answers at plain addresses, outside the app: calendars, as iCalendar files.
 *
 *   /ics/team/<id>.ics     a team's matches
 *   /ics/player/<id>.ics   a player's matches, and their team's
 *   /ics/event/<id>.ics    an event's matches, and the event over its days
 *   /ics/me/<secret>.ics   everything an account follows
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
const PATH = /^\/ics\/(team|player|event|me)\/([^/]+)\.ics$/;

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
    const kind = found[1] as keyof typeof KINDS | "me";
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

/** How long a preview may be kept: briefly while something is on, a day once it is over. */
function maxAge(card: ShareCard): number {
  return card.state === "live" ? 120 : card.state === "final" ? 86_400 : 900;
}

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
    const headers = { "Cache-Control": `public, max-age=${maxAge(card)}` };

    // Typographic apostrophes in what previews read: some readers of these tags take a plain
    // one for the end of the attribute and cut "Kiming's rating" short.
    const curly = (text: string | undefined) => text?.replaceAll("'", "’");
    if (m[3] === "json")
      return Response.json(
        {
          title: curly(card.title),
          description: curly(card.description),
          alt: curly(card.alt),
          type: card.type ?? "website",
          hash: found.hash,
        },
        { headers },
      );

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
 * everyone for a few minutes; nothing else should keep it, hence `no-store` here.
 */
http.route({
  path: "/world.json",
  method: "GET",
  handler: httpAction(async (ctx) => {
    const now = Date.now();
    const snapshot = await worldSnapshot(ctx, now);
    if (!snapshot) {
      return new Response("Kiming is being updated. Ask again in a moment.", {
        status: 503,
        headers: {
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
        "X-Generated-At": String(snapshot.generatedAt),
      },
    });
  }),
});

export default http;
