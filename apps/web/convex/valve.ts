import { isTeam } from "@bearing/domain/leaguepedia";
import {
  type ValveStanding,
  detailsUrl,
  likelyStandings,
  playingSince,
  readLineupMatches,
  readStandings,
  standingsUrl,
} from "@bearing/domain/valve";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import {
  type ActionCtx,
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { ranking } from "./validators";

/**
 * Counter-Strike's world ranking, from the repository Valve publishes it to about once a month.
 * It asks for no key. Looked at once a day: two small requests when nothing is new, four when a
 * new ranking is out.
 */

const AGENT = { "User-Agent": "Bearing (esports schedule viewer)" };
/** How far down the ranking is kept. */
const DEPTH = 60;

/** The Counter-Strike teams the store has, and the day of the ranking it holds. */
export const state = internalQuery({
  args: { names: v.array(v.string()) },
  returns: v.object({
    title: v.optional(v.string()),
    teams: v.array(v.object({ id: v.string(), name: v.string(), short: v.string() })),
  }),
  handler: async (ctx, { names }) => {
    const rankings = await ctx.db.query("rankings").take(100);
    // The ranked teams, found by name: the store holds thousands of teams of every year.
    const seen = new Set<string>();
    const teams = [];
    for (const name of names.slice(0, 100)) {
      const rows = await ctx.db
        .query("competitors")
        .withSearchIndex("search_doc_name", (q) => q.search("doc.name", name))
        .take(8);
      for (const row of rows)
        if (row.doc.kind === "team" && row.doc.discipline === "cs2" && !seen.has(row.key)) {
          seen.add(row.key);
          teams.push({ id: row.doc.id, name: row.doc.name, short: row.doc.short });
        }
    }
    return { title: rankings.find((r) => r.doc.discipline === "cs2")?.doc.title, teams };
  },
});

export const put = internalMutation({
  args: { doc: ranking },
  returns: v.null(),
  handler: async (ctx, { doc }) => {
    const rows = await ctx.db.query("rankings").take(100);
    const row = rows.find((r) => r.doc.discipline === doc.discipline);
    // Written only when it says something new: every write wakes the screens that read it.
    if (row && JSON.stringify(row.doc) === JSON.stringify(doc)) return null;
    if (row) await ctx.db.replace("rankings", row._id, { doc });
    else await ctx.db.insert("rankings", { doc });
    return null;
  },
});

/**
 * Since when each player has played in their team's lineup. Valve's file for each ranked lineup
 * lists every match that counted for it, the day and the five who played; a player's run of
 * matches in it begins on the day they started. Read once for each new ranking, for the teams
 * the store has.
 */
async function lineups(
  ctx: ActionCtx,
  latest: { date: string; rows: ValveStanding[] },
  teams: { id: string; name: string; short: string }[],
) {
  const done = await ctx.runQuery(internal.ingest.digests, { scope: "valve" });
  if (done["valve:lineups"] === latest.date) return;
  const year = Number(latest.date.slice(0, 4));
  const found: { teamId: string; since: Record<string, string> }[] = [];
  for (const row of latest.rows.slice(0, DEPTH)) {
    const team = teams.find((t) => isTeam(row.team, t));
    if (!team || !row.details) continue;
    await new Promise((done) => setTimeout(done, 500));
    const text = await fetch(detailsUrl(year, row.details), { headers: AGENT })
      .then((r) => (r.ok ? r.text() : ""))
      .catch(() => "");
    const since = playingSince(readLineupMatches(text));
    if (Object.keys(since).length) found.push({ teamId: team.id, since });
  }
  if (found.length) await ctx.runMutation(internal.valve.setSince, { teams: found });
  await ctx.runMutation(internal.ingest.put, {
    digest: { key: "valve:lineups", hash: latest.date },
  });
}

/** A team's players get the day they started playing in it, where the store does not know it. */
export const setSince = internalMutation({
  args: {
    teams: v.array(v.object({ teamId: v.string(), since: v.record(v.string(), v.string()) })),
  },
  returns: v.null(),
  handler: async (ctx, { teams }) => {
    const wanted = new Map(teams.map((t) => [t.teamId, t.since]));
    const rows = [];
    for (const teamId of wanted.keys())
      rows.push(
        ...(await ctx.db
          .query("stints")
          .withIndex("by_doc_teamId", (q) => q.eq("doc.teamId", teamId))
          .take(150)),
      );
    for (const row of rows) {
      const since = wanted.get(row.doc.teamId);
      if (!since || row.doc.from || row.doc.to) continue;
      const player = await ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", row.doc.playerId))
        .first();
      const name = player?.doc.kind === "player" ? player.doc.handle.toLowerCase() : undefined;
      const from = name ? since[name] : undefined;
      if (from) await ctx.db.patch("stints", row._id, { doc: { ...row.doc, from } });
    }
    return null;
  },
});

export const sync = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const table = async (year: number, file: string) =>
      readStandings(
        await fetch(standingsUrl(year, file), { headers: AGENT })
          .then((r) => (r.ok ? r.text() : ""))
          .catch(() => ""),
      );
    // The latest ranking that is there, and the one before it for who rose and who fell.
    const found: { date: string; rows: ValveStanding[] }[] = [];
    for (const likely of likelyStandings(Date.now())) {
      const rows = await table(likely.year, likely.file);
      if (rows.length) found.push({ date: likely.date, rows });
      if (found.length === 2) break;
    }
    const latest = found[0];
    if (!latest) return null;
    const title = `Valve world ranking · ${latest.date}`;
    const { teams } = await ctx.runQuery(internal.valve.state, {
      names: latest.rows.slice(0, DEPTH).map((row) => row.team),
    });
    await lineups(ctx, latest, teams);
    const now = latest.rows;
    const was = new Map((found[1]?.rows ?? []).map((row) => [row.team, row.rank]));
    await ctx.runMutation(internal.valve.put, {
      doc: {
        discipline: "cs2",
        title,
        entries: now.slice(0, DEPTH).map((row) => ({
          competitorId: teams.find((t) => isTeam(row.team, t))?.id ?? "",
          name: row.team,
          rank: row.rank,
          points: row.points,
          // Places gained since the ranking before; a team new to it has gained none.
          change: (was.get(row.team) ?? row.rank) - row.rank,
        })),
      },
    });
    return null;
  },
});
