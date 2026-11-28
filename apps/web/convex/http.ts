import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { httpAction } from "./_generated/server";
import type { ShareCard, ShareKind } from "./shareCard";

const http = httpRouter();

const KINDS = new Set<ShareKind>(["match", "team", "player", "tournament"]);
/** A picture that is out of date is still shown for this long, so that a live score is not drawn anew on every point. */
const FRESH_ENOUGH = 2 * 60_000;

/** How long a preview may be kept: briefly while something is on, a day once it is over. */
function maxAge(card: ShareCard): number {
  return card.state === "live" ? 120 : card.state === "final" ? 86_400 : 900;
}

/**
 * GET /share/<kind>/<id>.json: what a preview of the page says, and where its picture is.
 * GET /share/<kind>/<id>.png: the picture.
 */
http.route({
  pathPrefix: "/share/",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const path = new URL(request.url).pathname.slice("/share/".length);
    const m = path.match(/^([a-z]+)\/(.+)\.(json|png)$/);
    const kind = m?.[1] as ShareKind | undefined;
    if (!m || !kind || !KINDS.has(kind)) return new Response("Not found", { status: 404 });
    const id = decodeURIComponent(m[2]!);
    const found = await ctx.runQuery(internal.share.card, { kind, id });
    if (!found) return new Response("Not found", { status: 404 });
    const card = found.card as ShareCard;
    const headers = { "Cache-Control": `public, max-age=${maxAge(card)}` };

    if (m[3] === "json")
      return Response.json(
        { title: card.title, description: card.description, hash: found.hash },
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
    return new Response(blob, { headers: { ...headers, "Content-Type": "image/png" } });
  }),
});

export default http;
