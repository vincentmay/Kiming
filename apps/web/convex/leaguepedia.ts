import {
  type LpGame,
  type LpPlayer,
  championKeys,
  type LpPlace,
  type LpTenure,
  findGames,
  joinedOf,
  gamesUrl,
  placePage,
  placesOfUrl,
  placesUrl,
  playersUrl,
  readGame,
  readPlaces,
  rowsOf,
  tenuresUrl,
} from "@bearing/domain/leaguepedia";
import { type LpRename, allRenamesUrl } from "@bearing/domain/leaguepedia-career";
import { levelOf, lolPerfMap } from "@bearing/domain/performance";
import { v } from "convex/values";
import { putHosted } from "./hosted";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { patchShown } from "./changes";
import { keepPerfMaps } from "./performance";
import { game, tournament } from "./validators";

/**
 * The draft and every player's line of a League of Legends game, added to matches the store
 * already has. Read from Leaguepedia (lol.fandom.com), a wiki kept by volunteers under
 * CC BY-SA 3.0 with an open query interface; see `packages/domain/src/sources/leaguepedia.ts`.
 * It asks for no key.
 *
 * A game is there once someone has entered it, so this looks once an hour at the finished games
 * of the last days that still lack their lines. The pictures of the champions come from the
 * game's own public files (Data Dragon); only the name they are filed under is kept.
 */

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
/** Series looked at in one run; the run carries on further back while it finds something. */
const SERIES_PER_RUN = 12;
/** Leaguepedia is asked one question at a time, with a breath between. */
const BREATH = 3000;
const AGENT = { "User-Agent": "Kiming/1.0 (https://kiming.vincentmay.com; non-commercial)" };

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const WIKI = "https://lol.fandom.com/api.php";

/** The cookies of a signed-in session, kept while the backend's process lives. */
let session: { cookie: string; until: number } | undefined;

/** `a=1; b=2` out of an answer's Set-Cookie headers. */
function cookiesOf(response: Response, before = ""): string {
  const jar = new Map(
    before
      .split("; ")
      .filter(Boolean)
      .map((c) => [c.split("=")[0]!, c] as const),
  );
  // Where a runtime has no `getSetCookie`, the joined header is split at each cookie's start.
  const lines =
    response.headers.getSetCookie?.() ??
    (response.headers.get("set-cookie") ?? "").split(/,(?=\s*[^;,=\s]+=)/);
  for (const line of lines.filter(Boolean)) {
    const pair = line.split(";")[0]!;
    jar.set(pair.split("=")[0]!, pair);
  }
  return [...jar.values()].join("; ");
}

/**
 * Leaguepedia's own advice: Fandom limits Cargo questions from visitors who are not signed in
 * until they are all but impossible, so the jobs sign in with the bot password made for Kiming
 * (`LEAGUEPEDIA_BOT_USER`, `LEAGUEPEDIA_BOT_PASSWORD`; a read-only grant). Without them, or
 * when signing in fails, questions go out as before, without an account.
 */
async function signedIn(): Promise<string> {
  const user = process.env.LEAGUEPEDIA_BOT_USER;
  const password = process.env.LEAGUEPEDIA_BOT_PASSWORD;
  if (!user || !password) return "";
  if (session && session.until > Date.now()) return session.cookie;
  try {
    const first = await fetch(`${WIKI}?action=query&meta=tokens&type=login&format=json`, {
      headers: AGENT,
    });
    let cookie = cookiesOf(first);
    const token = ((await first.json()) as { query?: { tokens?: { logintoken?: string } } }).query
      ?.tokens?.logintoken;
    if (!token) return "";
    const login = await fetch(`${WIKI}?action=login&format=json`, {
      method: "POST",
      headers: { ...AGENT, Cookie: cookie, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ lgname: user, lgpassword: password, lgtoken: token }),
    });
    cookie = cookiesOf(login, cookie);
    const result = ((await login.json()) as { login?: { result?: string } }).login?.result;
    if (result !== "Success") return "";
    session = { cookie, until: Date.now() + 30 * 60_000 };
    return cookie;
  } catch {
    return "";
  }
}

/**
 * The rows of an answer; null when the wiki failed, which ends the run. Signed in where Kiming
 * has an account; told to wait all the same, this waits and asks again, longer each time.
 */
export async function ask<T>(url: string): Promise<T[] | null> {
  const cookie = await signedIn();
  const headers = cookie ? { ...AGENT, Cookie: cookie } : AGENT;
  for (let attempt = 1; attempt <= 4; attempt++) {
    const response = await fetch(url, { headers }).catch(() => null);
    if (!response?.ok) return null;
    const body = (await response.json().catch(() => null)) as { error?: { code?: string } } | null;
    if (!body) return null;
    if (!body.error) return rowsOf<T>(body);
    if (body.error.code !== "ratelimited") return null;
    await pause(attempt * 6000);
  }
  return null;
}

/**
 * Whether the wiki's record of a game is in: its players identified, or its bans, neither of
 * which the game's own feed can give.
 */
const entered = (g: { lines?: { playerId: string }[]; draft?: { bans: unknown[][] } }) =>
  !!g.lines?.some((l) => l.playerId) || !!g.draft?.bans.some((b) => b.length);

/** Finished League series that still lack the wiki's record, the latest first. */
export const targets = internalQuery({
  args: { from: v.number(), to: v.number() },
  returns: v.array(
    v.object({
      key: v.string(),
      at: v.number(),
      scheduledAt: v.string(),
      sides: v.array(
        v.object({
          name: v.string(),
          short: v.string(),
          players: v.array(v.object({ id: v.string(), handle: v.string() })),
        }),
      ),
      games: v.array(
        v.object({ status: v.string(), winner: v.optional(v.number()), known: v.boolean() }),
      ),
    }),
  ),
  handler: async (ctx, { from, to }) => {
    // League events of the top tiers, by id (`pandascore.store`); tiers C and D keep the series.
    const named = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", "league:").lt("key", "league:￿"))
      .take(4000);
    const since = new Date(from).toISOString().slice(0, 10);
    const league = new Set(
      named.filter((row) => row.hash >= since).map((row) => row.key.slice("league:".length)),
    );
    const rows = await ctx.db
      .query("matches")
      .withIndex("by_minor_and_live_and_at", (q) =>
        q.eq("minor", undefined).eq("live", false).gte("at", from).lte("at", to),
      )
      .order("desc")
      .take(1500);
    const wanted = rows
      .filter(
        (row) =>
          league.has(row.doc.tournamentId) &&
          row.doc.sides.length === 2 &&
          row.doc.sides.every((s) => s.competitorId) &&
          row.doc.games.some((g) => g.status === "finished" && !entered(g)),
      )
      .slice(0, SERIES_PER_RUN);
    if (!wanted.length) return [];

    // Only the two sides of each series and everyone who has played for them.
    const byId = new Map<string, Doc<"competitors">["doc"]>();
    const stints: Doc<"stints">[] = [];
    const teams = new Set(wanted.flatMap((row) => row.doc.sides.map((s) => s.competitorId ?? "")));
    const read = async (key: string) => {
      if (byId.has(key)) return;
      const row = await ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      if (row) byId.set(key, row.doc);
    };
    for (const teamId of teams) {
      await read(teamId);
      const rows = await ctx.db
        .query("stints")
        .withIndex("by_doc_teamId", (q) => q.eq("doc.teamId", teamId))
        .take(150);
      stints.push(...rows);
      for (const s of rows) await read(s.doc.playerId);
    }
    return wanted.map((row) => ({
      key: row.key,
      at: row.at,
      scheduledAt: row.doc.scheduledAt,
      sides: row.doc.sides.map((side) => {
        const team = byId.get(side.competitorId ?? "");
        return {
          name: team?.kind === "team" ? team.name : "",
          short: team?.kind === "team" ? team.short : "",
          // Everyone who is or was in the team: a line may be a player who has since left.
          players: stints
            .filter((s) => s.doc.teamId === side.competitorId)
            .flatMap((s) => {
              const player = byId.get(s.doc.playerId);
              return player?.kind === "player" ? [{ id: player.id, handle: player.handle }] : [];
            }),
        };
      }),
      games: row.doc.games.map((g) => ({
        status: g.status,
        winner: typeof g.winner === "number" ? g.winner : undefined,
        known: entered(g),
      })),
    }));
  },
});

interface Target {
  key: string;
  at: number;
  scheduledAt: string;
  sides: { name: string; short: string; players: { id: string; handle: string }[] }[];
  games: { status: string; winner?: number; known: boolean }[];
}

const numbers = v.array(v.number());

/** Write what the wiki says of a series' games into the match. What is already known stays. */
export const apply = internalMutation({
  args: {
    key: v.string(),
    games: v.array(
      v.object({
        index: v.number(),
        firstSide: v.number(),
        draft: game.fields.draft,
        lines: game.fields.lines,
        scores: v.optional(numbers),
        objectives: game.fields.objectives,
        clock: v.optional(v.number()),
        patch: v.optional(v.string()),
      }),
    ),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("matches")
      .withIndex("by_key", (q) => q.eq("key", args.key))
      .first();
    if (!row) return null;
    const games = row.doc.games.map((g, i) => {
      const read = args.games.find((x) => x.index === i);
      if (!read || g.status !== "finished") return g;
      return {
        ...g,
        firstSide: g.firstSide ?? read.firstSide,
        draft: read.draft ?? g.draft,
        lines: read.lines ?? g.lines,
        // The feed of the game itself, where it was read, is the finer record of these.
        scores: g.scores ?? read.scores,
        objectives: g.objectives ?? read.objectives,
        clock: g.clock ?? read.clock,
        patch: g.patch ?? read.patch,
      };
    });
    await patchShown(ctx, "matches", row, { doc: { ...row.doc, games } });
    // The performance statistics' copy of each game with its ten lines (`performance.ts`), at
    // the level of the event's tier; one read for the event, one for each game's map.
    const event = await ctx.db
      .query("tournaments")
      .withIndex("by_key", (q) => q.eq("key", row.doc.tournamentId))
      .first();
    const level = levelOf(event?.doc.tier);
    if (level) {
      const perf = args.games.flatMap((read) => {
        const g = games[read.index];
        const map =
          g?.status === "finished"
            ? lolPerfMap({ at: row.at, level, clock: g.clock, lines: g.lines })
            : undefined;
        return map ? [map] : [];
      });
      if (perf.length) await keepPerfMaps(ctx, perf);
    }
    return null;
  },
});

export const enrich = internalAction({
  args: {
    /** How far back to look, in days. A longer look is asked for by hand, to fill in the past. */
    days: v.optional(v.number()),
    /** Only series scheduled before this moment: how a run carries on where the last one ended. */
    before: v.optional(v.number()),
    /** How often a run of this chain was cut short by the wiki; after a few it gives up. */
    stumbles: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const now = Date.now();
    const days = Math.min(Math.max(args.days ?? 4, 1), 120);
    const to = args.before ?? now;
    const wanted: Target[] = await ctx.runQuery(internal.leaguepedia.targets, {
      from: now - days * DAY,
      to,
    });
    if (!wanted.length) return null;

    // The games of each day that has a series waiting, asked for once per day.
    const asked = new Map<number, LpGame[]>();
    const gamesOn = async (at: number): Promise<LpGame[] | null> => {
      const day = Math.floor(at / DAY);
      const known = asked.get(day);
      if (known) return known;
      await pause(BREATH);
      const rows = await ask<LpGame>(gamesUrl(day * DAY - 6 * HOUR, (day + 1) * DAY + 12 * HOUR));
      if (rows) asked.set(day, rows);
      return rows;
    };

    // A run has minutes, not hours: past this moment it writes what it has and hands over.
    const until = now + 4 * 60_000;
    let stumbled = false;
    /** The oldest series this run got to; the next run carries on behind it. */
    let reached: number | undefined;
    const found: { match: Target; games: LpGame[] }[] = [];
    for (const match of wanted) {
      if (Date.now() > until) break;
      const rows = await gamesOn(match.at);
      if (!rows) {
        stumbled = true;
        break;
      }
      reached = match.at;
      const games = findGames(rows, match.sides, match.scheduledAt);
      if (games.length) found.push({ match, games });
    }

    if (found.length) {
      // Where the champions' pictures are filed, by the game's current version.
      const versions = (await fetch("https://ddragon.leagueoflegends.com/api/versions.json")
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)) as string[] | null;
      const patch = Array.isArray(versions) ? versions[0] : undefined;
      const list: unknown = patch
        ? await fetch(`https://ddragon.leagueoflegends.com/cdn/${patch}/data/en_US/champion.json`)
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null)
        : null;
      const art = patch && list ? { patch, keys: championKeys(list) } : undefined;

      const ids = found.flatMap((f) => f.games.map((g) => g.id));
      const players: LpPlayer[] = [];
      for (let i = 0; i < ids.length; i += 25) {
        await pause(BREATH);
        const rows = await ask<LpPlayer>(playersUrl(ids.slice(i, i + 25)));
        // The games whose lines did not arrive are simply still waiting next time.
        if (!rows) {
          stumbled = true;
          break;
        }
        players.push(...rows);
      }

      for (const { match, games } of found) {
        const sides = match.sides.map((s) => ({ name: s.name, short: s.short }));
        const rosters = match.sides.map((s) => s.players);
        const read = games.flatMap((g) => {
          const index = Number(g.n) - 1;
          const ours = match.games[index];
          const game = readGame(g, players, sides, rosters, art);
          if (!ours || ours.status !== "finished" || ours.known || !game?.lines) return [];
          return [{ index, game }];
        });
        // A series whose winners do not agree with what the store has is some other series.
        if (read.some(({ index, game }) => match.games[index]?.winner !== game.winner)) continue;
        if (!read.length) continue;
        await ctx.runMutation(internal.leaguepedia.apply, {
          key: match.key,
          games: read.map(({ index, game }) => ({
            index,
            firstSide: game.firstSide ?? 0,
            draft: game.draft,
            lines: game.lines,
            scores: game.scores,
            objectives: game.objectives,
            clock: game.clock,
            patch: game.patch,
          })),
        });
      }
    }

    // There may be more behind: carry on from the oldest series this run got to. A run the
    // wiki cut short waits a while first, and after three of those the chain ends.
    const stumbles = (args.stumbles ?? 0) + (stumbled ? 1 : 0);
    const more = wanted.length >= SERIES_PER_RUN || reached !== wanted.at(-1)!.at;
    if (more && stumbles <= 3 && (reached ?? to) > now - days * DAY)
      await ctx.scheduler.runAfter(stumbled ? 90_000 : 5000, internal.leaguepedia.enrich, {
        days,
        before: reached === undefined ? to : reached - 1,
        stumbles,
      });
    return null;
  },
});

/**
 * Who finished where, and what each place paid, for League events that are over: from the
 * wiki's table of final places. An event is asked about once, a day or more after it ended.
 */
export const unplaced = internalQuery({
  args: { now: v.number() },
  returns: v.array(
    v.object({
      key: v.string(),
      end: v.string(),
      currency: v.optional(v.string()),
      winner: v.optional(v.string()),
      teams: v.array(v.object({ id: v.string(), name: v.string(), short: v.string() })),
    }),
  ),
  handler: async (ctx, { now }) => {
    const asked = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", "placed:").lt("key", "placed:\uffff"))
      .take(1000);
    const done = new Set(asked.map((row) => row.key.slice("placed:".length)));
    const today = new Date(now - DAY).toISOString().slice(0, 10);
    // League events the hourly sync has followed, by id and last day (`pandascore.store`):
    // only the few still to be asked about are read.
    const named = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", "league:").lt("key", "league:￿"))
      .take(4000);
    const events = [];
    for (const { key, hash } of named) {
      const id = key.slice("league:".length);
      if (hash >= today || done.has(id) || events.length >= 6) continue;
      const row = await ctx.db
        .query("tournaments")
        .withIndex("by_key", (q) => q.eq("key", id))
        .first();
      if (row) events.push(row);
    }
    const out = [];
    for (const row of events) {
      const teams = [];
      for (const id of row.doc.participantIds.slice(0, 64)) {
        const team = await ctx.db
          .query("competitors")
          .withIndex("by_key", (q) => q.eq("key", id))
          .first();
        if (team?.doc.kind === "team")
          teams.push({ id, name: team.doc.name, short: team.doc.short });
      }
      out.push({
        key: row.key,
        end: row.doc.end,
        currency: row.doc.prize?.currency,
        winner: row.doc.placements?.find((p) => p.rank === 1)?.competitorIds[0],
        teams,
      });
    }
    return out;
  },
});

export const setPlaces = internalMutation({
  args: {
    key: v.string(),
    placements: v.optional(tournament.fields.placements),
    prize: tournament.fields.prize,
  },
  returns: v.null(),
  handler: async (ctx, { key, placements, prize }) => {
    await ctx.db.insert("digests", { key: `placed:${key}`, hash: placements ? "found" : "none" });
    const row = await ctx.db
      .query("tournaments")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first();
    if (row && placements) {
      const doc = { ...row.doc, placements, prize: row.doc.prize ?? prize };
      await patchShown(ctx, "tournaments", row, { doc });
      // The winner shows on the organisers' pages too.
      await putHosted(ctx, doc);
    }
    return null;
  },
});

export const places = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const events: {
      key: string;
      end: string;
      currency?: string;
      winner?: string;
      teams: { id: string; name: string; short: string }[];
    }[] = await ctx.runQuery(internal.leaguepedia.unplaced, { now: Date.now() });
    for (const event of events) {
      await pause(BREATH);
      const end = Date.parse(`${event.end}T12:00:00Z`);
      // First which of the wiki's pages is this event, from the places decided on its last
      // days; then every place on that page, since a team that went out early has an early date.
      const last = await ask<LpPlace>(placesUrl(end - 3 * DAY, end + 3 * DAY));
      // The wiki did not answer: leave the rest for another day.
      if (!last) return null;
      const page = placePage(last, event.teams, event.winner);
      let rows: LpPlace[] = [];
      if (page) {
        await pause(BREATH);
        const all = await ask<LpPlace>(placesOfUrl(page));
        if (!all) return null;
        rows = all;
      }
      const read = readPlaces(rows, event.teams, event.currency, event.winner);
      await ctx.runMutation(internal.leaguepedia.setPlaces, {
        key: event.key,
        placements: read?.placements,
        prize: read?.total,
      });
    }
    return null;
  },
});

/**
 * Since when each League player has been in their team: the day the wiki gives, for the stints
 * whose source says who is in a team but not since when. A team is asked about once.
 *
 * The day is the wiki's unbroken stretch (`TenuresUnbroken`). Until 2026-11-29 it was the
 * stretch the player was in (`Tenures`), which begins anew at every new contract: Bin "joined"
 * Bilibili Gaming on 2026-01-13. Teams asked then (`tenure:`) are asked again (`tenure2:`), and
 * a day written then, which has no `fromBy`, is written over.
 */
const TEAMS_PER_RUN = 12;
const ASKED = "tenure2:";

interface Undated {
  id: string;
  name: string;
  short: string;
  stints: { id: string; handle: string }[];
}

export const undated = internalQuery({
  args: { now: v.number() },
  returns: v.array(
    v.object({
      id: v.string(),
      name: v.string(),
      short: v.string(),
      stints: v.array(v.object({ id: v.string(), handle: v.string() })),
    }),
  ),
  handler: async (ctx, { now }) => {
    const asked = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", ASKED).lt("key", `${ASKED}\uffff`))
      .take(4000);
    const done = new Set(asked.map((row) => row.key.slice(ASKED.length)));
    // The teams of the League events followed lately (`pandascore.store`), and their stints:
    // a team that plays no more is not asked about, and the store's thousands of others are
    // not read.
    const named = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", "league:").lt("key", "league:\uffff"))
      .take(4000);
    const since = new Date(now - 60 * DAY).toISOString().slice(0, 10);
    const teamIds = new Set<string>();
    for (const { key } of named.filter((row) => row.hash >= since).slice(0, 60)) {
      const event = await ctx.db
        .query("tournaments")
        .withIndex("by_key", (q) => q.eq("key", key.slice("league:".length)))
        .first();
      for (const id of event?.doc.participantIds ?? []) if (!done.has(id)) teamIds.add(id);
    }
    const byId = new Map<string, Doc<"competitors">["doc"]>();
    const competitors: Doc<"competitors">[] = [];
    const stints: Doc<"stints">[] = [];
    for (const id of [...teamIds].slice(0, 200)) {
      const team = await ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", id))
        .first();
      if (!team) continue;
      competitors.push(team);
      byId.set(team.key, team.doc);
      const rows = await ctx.db
        .query("stints")
        .withIndex("by_doc_teamId", (q) => q.eq("doc.teamId", id))
        .take(150);
      for (const s of rows) {
        if (s.doc.to || s.doc.fromBy === "leaguepedia") continue;
        stints.push(s);
        const player = await ctx.db
          .query("competitors")
          .withIndex("by_key", (q) => q.eq("key", s.doc.playerId))
          .first();
        if (player) byId.set(player.key, player.doc);
      }
      if (stints.length && competitors.length >= 4 * TEAMS_PER_RUN) break;
    }
    const out: Undated[] = [];
    for (const row of competitors) {
      const team = row.doc;
      if (team.kind !== "team" || team.discipline !== "lol" || done.has(team.id)) continue;
      const open = stints.flatMap((s) => {
        const player = byId.get(s.doc.playerId);
        return s.doc.teamId === team.id &&
          !s.doc.to &&
          s.doc.fromBy !== "leaguepedia" &&
          player?.kind === "player"
          ? [{ id: s.doc.id, handle: player.handle }]
          : [];
      });
      if (open.length) out.push({ id: team.id, name: team.name, short: team.short, stints: open });
      if (out.length >= TEAMS_PER_RUN) break;
    }
    return out;
  },
});

export const setJoined = internalMutation({
  args: {
    teamId: v.string(),
    dates: v.array(v.object({ stintId: v.string(), from: v.string() })),
  },
  returns: v.null(),
  handler: async (ctx, { teamId, dates }) => {
    await ctx.db.insert("digests", { key: `${ASKED}${teamId}`, hash: String(dates.length) });
    for (const { stintId, from } of dates) {
      const row = await ctx.db
        .query("stints")
        .withIndex("by_key", (q) => q.eq("key", stintId))
        .first();
      // The wiki's day is the join; a day written before from its broken stretches is not.
      if (row && (row.doc.from !== from || row.doc.fromBy !== "leaguepedia"))
        await patchShown(ctx, "stints", row, {
          doc: { ...row.doc, from, fromBy: "leaguepedia" },
        });
    }
    return null;
  },
});

export const tenures = internalAction({
  args: { runs: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { runs = 0 }) => {
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const teams: Undated[] = await ctx.runQuery(internal.leaguepedia.undated, { now: Date.now() });
    if (!teams.length) return null;
    await pause(BREATH);
    const rows = await ask<LpTenure>(tenuresUrl(teams.map((t) => t.name)));
    // The wiki did not answer: another day.
    if (!rows) return null;
    for (const team of teams) {
      const dates = team.stints.flatMap((stint) => {
        const from = joinedOf(rows, team, stint.handle);
        return from ? [{ stintId: stint.id, from }] : [];
      });
      await ctx.runMutation(internal.leaguepedia.setJoined, { teamId: team.id, dates });
    }
    // More teams may be waiting; a full run books the next, a handful of times at most.
    if (teams.length >= TEAMS_PER_RUN && runs < 10)
      await ctx.scheduler.runAfter(10_000, internal.leaguepedia.tenures, { runs: runs + 1 });
    return null;
  },
});

/** Rows of the renames table asked at once (the wiki's most), and fewer than a whole table has. */
const RENAMES_PAGE = 500;
const RENAMES_ENOUGH = 500;

/**
 * Once a month: Leaguepedia's whole table of team renames (`TeamRenames`, about 1,300 rows, three
 * questions), kept as a file for League's ratings (`renames:lol` in `ratingMeta`), which join a
 * renamed team's two ids by it (RATINGS-V2.md §5.5, `successorsOf`). A run the wiki cut short,
 * or that came back thin, leaves the file of the month before.
 */
export const renames = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const rows: LpRename[] = [];
    for (let offset = 0; offset < 20 * RENAMES_PAGE; offset += RENAMES_PAGE) {
      if (offset) await pause(BREATH);
      const page = await ask<LpRename>(allRenamesUrl(offset));
      if (!page) return null;
      rows.push(...page);
      if (page.length < RENAMES_PAGE) break;
    }
    if (rows.length < RENAMES_ENOUGH) return null;
    const kept = rows.map((r) => ({
      day: String(r.day).slice(0, 10),
      oldName: r.oldName,
      newName: r.newName,
      ...(r.verb && { verb: r.verb }),
    }));
    const file = await ctx.storage.store(
      new Blob([JSON.stringify(kept)], { type: "application/json" }),
    );
    await ctx.runMutation(internal.ratings.putMeta, { key: "renames:lol", at: Date.now(), file });
    return null;
  },
});
