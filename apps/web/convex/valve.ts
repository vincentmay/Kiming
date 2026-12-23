import { bestTeam } from "@bearing/domain/leaguepedia";
import {
  PAST_STANDINGS,
  type ValveLineupMatch,
  type ValveStanding,
  detailsUrl,
  likelyStandings,
  playedDays,
  playingSince,
  readLineupMatches,
  readStandings,
  standingsOf,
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
import { insertShown, patchShown } from "./changes";
import { ranking } from "./validators";
import { readDigests } from "./ingest";
import { DAY } from "@bearing/domain/days";

/**
 * Counter-Strike's world ranking, from the repository Valve publishes it to about once a month.
 * It asks for no key. Looked at once a day: two small requests when nothing is new, and the
 * lineup files of the ranked teams (about sixty) when a new ranking is out.
 *
 * Those files list every match that counted, its day and the five who played it: the roster
 * history takes them as days played (`rosters.putValve`). Five older rankings are read once
 * each, one a day, so that the history reaches back to early 2024 (`PAST_STANDINGS`).
 */

const AGENT = { "User-Agent": "Bearing (esports schedule viewer)" };
/** How far down the ranking is kept. */
const DEPTH = 60;

/** How recently a team must have played a series to be the one a ranked name means. */
const ACTIVE = 180 * DAY;

/**
 * The Counter-Strike teams the store has, and the day of the ranking it holds. A team is
 * `active` where it played a series in the last half year: the store keeps old ids of the same
 * name ("AURORA", "MongolZ", "Ninjas in Pyjamas Impact"), which have no mark and no recent
 * matches, so the ranking would link to them and show no logo.
 */
export const state = internalQuery({
  args: { names: v.array(v.string()) },
  returns: v.object({
    title: v.optional(v.string()),
    teams: v.array(
      v.object({ id: v.string(), name: v.string(), short: v.string(), active: v.boolean() }),
    ),
  }),
  handler: async (ctx, { names }) => {
    const rankings = await ctx.db.query("rankings").take(100);
    const since = Date.now() - ACTIVE;
    const seen = new Set<string>();
    const teams: { id: string; name: string; short: string; active: boolean }[] = [];
    const add = async (doc: { id: string; name: string; short: string }, active?: boolean) => {
      if (seen.has(doc.id)) return;
      seen.add(doc.id);
      const played =
        active ??
        ((await ctx.db
          .query("ratings")
          .withIndex("by_team", (q) => q.eq("team", doc.id))
          .first()
          .then((r) => r?.lastPlayed)) ?? 0) >= since;
      teams.push({ id: doc.id, name: doc.name, short: doc.short, active: played });
    };
    // The teams that have played lately, from the rating table: a name the search below does
    // not find ("TheMongolz" for "The MongolZ", "NIP" for "Ninjas in Pyjamas") is among them.
    const rated = await ctx.db
      .query("ratings")
      .withIndex("by_game_and_listed", (q) => q.eq("game", "cs2").gte("listed", 1))
      .take(400);
    for (const r of rated) {
      if (r.lastPlayed < since) continue;
      const row = await ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", r.team))
        .unique();
      if (row?.doc.kind === "team") await add(row.doc, true);
    }
    // The ranked teams, found by name: the store holds thousands of teams of every year.
    for (const name of names.slice(0, 100)) {
      const rows = await ctx.db
        .query("competitors")
        .withSearchIndex("search_doc_name", (q) => q.search("doc.name", name))
        .take(8);
      for (const row of rows)
        if (row.doc.kind === "team" && row.doc.discipline === "cs2") await add(row.doc);
    }
    return { title: rankings.find((r) => r.doc.discipline === "cs2")?.doc.title, teams };
  },
});

type Candidate = { id: string; name: string; short: string; active: boolean };

/** The team a ranked name means: one that plays now where there is one, else any of that name. */
export function rankedTeam<T extends Candidate>(name: string, teams: readonly T[]): T | undefined {
  return (
    bestTeam(
      name,
      teams.filter((t) => t.active),
    ) ?? bestTeam(name, teams)
  );
}

export const put = internalMutation({
  args: { doc: ranking },
  returns: v.null(),
  handler: async (ctx, { doc }) => {
    const rows = await ctx.db.query("rankings").take(100);
    const row = rows.find((r) => r.doc.discipline === doc.discipline);
    // Written only when it says something new: every write wakes the screens that read it.
    if (row && JSON.stringify(row.doc) === JSON.stringify(doc)) return null;
    if (row) await patchShown(ctx, "rankings", row, { doc });
    else await insertShown(ctx, "rankings", { doc });
    return null;
  },
});

type Known = Candidate;

/**
 * The lineup files of a ranking's teams that the store has, half a second apart: every match
 * that counted for each, with its day and the five who played. An older ranking's names are
 * matched as they are (`bestTeam`): a team that plays today need not be the one that played then.
 */
async function readLineups(
  date: string,
  rows: ValveStanding[],
  teams: Known[],
  pick: (name: string, teams: Known[]) => Known | undefined = rankedTeam,
): Promise<{ teamId: string; matches: ValveLineupMatch[] }[]> {
  const year = Number(date.slice(0, 4));
  const out: { teamId: string; matches: ValveLineupMatch[] }[] = [];
  for (const row of rows.slice(0, DEPTH)) {
    // The one team the file means: "Falcons" is not Falcons Force.
    const team = pick(row.team, teams);
    if (!team || !row.details) continue;
    await new Promise((done) => setTimeout(done, 500));
    const text = await fetch(detailsUrl(year, row.details), { headers: AGENT })
      .then((r) => (r.ok ? r.text() : ""))
      .catch(() => "");
    const matches = readLineupMatches(text);
    if (matches.length) out.push({ teamId: team.id, matches });
  }
  return out;
}

/** The matches read, as days each team played, for its roster history. */
async function putDays(ctx: ActionCtx, read: { teamId: string; matches: ValveLineupMatch[] }[]) {
  const teams = read.map((r) => ({ team: r.teamId, days: playedDays(r.matches) }));
  for (let i = 0; i < teams.length; i += 10)
    await ctx.runMutation(internal.rosters.putValve, { teams: teams.slice(i, i + 10) });
}

/**
 * Since when each player has played in their team's lineup: a player's run of matches in the
 * latest file begins on the day they started. Read once for each new ranking, for the teams the
 * store has; the same files give the roster history its match days.
 */
async function lineups(
  ctx: ActionCtx,
  latest: { date: string; rows: ValveStanding[] },
  teams: Known[],
) {
  const done = await readDigests(ctx, "valve");
  // Once `valve:lineups`; named anew when the match days began to be kept, so that the month
  // in hand is read once more for them.
  if (done["valve:files"] === latest.date) return;
  const read = await readLineups(latest.date, latest.rows, teams);
  const found = read.flatMap(({ teamId, matches }) => {
    const since = playingSince(matches);
    return Object.keys(since).length ? [{ teamId, since }] : [];
  });
  if (found.length) await ctx.runMutation(internal.valve.setSince, { teams: found });
  await putDays(ctx, read);
  await ctx.runMutation(internal.ingest.put, {
    digest: { key: "valve:files", hash: latest.date },
  });
}

/**
 * One older ranking a day, until all of `PAST_STANDINGS` are read: its lineup files, for the
 * matches they list. About sixty files, half a second apart; nothing once all are read.
 */
async function pastLineups(ctx: ActionCtx) {
  const done = await readDigests(ctx, "valve");
  const date = PAST_STANDINGS.find((d) => !done[`valve:past:${d}`]);
  if (!date) return;
  const { year, file } = standingsOf(date);
  const response = await fetch(standingsUrl(year, file), { headers: AGENT }).catch(() => null);
  // Not reached: another day.
  if (!response || (!response.ok && response.status !== 404)) return;
  const rows = response.ok ? readStandings(await response.text()) : [];
  if (rows.length) {
    const { teams } = await ctx.runQuery(internal.valve.state, {
      names: rows.slice(0, DEPTH).map((row) => row.team),
    });
    await putDays(ctx, await readLineups(date, rows, teams, bestTeam));
  }
  await ctx.runMutation(internal.ingest.put, {
    digest: { key: `valve:past:${date}`, hash: rows.length ? "read" : "missing" },
  });
}

/**
 * Once, by hand, after 2026-11-29 (`npx convex run valve:resetLineups`): until then a file was
 * matched to the first team whose name contained the file's ("Falcons" could be Falcons Force),
 * so match days may sit with the wrong team. This forgets every team's Valve days and which
 * rankings were read; the daily job reads the latest ranking again the next day and the five
 * older ones one a day after (about 60 files a day, from GitHub), each to the right team.
 * Every team whose days are written again is worked out again (`rosters.derive`).
 */
export const resetLineups = internalMutation({
  args: {},
  returns: v.object({ lineups: v.number(), digests: v.number() }),
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("lineups")
      .withIndex("by_key", (q) => q.gte("key", "valve|").lt("key", "valve|￿"))
      .take(1000);
    for (const row of rows) await ctx.db.delete("lineups", row._id);
    const marks = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", "valve:").lt("key", "valve:￿"))
      .take(100);
    const read = marks.filter((m) => m.key === "valve:files" || m.key.startsWith("valve:past:"));
    for (const mark of read) await ctx.db.delete("digests", mark._id);
    return { lineups: rows.length, digests: read.length };
  },
});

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
      // A day another source dates (a join) stands; Valve's own day is read again with its file.
      if (!since || row.doc.to || row.doc.fromBy === "leaguepedia") continue;
      const player = await ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", row.doc.playerId))
        .first();
      const name = player?.doc.kind === "player" ? player.doc.handle.toLowerCase() : undefined;
      const from = name ? since[name] : undefined;
      // The first match of the unbroken run in Valve's files: a day played, not a join.
      if (from && (from !== row.doc.from || row.doc.fromBy !== "valve"))
        await patchShown(ctx, "stints", row, { doc: { ...row.doc, from, fromBy: "valve" } });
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
    await pastLineups(ctx);
    const now = latest.rows;
    const was = new Map((found[1]?.rows ?? []).map((row) => [row.team, row.rank]));
    await ctx.runMutation(internal.valve.put, {
      doc: {
        discipline: "cs2",
        title,
        entries: now.slice(0, DEPTH).map((row) => ({
          competitorId: rankedTeam(row.team, teams)?.id ?? "",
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
