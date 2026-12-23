import { v } from "convex/values";
import { GAMES, isMinor, searchTerms } from "@bearing/domain";
import { MINUTE } from "@bearing/domain/days";
import { hostsPart } from "@bearing/domain/organizers";
import { internal } from "./_generated/api";
import { internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { alertAwaited, check } from "./lib/alerts/check";
import { same, sameShape } from "./lib/compare";
import { digestOf, digestsUnder, setDigest } from "./lib/digests";
import { noteMatch } from "./lib/ratings/forecasts";
import { rowOf } from "./lib/rows";
import { leagueOf } from "./lib/sources/league";
import { insertShown, patchShown } from "./lib/store/changes";
import { CHECKED_EVERY } from "./lib/store/events";
import { underWay } from "./lib/store/fixtures";
import { putHosted } from "./lib/store/hosted";
import { putLineups } from "./lib/store/lineups";
import { dueLooks } from "./lib/store/looks";
import { keepDetail } from "./lib/store/matches";
import { keepFound, keepPicture, putTerms, unread } from "./lib/store/players";
import { seasonPart } from "./lib/store/seasons";
import { watched } from "./lib/store/viewers";
import { competitor, lineup, match, stint, tournament } from "./lib/validators";
import { lookAtChess } from "./lib/chess/looks";

/**
 * Where every real source writes. A source maps its answers into the canonical model and hands
 * them over here in pieces small enough for one transaction each.
 *
 * A row that has not changed is not rewritten, because every write wakes the screens that read it.
 */

/**
 * The games the store offers, kept in step with the domain's list (`GAMES`): a game added to
 * Kiming after the store was loaded (Valorant, Dota 2 and Rainbow Six Siege, 2026-11-30) is
 * written in once, and one whose name or colours changed is written again. A screen offers a
 * game only once something of it is in the store, so an empty one stays out of sight. The hourly
 * PandaScore run calls it (`pandascore.syncAll`); it reads a handful of rows and writes nothing
 * when all is in step.
 */
export const games = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const rows = await ctx.db.query("disciplines").take(50);
    for (const doc of GAMES) {
      const row = rows.find((r) => r.doc.id === doc.id);
      if (!row) await insertShown(ctx, "disciplines", { doc });
      else if (!sameShape(row.doc, doc)) await patchShown(ctx, "disciplines", row, { doc });
    }
    return null;
  },
});

/** True when the deployment is on real data and not in the middle of being reloaded. */
export const enabled = internalQuery({
  args: {},
  handler: async (ctx) => {
    const source = await ctx.db.query("source").first();
    return source?.kind === "live" && !source.loading;
  },
});

/**
 * The fingerprints of what one event's source last handed over, by piece, as a list. An event
 * of many games holds more of them than Convex lets one object have (1024 fields): handed back
 * as an object, a broadcast of 500 games could no longer be read at all, and stopped updating.
 * Read through `readDigests`.
 */
export const digestList = internalQuery({
  args: { scope: v.string() },
  returns: v.array(v.object({ key: v.string(), hash: v.string() })),
  handler: async (ctx, { scope }) => {
    const rows = await digestsUnder(ctx, `${scope}:`, 8000);
    // Notes past the cap read as never written: what they stand for is fetched again.
    if (rows.length === 8000) console.warn(`digests: ${scope} holds 8000 notes or more`);
    return rows.map((r) => ({ key: r.key, hash: r.hash }));
  },
});

/** The fingerprints kept under these keys: for a look at a few pieces of a large scope. */
export const digestsOf = internalQuery({
  args: { keys: v.array(v.string()) },
  returns: v.array(v.object({ key: v.string(), hash: v.string() })),
  handler: async (ctx, { keys }) => {
    const out = [];
    for (const key of new Set(keys)) {
      const hash = await digestOf(ctx, key);
      if (hash !== undefined) out.push({ key, hash });
    }
    return out;
  },
});

export const put = internalMutation({
  args: {
    tournament: v.optional(tournament),
    competitors: v.optional(v.array(competitor)),
    stints: v.optional(v.array(stint)),
    matches: v.optional(v.array(match)),
    /** Who each team played an event with (`lineups`), for its roster history. */
    lineups: v.optional(v.array(lineup)),
    /** The fingerprint of this piece, kept so that the same piece need not be sent again. */
    digest: v.optional(v.object({ key: v.string(), hash: v.string() })),
    /** The matches belong to an event of tier C or D (`isMinor`). */
    minor: v.optional(v.boolean()),
    /**
     * An event long over, read for the record. Teams, players and stints already in the store
     * describe them as they are now and are left alone; only those it lacks are written.
     */
    past: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const minor = args.minor || undefined;
    if (args.digest) {
      const { key, hash } = args.digest;
      await setDigest(ctx, key, hash);
    }
    const fresh: string[] = [];
    for (const doc of args.competitors ?? []) {
      const row = await rowOf(ctx, "competitors", doc.id);
      // A picture another source found for a player (Wikidata, Lichess) is kept when this
      // source has none, and so is the colour read from the picture.
      const found = keepFound(doc, row?.doc);
      const kept =
        found.kind === "player"
          ? keepPicture(found, row?.doc.kind === "player" ? row.doc : found)
          : found;
      // An event long over leaves a team or player already here as it is now.
      const written = !row || (!args.past && !same(row.doc, kept));
      if (!row) await insertShown(ctx, "competitors", { key: doc.id, doc: kept });
      else if (written) await patchShown(ctx, "competitors", row, { doc: kept });
      // The words it is found by, where its names may have changed.
      if (!row || (written && searchTerms(row.doc) !== searchTerms(kept)))
        await putTerms(ctx, kept);
      if (written && unread(kept)) fresh.push(doc.id);
    }
    // New pictures have their colour read straight away.
    if (fresh.length)
      await ctx.scheduler.runAfter(0, internal.photoColoursRead.read, { keys: fresh });
    for (const doc of args.stints ?? []) {
      const row = await rowOf(ctx, "stints", doc.id);
      // Since when, where another source has found it out, is kept.
      const kept =
        row && !doc.from && row.doc.from
          ? { ...doc, from: row.doc.from, ...(row.doc.fromBy && { fromBy: row.doc.fromBy }) }
          : doc;
      if (!row) await insertShown(ctx, "stints", { key: doc.id, doc });
      else if (!args.past && !same(row.doc, kept))
        await patchShown(ctx, "stints", row, { doc: kept });
    }
    for (const fresh of args.matches ?? []) {
      const row = await rowOf(ctx, "matches", fresh.id);
      const doc = keepDetail(row?.doc, fresh);
      const live = doc.status === "live";
      const at = Date.parse(doc.scheduledAt);
      if (!row) await insertShown(ctx, "matches", { key: doc.id, live, at, minor, doc });
      else if (!same(row.doc, doc) || row.minor !== minor)
        await patchShown(ctx, "matches", row, { live, at, minor, doc });
      // The chance shown before it is kept as it begins, and scored once it is over.
      if (!row || !same(row.doc, doc)) await noteMatch(ctx, row?.doc, doc, args.tournament);
    }
    await putLineups(ctx, args.lineups ?? []);
    const doc = args.tournament;
    if (doc) {
      const row = await rowOf(ctx, "tournaments", doc.id);
      // The step of a season the event is, or the one it was given before (`seasons.ts`).
      Object.assign(doc, seasonPart(doc, row?.doc));
      // Who runs it: Kiming's own rules (`organizers.ts`).
      const hosts = hostsPart(doc);
      doc.organizer = hosts.organizer;
      if (hosts.hosts) doc.hosts = hosts.hosts;
      else delete doc.hosts;
      // Places and prize money that another source filled in more fully are kept.
      const old = row?.doc.placements;
      const fuller =
        old &&
        (old.length > (doc.placements?.length ?? 0) ||
          (old.some((p) => p.prize) && !doc.placements?.some((p) => p.prize)));
      if (row && fuller) {
        doc.placements = old;
        doc.prize ??= row.doc.prize;
      }
      // The time of checking differs on every run; alone it is no reason to write.
      const unchanged = row && same({ ...row.doc, provenance: null }, { ...doc, provenance: null });
      // Unchanged, but checked: the time of checking is written at most every six hours, so the
      // page can say when its facts were last confirmed without waking every screen each run.
      // Every write of an event re-sends what the screens read at once to all of them; on the
      // free plan's allowance for reading, that was the largest cost left.
      const stale =
        row &&
        Date.parse(doc.provenance.checkedAt) - Date.parse(row.doc.provenance.checkedAt) >
          CHECKED_EVERY;
      const small = isMinor(doc.tier) || undefined;
      if (!row)
        await insertShown(ctx, "tournaments", { key: doc.id, end: doc.end, minor: small, doc });
      else if (!unchanged || stale || row.end !== doc.end || row.minor !== small)
        await patchShown(ctx, "tournaments", row, { end: doc.end, minor: small, doc });
      if (!row || !unchanged) await putHosted(ctx, doc);
    }
  },
});

/**
 * A fresh look at matches that are under way or have just ended. What the store already knows
 * about where a match sits (its stage, its round, what it feeds) is kept; what is being played
 * is replaced. A match the store has never seen is left for the next full run.
 */
export const refreshMatches = internalMutation({
  args: { matches: v.array(match) },
  handler: async (ctx, args) => {
    for (const fresh of args.matches) {
      const row = await rowOf(ctx, "matches", fresh.id);
      if (!row) continue;
      const doc = {
        ...keepDetail(row.doc, fresh),
        tournamentId: row.doc.tournamentId,
        stageId: row.doc.stageId,
        roundId: row.doc.roundId,
        next: row.doc.next,
        // A side that was open may now be known; a known side never becomes unknown again.
        sides: fresh.sides.map((s, i) => (s.competitorId ? s : (row.doc.sides[i] ?? s))),
      };
      if (same(row.doc, doc)) continue;
      await patchShown(ctx, "matches", row, {
        live: doc.status === "live",
        at: Date.parse(doc.scheduledAt),
        doc,
      });
      await noteMatch(ctx, row.doc, doc);
    }
  },
});

/** One match of a source being played, told by the start of its id: `ps-`, `lichess-`. */
async function oneOf(ctx: MutationCtx, prefix: string) {
  return (
    (await underWay(ctx, prefix, undefined).first()) ?? (await underWay(ctx, prefix, true).first())
  );
}

/**
 * How many minutes apart the live sources are asked while nobody is looking and no alert waits
 * on a match: the record and the next visitor are then at most this far behind.
 */
export const RESTING = 5;

/**
 * Whether the live sources keep their quick pace: a person has looked lately (`viewers.ts`), or
 * an alert waits on a match beginning or ending (`alerts.check` marks those).
 */
async function quickPace(ctx: MutationCtx, now: number): Promise<boolean> {
  return (await watched(ctx, now)) || (await alertAwaited(ctx, now));
}

/**
 * Once a minute: is anything being played, or about to be? Only then are the sources asked
 * again, and only the source that has it. When nothing is on this is a few reads of one row.
 *
 * How often depends on whether anyone is looking. While someone is, or an alert waits on a match,
 * the sources are asked now and half a minute from now, so a live match is never more than
 * thirty seconds behind. Otherwise everything here waits for every fifth minute and asks once.
 *
 * The alerts ride on the same minute (`alerts.check`), so that one job wakes once a minute
 * and not two.
 */
export const tick = internalMutation({
  args: {},
  handler: async (ctx) => {
    const source = await ctx.db.query("source").first();
    if (source?.kind !== "live" || source.loading) return;
    const now = Date.now();
    const quick = await quickPace(ctx, now);
    // The alerts keep their minute, resting or not: an alert about to be due is what sets the
    // quick pace going (`alerts.check` marks the match).
    if (!quick && Math.floor(now / MINUTE) % RESTING !== 0) {
      await check(ctx);
      return;
    }
    // PandaScore's matches under way, few enough to be named: the look at them is told which the
    // store has as live, and which of them are League's.
    const esports = [
      ...(await underWay(ctx, "ps-", undefined).take(500)),
      ...(await underWay(ctx, "ps-", true).take(500)),
    ];
    // Not yet marked live, but due: scheduled to have begun within the last few hours. Only
    // matches still waiting are read, not every one that ended in those hours.
    const due = await ctx.db
      .query("fixtures")
      .withIndex("by_status_and_at", (q) =>
        q
          .eq("status", "scheduled")
          .gte("at", now - 240 * MINUTE)
          .lte("at", now + MINUTE),
      )
      .take(200);
    const looks = await dueLooks(ctx, now);
    // Rocket League events made from start.gg, while one is on (`startgg.live`): every five
    // minutes while one of their matches is under way or due, or any of PandaScore's is,
    // every fifteen otherwise. Nothing is asked between its events.
    if (looks.some((row) => row.key.startsWith("sgg-"))) {
      const busy =
        esports.length > 0 ||
        !!(await oneOf(ctx, "sgg-")) ||
        due.some((r) => r.key.startsWith("sgg-"));
      if (Math.floor(now / MINUTE) % (busy ? 5 : 15) === 0)
        await ctx.scheduler.runAfter(0, internal.startgg.live, {});
    }
    const panda = esports.length > 0 || due.some((r) => r.key.startsWith("ps-"));
    const league = (await leagueOf(ctx, esports, now)).length > 0;
    for (const delay of quick ? [0, 30_000] : [0]) {
      if (panda)
        await ctx.scheduler.runAfter(delay, internal.pandascore.refresh, {
          live: esports.map((r) => r.key),
        });
      // After the scores, what is happening inside the League games under way.
      if (league)
        await ctx.scheduler.runAfter(delay + 5_000, internal.lolesports.enrich, { live: true });
    }
    // Chess once a minute: a game's own page follows Lichess's stream move by move, and the
    // lists need only where each game stands. It halves what is asked of Lichess and Convex.
    await lookAtChess(ctx, looks);
    // A Trackmania knockout is looked at every five minutes, one request each time.
    if (new Date(now).getUTCMinutes() % 5 === 0) {
      const cups = [
        ...(await underWay(ctx, "nadeo-", undefined).take(50)),
        ...(await underWay(ctx, "nadeo-", true).take(50)),
      ].map((r) => r.key);
      if (cups.length) await ctx.scheduler.runAfter(0, internal.nadeo.refresh, { live: cups });
    }
    await check(ctx);
  },
});
