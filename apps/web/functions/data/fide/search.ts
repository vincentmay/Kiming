// GET /data/fide/search?q=<name>: chess players from FIDE's list whose name matches, as Lichess
// serves them, for the search (`src/data/fide.ts`). The same words asked again, by anyone near
// the same Cloudflare location, within a day, are answered from the copy kept then.

import { AGENT, type Context, failed, kept } from "../../_edge.js";

const DAY = 24 * 60 * 60;

export function onRequestGet(context: Context): Promise<Response> {
  const url = new URL(context.request.url);
  // One copy for every way of typing the same words.
  const q = (url.searchParams.get("q") ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  if (q.length < 3 || q.length > 60) return Promise.resolve(failed(400));
  const key = new URL("/data/fide/search", url.origin);
  key.search = new URLSearchParams({ q }).toString();
  return kept(
    context,
    key.toString(),
    { keep: DAY },
    () =>
      fetch(`https://lichess.org/api/fide/player?${new URLSearchParams({ q }).toString()}`, {
        headers: { "User-Agent": AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(10_000),
      }),
    () => ({ "Cache-Control": "public, max-age=3600" }),
  );
}
