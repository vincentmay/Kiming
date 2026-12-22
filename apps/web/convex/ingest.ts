import { GAMES, isMinor } from "@bearing/domain";
import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import {
  type ActionCtx,
  type MutationCtx,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { insertShown, patchShown } from "./changes";
import { pictureKey, readablePicture, searchTerms } from "@bearing/domain";
import { readWatch } from "@bearing/domain/startgg";
import { alertAwaited, check } from "./alerts";
import { watched } from "./viewers";
import { noteMatch } from "./forecasts";
import { hostsPart } from "@bearing/domain/organizers";
import { putHosted } from "./hosted";
import { seasonPart } from "./seasons";
import { competitor, lineup, match, stint, tournament } from "./validators";

/**
 * Where every real source writes. A source maps its answers into the canonical model and hands
 * them over here in pieces small enough for one transaction each.
 *
 * A row that has not changed is not rewritten, because every write wakes the screens that read it.
 */

/** How often an event that has not changed has the time it was last checked written. */
export const CHECKED_EVERY = 6 * 60 * 60_000;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A value with the keys of every object in it sorted, and those left undefined dropped. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, x]) => [k, canonical(x)]),
  );
}

/** Whether two values say the same, whatever order their keys were written in. */
export const sameShape = (a: unknown, b: unknown) => same(canonical(a), canonical(b));

type Doc = Infer<typeof match>;

type PlayerDoc = Extract<Infer<typeof competitor>, { kind: "player" }>;

/**
 * The colour read from a player's picture, kept only while it is still that picture. A picture
 * that cannot be read is marked as read at once, so that nobody asks its host for it; any other
 * new picture is left without a colour, to be read (`photoColours.ts`). No picture, no colour.
 */
function withColourOf(doc: PlayerDoc, kept: PlayerDoc["photoColour"]): PlayerDoc {
  const { photoColour: _, ...rest } = doc;
  const key = pictureKey(rest.image);
  if (!rest.image || !key) return rest;
  if (kept?.from === key) return { ...rest, photoColour: kept };
  return readablePicture(rest.image) ? rest : { ...rest, photoColour: { from: key } };
}

/**
 * A player written again keeps what other sources found for them: the picture, where the new
 * copy has none, and the colour read from that picture while it is still the same picture.
 */
export function keepPicture(fresh: PlayerDoc, before: PlayerDoc): PlayerDoc {
  const kept: PlayerDoc =
    !fresh.image && before.image
      ? { ...fresh, image: before.image, imageCredit: before.imageCredit }
      : fresh;
  return withColourOf(kept, before.photoColour);
}

/**
 * What other jobs found out about a team or player that its source does not say, kept when the
 * source writes it again: a team's organisation (`seasons.linkOrgs`), a driver's country
 * (`nadeo.countries`).
 */
export function keepFound(
  fresh: Infer<typeof competitor>,
  before: Infer<typeof competitor> | undefined,
): Infer<typeof competitor> {
  if (fresh.kind === "team" && before?.kind === "team" && !fresh.orgId && before.orgId)
    return { ...fresh, orgId: before.orgId };
  if (fresh.kind === "player" && before?.kind === "player" && !fresh.country && before.country)
    return { ...fresh, country: before.country };
  return fresh;
}

/**
 * The words a team or player is found by (`finds`), written where they changed: with every
 * write of a competitor whose handle or name may have changed. Other names a person of note
 * goes by stay among them.
 */
export async function putTerms(ctx: MutationCtx, doc: Infer<typeof competitor>) {
  const row = await ctx.db
    .query("finds")
    .withIndex("by_key", (q) => q.eq("key", doc.id))
    .first();
  // A person of note keeps the other names they go by (`history:loadPlayers`).
  const terms = searchTerms(doc, row?.person?.aka);
  if (!row) await ctx.db.insert("finds", { key: doc.id, terms });
  else if (row.terms !== terms) await ctx.db.patch("finds", row._id, { terms });
}

/** A player with a new picture: the colour read from the one before goes with it. */
export function withPicture(doc: PlayerDoc, image: string, imageCredit?: string): PlayerDoc {
  return withColourOf({ ...doc, image, imageCredit }, doc.photoColour);
}

/** Whether a player's picture is still to be read for its colour. */
export function unread(doc: Infer<typeof competitor>): boolean {
  return doc.kind === "player" && !!doc.image && !doc.photoColour;
}

/**
 * Whether a game's label only numbers it ("Map 2", "Game 3"), as a source that does not know
 * the game's own name labels it.
 */
export const numbered = (label: string) => /^(map|game) \d+$/i.test(label.trim());

/**
 * One source knows who won a game; another knows what happened in it. When a match is written
 * again, what the store already knows about the inside of each game is kept unless the new
 * copy says it too.
 */
function keepDetail(before: Doc | undefined, fresh: Doc): Doc {
  if (!before) return fresh;
  return {
    ...fresh,
    also: fresh.also ?? before.also,
    games: fresh.games.map((game, i) => {
      const old = before.games[i];
      if (!old) return game;
      return {
        ...game,
        // A map's name that another source found outlasts the number this one gives it.
        label: numbered(game.label) && !numbered(old.label) ? old.label : game.label,
        startedAt: game.startedAt ?? old.startedAt,
        firstSide: game.firstSide ?? old.firstSide,
        clock: game.clock ?? old.clock,
        scores: game.scores ?? old.scores,
        objectives: game.objectives ?? old.objectives,
        events: game.events ?? old.events,
        rounds: game.rounds ?? old.rounds,
        lines: game.lines ?? old.lines,
        draft: game.draft ?? old.draft,
        lead: game.lead ?? old.lead,
        // The game's own record elsewhere, such as its OpenDota match (`opendota.ts`).
        ref: game.ref ?? old.ref,
        // Recordings come from lolesports and start.gg, not from the source writing the match.
        vods: game.vods ?? old.vods,
      };
    }),
  };
}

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
    const rows = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", `${scope}:`).lt("key", `${scope}:\uffff`))
      .take(8000);
    // Notes past the cap read as never written: what they stand for is fetched again.
    if (rows.length === 8000) console.warn(`digests: ${scope} holds 8000 notes or more`);
    return rows.map((r) => ({ key: r.key, hash: r.hash }));
  },
});

/** The fingerprints of one scope, by key. */
export async function readDigests(
  ctx: Pick<ActionCtx, "runQuery">,
  scope: string,
): Promise<Record<string, string>> {
  const rows = await ctx.runQuery(internal.ingest.digestList, { scope });
  return Object.fromEntries(rows.map((r) => [r.key, r.hash]));
}

/** A fingerprint of a piece of data: equal pieces have equal ones, others all but never. */
export function fingerprint(value: unknown): string {
  const text = JSON.stringify(value);
  let a = 0x811c9dc5;
  let b = 0x1b873593;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul((b << 5) ^ (b >>> 27) ^ code, 0x85ebca6b);
  }
  return `${text.length.toString(36)}.${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}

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
      const row = await ctx.db
        .query("digests")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      if (!row) await ctx.db.insert("digests", { key, hash });
      else if (row.hash !== hash) await ctx.db.patch("digests", row._id, { hash });
    }
    const fresh: string[] = [];
    for (const doc of args.competitors ?? []) {
      const row = await ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", doc.id))
        .first();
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
      const row = await ctx.db
        .query("stints")
        .withIndex("by_key", (q) => q.eq("key", doc.id))
        .first();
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
      const row = await ctx.db
        .query("matches")
        .withIndex("by_key", (q) => q.eq("key", fresh.id))
        .first();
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
      const row = await ctx.db
        .query("tournaments")
        .withIndex("by_key", (q) => q.eq("key", doc.id))
        .first();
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
 * Line-ups, written only where they say something new, with the moment they changed: the daily
 * roster job (`rosters.ts`) works out again only the teams whose line-ups changed since its last
 * run. Nothing the screens read is touched.
 */
export async function putLineups(ctx: MutationCtx, rows: Infer<typeof lineup>[]) {
  const now = Date.now();
  for (const fresh of rows) {
    const row = await ctx.db
      .query("lineups")
      .withIndex("by_key", (q) => q.eq("key", fresh.key))
      .first();
    if (!row) await ctx.db.insert("lineups", { ...fresh, at: now });
    else {
      const { _id, _creationTime, at: _at, ...held } = row;
      if (!sameShape(held, fresh)) await ctx.db.replace("lineups", _id, { ...fresh, at: now });
    }
  }
}

/**
 * A fresh look at matches that are under way or have just ended. What the store already knows
 * about where a match sits (its stage, its round, what it feeds) is kept; what is being played
 * is replaced. A match the store has never seen is left for the next full run.
 */
export const refreshMatches = internalMutation({
  args: { matches: v.array(match) },
  handler: async (ctx, args) => {
    for (const fresh of args.matches) {
      const row = await ctx.db
        .query("matches")
        .withIndex("by_key", (q) => q.eq("key", fresh.id))
        .first();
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

/** The matches being played according to the store, for one source, by the source's own id. */
export const liveKeys = internalQuery({
  args: { prefix: v.string() },
  handler: async (ctx, { prefix }) => {
    const rows = await ctx.db
      .query("matches")
      .withIndex("by_live_and_key", (q) =>
        q.eq("live", true).gte("key", prefix).lt("key", `${prefix}\uffff`),
      )
      .take(500);
    return rows.map((r) => r.key);
  },
});

const MINUTE = 60_000;

/** One match of a source being played, told by the start of its id: `ps-`, `lichess-`. */
async function underWay(ctx: MutationCtx, prefix: string) {
  return ctx.db
    .query("matches")
    .withIndex("by_live_and_key", (q) =>
      q.eq("live", true).gte("key", prefix).lt("key", `${prefix}\uffff`),
    )
    .first();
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
    const esports = await underWay(ctx, "ps-");
    // Chess of the tiers followed half-minutely; the lower tiers are looked at on their own
    // (`lichess.minor`), so a game of theirs under way does not wake the half-minutely look.
    const chess = await ctx.db
      .query("matches")
      .withIndex("by_minor_and_live_and_key", (q) =>
        q.eq("minor", undefined).eq("live", true).gte("key", "lichess-").lt("key", "lichess-￿"),
      )
      .first();
    const cup = await underWay(ctx, "nadeo-");
    // Not yet marked live, but due: scheduled to have begun within the last few hours. Only
    // matches still waiting are read, not every one that ended in those hours.
    const due = await ctx.db
      .query("matches")
      .withIndex("by_doc_status_and_at", (q) =>
        q
          .eq("doc.status", "scheduled")
          .gte("at", now - 240 * MINUTE)
          .lte("at", now + MINUTE),
      )
      .take(20);
    // A chess event whose next round is due is looked at even though the store knows of no
    // game in it yet: the pairings of a round are often out only as it begins.
    const watched = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", "watch:").lt("key", "watch:\uffff"))
      .take(200);
    const round = watched.some((row) => {
      const at = Number(row.hash);
      return at > 0 && at <= now + 30_000;
    });
    // Rocket League events made from start.gg, while one is on (`startgg.live`): every five
    // minutes while one of their matches is under way or due, or any of PandaScore's is,
    // every fifteen otherwise. Nothing is asked between its events.
    const brackets = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", "sgg-watch:").lt("key", "sgg-watch:￿"))
      .take(50);
    const bracketOn = brackets.some((row) => {
      const w = readWatch(row.hash);
      return !!w && !w.done && w.mode !== "fill" && w.from <= now && now <= w.until;
    });
    if (bracketOn) {
      const busy =
        !!esports || !!(await underWay(ctx, "sgg-")) || due.some((r) => r.key.startsWith("sgg-"));
      if (Math.floor(now / MINUTE) % (busy ? 5 : 15) === 0)
        await ctx.scheduler.runAfter(0, internal.startgg.live, {});
    }
    const panda = esports || due.some((r) => r.key.startsWith("ps-"));
    // A game withdrawn by its organiser stays "scheduled" in the past; it is due for nothing.
    const lichess =
      chess ||
      round ||
      due.some((r) => r.key.startsWith("lichess-") && !r.minor && !r.doc.withdrawn);
    for (const delay of quick ? [0, 30_000] : [0]) {
      if (panda) await ctx.scheduler.runAfter(delay, internal.pandascore.refresh, {});
      // Chess once a minute: a game's own page follows Lichess's stream move by move, and the
      // lists need only where each game stands. It halves what is asked of Lichess and Convex.
      if (lichess && delay === 0) await ctx.scheduler.runAfter(delay, internal.lichess.refresh, {});
      // After the scores, what is happening inside the League games under way.
      if (esports)
        await ctx.scheduler.runAfter(delay + 5_000, internal.lolesports.enrich, { live: true });
    }
    // A Trackmania knockout is looked at every five minutes, one request each time.
    if (cup && new Date(now).getUTCMinutes() % 5 === 0)
      await ctx.scheduler.runAfter(0, internal.nadeo.refresh, {});
    await check(ctx);
  },
});
