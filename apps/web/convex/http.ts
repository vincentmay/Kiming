import { writeCalendar } from "@bearing/domain/calendar";
import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { assemble } from "./calendars";

/**
 * What the backend answers at plain addresses, outside the app: calendars, as iCalendar files.
 *
 *   /ics/team/<id>.ics     a team's matches
 *   /ics/player/<id>.ics   a player's matches, and their team's
 *   /ics/event/<id>.ics    an event's matches, and the event over its days
 *   /ics/me/<secret>.ics   everything an account follows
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

export default http;
