// GET /data/pool.json?handle=<player>&team=<team>&year=<year>: the champions a League player has
// played that year, with games and wins, as Leaguepedia counts them (lol.fandom.com,
// CC BY-SA 3.0). Asked of the wiki once a day at each Cloudflare location, and not by every
// visitor's browser (`src/data/pool.ts`). The question is put together here, so that this is not
// a way to ask the wiki anything else.

import { AGENT, type Context, failed, kept } from "../_edge.js";

/** A day: a player's champions change with the games they play, a few a week. */
const KEEP = 24 * 60 * 60;

const quoted = (text: string) => `'${text.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

export function onRequestGet(context: Context): Promise<Response> {
  const url = new URL(context.request.url);
  const handle = url.searchParams.get("handle")?.trim() ?? "";
  const team = url.searchParams.get("team")?.trim() ?? "";
  const year = Number(url.searchParams.get("year"));
  if (!handle || !team || handle.length > 80 || team.length > 120)
    return Promise.resolve(failed(400));
  if (!Number.isInteger(year) || year < 2010 || year > 2100) return Promise.resolve(failed(400));
  const query = new URLSearchParams({
    action: "cargoquery",
    format: "json",
    tables: "ScoreboardPlayers",
    fields: "Champion=champion,COUNT(*)=games,SUM(PlayerWin='Yes')=wins",
    where: `Name=${quoted(handle)} AND Team=${quoted(team)} AND DateTime_UTC >= '${year}-01-01'`,
    group_by: "Champion",
    order_by: "COUNT(*) DESC",
    limit: "8",
  });
  // One copy for each question, whatever order its parts came in.
  const key = new URL("/data/pool.json", url.origin);
  key.search = new URLSearchParams({ handle, team, year: String(year) }).toString();
  return kept(
    context,
    key.toString(),
    { keep: KEEP },
    () => ask(query),
    () => ({
      "Cache-Control": "public, max-age=3600",
    }),
  );
}

/**
 * The wiki's answer, if it is one. The wiki says that it is too busy, or that the question was
 * wrong, with an answer that looks like any other; that one is not kept for a day.
 */
async function ask(query: URLSearchParams): Promise<Response> {
  const response = await fetch(`https://lol.fandom.com/api.php?${query.toString()}`, {
    headers: { "User-Agent": AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) return response;
  const text = await response.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  if (
    !body ||
    typeof body !== "object" ||
    !Array.isArray((body as { cargoquery?: unknown }).cargoquery)
  )
    return new Response(null, { status: 502 });
  return new Response(text, { headers: { "Content-Type": "application/json; charset=utf-8" } });
}
