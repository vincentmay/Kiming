// GET /data/fide/player/<FIDE number>: a chess player from FIDE's list of rated players, as
// Lichess serves it (lichess.org/api/fide/player). Kiming shows one it does not hold itself on
// the player's page (`src/data/fide.ts`). Lichess is asked once a week for each player at each
// Cloudflare location, and not by every visitor's browser. FIDE publishes its ratings once a
// month.

import { AGENT, type Context, failed, kept } from "../../../_edge.js";

const WEEK = 7 * 24 * 60 * 60;

export function onRequestGet(context: Context): Promise<Response> {
  const id = String(context.params.id ?? "");
  if (!/^\d{1,12}$/.test(id)) return Promise.resolve(failed(404));
  const origin = new URL(context.request.url).origin;
  return kept(
    context,
    `${origin}/data/fide/player/${id}`,
    // That there is no such player is kept too: asking again within the week would say the same.
    { keep: WEEK, missing: true },
    () =>
      fetch(`https://lichess.org/api/fide/player/${id}`, {
        headers: { "User-Agent": AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(10_000),
      }),
    () => ({ "Cache-Control": "public, max-age=3600" }),
  );
}
