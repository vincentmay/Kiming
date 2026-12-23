import { v } from "convex/values";
import type { Match } from "@bearing/domain";
import { DAY } from "@bearing/domain/days";
import {
  competitionOf,
  DIVISION,
  isUnnamed,
  type NadeoMatchResults,
  type NadeoRound,
  updateKnockout,
} from "@bearing/domain/nadeo";
import { api, internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { plain } from "./lib/compare";
import { digestOf, digestsUnder, dropDigest, fingerprint, setDigest } from "./lib/digests";
import { rowOf } from "./lib/rows";
import { patchShown } from "./lib/store/changes";
import { noteOf, notesOf, readListed } from "./lib/trackmania/cups";
import {
  begin,
  credentials,
  finish,
  get,
  listed,
  MEET,
  MOST,
  PLATFORMS,
  Refused,
  type Run,
  SESSION,
} from "./lib/trackmania/nadeo";
import { countries, readPros } from "./lib/trackmania/pros";

/**
 * Trackmania's official cups, from Nadeo's web services: Cup of the Day, Cup of the Week and the
 * Elite Cup. Kiming signs in with its own service account (`NADEO_LOGIN`, `NADEO_PASSWORD`);
 * without it nothing here does anything.
 *
 * Once an hour (`sync`), at twenty past, the latest cups are listed. A cup is read when its
 * Division 1 has begun: the round, the division and the track once, then its results and the
 * qualifier's 64 fastest. The evening Cup of the Day and the weekly cups are read as their
 * knockout begins, and looked at again every five minutes while it is raced (`refresh`, from
 * `ingest.tick`); the night and morning Cups of the Day are read once, after they end. A cup is
 * left alone once its Division 1 is over and read.
 *
 * Nadeo asks for less than two requests a second in short bursts; Kiming asks one at a time, a
 * second apart. What a cup needs is kept in `digests` (`nadeo:cup:<competition>`), and so is
 * the session, so that it is refreshed and not signed in again every hour.
 *
 * Requests a day, about: 48 lists (two an hour), 7 for each evening or weekly cup and up to 24
 * looks while its knockout runs, 5 for each of the other two Cups of the Day, one refresh of the
 * session an hour: some 110, never more than one a second.
 */

/** The session kept in the store, read once per process. */
export const session = internalQuery({
  args: {},
  returns: v.union(v.string(), v.null()),
  handler: async (ctx) => {
    return (await digestOf(ctx, SESSION)) ?? null;
  },
});

/**
 * The notes of one kind (`nadeo:cup`, `nadeo:pro`, `nadeo:back`), as a list: all of Nadeo's
 * notes together (a country look-up for every driver among them) are more than the 1,024 fields
 * an answer may have as an object, which stopped every Nadeo job on 2026-12-07.
 */
export const notes = internalQuery({
  args: { kind: v.string() },
  returns: v.array(v.object({ key: v.string(), hash: v.string() })),
  handler: async (ctx, { kind }) => {
    const rows = await digestsUnder(ctx, `nadeo:${kind}:`, 4000);
    return rows.map((r) => ({ key: r.key, hash: r.hash }));
  },
});

/** The names the store already has for these drivers, where they are real names. */
export const named = internalQuery({
  args: { keys: v.array(v.string()) },
  returns: v.record(v.string(), v.string()),
  handler: async (ctx, { keys }) => {
    const out: Record<string, string> = {};
    for (const key of keys.slice(0, 2 * DIVISION)) {
      const row = await rowOf(ctx, "competitors", key);
      if (row?.doc.kind === "player" && !isUnnamed(row.doc.handle))
        out[key.replace(/^nadeo-/, "")] = row.doc.handle;
    }
    return out;
  },
});

/**
 * The professional events of trackmania.io's list, further back than the hourly run reaches,
 * by hand:
 *
 *     npx convex run nadeo:pros '{"days":365}'
 */
export const pros = internalAction({
  args: { days: v.optional(v.number()) },
  returns: v.object({ read: v.number(), requests: v.number() }),
  handler: async (ctx, { days }): Promise<{ read: number; requests: number }> => {
    const account = credentials();
    if (!account || !(await ctx.runQuery(internal.ingest.enabled, {})))
      return { read: 0, requests: 0 };
    const notes = await notesOf(ctx, "pro");
    const run = await begin(ctx, account.login, account.password);
    let read = 0;
    try {
      read = await readPros(ctx, run, notes, {
        back: Math.max(1, Math.min(730, days ?? 60)) * DAY,
        most: 200,
      });
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      console.warn(`Nadeo turned Kiming away (${e.message}).`);
    } finally {
      await finish(ctx, run, "professional events");
    }
    return { read, requests: run.requests };
  },
});

// ---- Drivers' countries ----

/** Drivers looked up on trackmania.io in one run at most. */
const COUNTRIES_PER_RUN = 20;

/** Where the look for drivers without a country has got to, by when they came into the store. */
const COUNTRY_CURSOR = "nadeo-country-cursor";

/**
 * Drivers whose country is not known, not yet looked up on trackmania.io (`nadeo:tmio:<id>`):
 * Nadeo's results carry a zone only now and then. The drivers are read in the order they came
 * into the store, from where the last run stopped, so that a run reads only the new ones.
 */
export const countryless = internalQuery({
  args: {},
  returns: v.object({ keys: v.array(v.string()), cursor: v.number() }),
  handler: async (ctx) => {
    const from = Number((await digestOf(ctx, COUNTRY_CURSOR)) ?? 0) || 0;
    const rows = await ctx.db
      .query("competitors")
      .withIndex("by_doc_discipline", (q) =>
        q.eq("doc.discipline", "trackmania").gt("_creationTime", from),
      )
      .take(200);
    const keys: string[] = [];
    let cursor = from;
    for (const row of rows) {
      if (row.doc.kind === "player" && !row.doc.country) {
        if (keys.length >= COUNTRIES_PER_RUN) break;
        const asked = await rowOf(ctx, "digests", `nadeo:tmio:${row.key}`);
        if (!asked) keys.push(row.key);
      }
      cursor = row._creationTime;
    }
    return { keys, cursor };
  },
});

/** A driver's country as trackmania.io gives it, and that they were looked up. */
export const setCountry = internalMutation({
  args: { key: v.string(), country: v.optional(v.string()), cursor: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { key, country, cursor }) => {
    if (cursor !== undefined) {
      await setDigest(ctx, COUNTRY_CURSOR, String(cursor));
    }
    if (!key) return null;
    const note = `nadeo:tmio:${key}`;
    const asked = await rowOf(ctx, "digests", note);
    if (!asked) await ctx.db.insert("digests", { key: note, hash: country ?? "none" });
    if (!country) return null;
    const row = await rowOf(ctx, "competitors", key);
    if (row?.doc.kind !== "player" || row.doc.country) return null;
    await patchShown(ctx, "competitors", row, { doc: { ...row.doc, country } });
    return null;
  },
});

/** Once an hour: the latest Cups of the Day and of the Week, each read as described above. */
export const sync = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const account = credentials();
    if (!account) return null;
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const run = await begin(ctx, account.login, account.password);
    const notes = await notesOf(ctx, "cup", "pro");
    const budget = { left: MOST };
    try {
      // Six Cups of the Day are the last two days; two Cups of the Week the last two weeks.
      for (const [type, length] of [
        ["cotd", 6],
        ["cotw", 2],
      ] as const) {
        const listing = await listed(run, type, length * PLATFORMS);
        if (listing) await readListed(ctx, run, type, listing.cups, notes, budget);
      }
      // Then the professionals' online events, and a few drivers' countries.
      await readPros(ctx, run, notes);
      await countries(ctx);
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      console.warn(`Nadeo turned Kiming away (${e.message}); the next run tries again.`);
    } finally {
      await finish(ctx, run, "sync");
    }
    return null;
  },
});

/**
 * Every five minutes while a Division 1 is raced (`ingest.tick`): one request for its results,
 * written only where the order has changed. Once it is over the whole cup is read again.
 */
export const refresh = internalAction({
  /** The knockouts the store has as under way: `ingest.tick` has just read them. */
  args: { live: v.array(v.string()) },
  returns: v.null(),
  handler: async (ctx, { live }) => {
    const account = credentials();
    if (!account) return null;
    const keys = live.filter((k) => competitionOf(k) !== undefined && k.endsWith("-d1"));
    if (!keys.length) return null;
    const notes = await notesOf(ctx, "cup");
    const stored: Match[] = await ctx.runQuery(api.world.detail, { ids: keys });
    const run = await begin(ctx, account.login, account.password);
    let ended = false;
    try {
      for (const match of stored) {
        const note = noteOf(notes[`nadeo:cup:${competitionOf(match.id)}`]);
        if (!note.div1 || !note.end) continue;
        const division = await get<NadeoMatchResults>(
          run,
          `${MEET}/api/matches/${note.div1}/results?length=${DIVISION}&offset=0`,
        );
        if (!division) continue;
        const fresh = updateKnockout(match, division, Date.now(), note.end);
        if (fingerprint(fresh) !== fingerprint(match))
          await ctx.runMutation(internal.ingest.refreshMatches, { matches: [plain(fresh)] });
        if (fresh.status === "finished") ended = true;
      }
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      console.warn(`Nadeo turned Kiming away (${e.message}); the next look tries again.`);
    } finally {
      await finish(ctx, run, "live look");
    }
    // The places, the qualifier and the event's end: the whole cup once more.
    if (ended) await ctx.scheduler.runAfter(0, internal.nadeo.sync, {});
    return null;
  },
});

/**
 * Older cups, by hand, a few at a time from where the last call stopped: reads up to `cups`
 * cups that are over, one request a second.
 *
 *     npx convex run nadeo:backfill '{"type":"cotd","cups":10}'
 */
export const backfill = internalAction({
  args: {
    type: v.union(v.literal("cotd"), v.literal("cotw")),
    cups: v.optional(v.number()),
  },
  returns: v.object({ read: v.number(), offset: v.number(), requests: v.number() }),
  handler: async (ctx, args): Promise<{ read: number; offset: number; requests: number }> => {
    const account = credentials();
    if (!account || !(await ctx.runQuery(internal.ingest.enabled, {})))
      return { read: 0, offset: 0, requests: 0 };
    const wanted = Math.max(1, Math.min(20, Math.floor(args.cups ?? 5)));
    const notes = await notesOf(ctx, "cup", "back");
    const mark = `nadeo:back:${args.type}`;
    let offset = Number(notes[mark] ?? 0) || 0;
    const run = await begin(ctx, account.login, account.password);
    const budget = { left: wanted };
    try {
      while (budget.left > 0) {
        const listing = await listed(run, args.type, 6 * PLATFORMS, offset);
        // The end of the list; a page holding only platform copies is not.
        if (!listing?.all) break;
        await readListed(ctx, run, args.type, listing.cups, notes, budget);
        if (budget.left > 0) offset += 6 * PLATFORMS;
      }
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      console.warn(`Nadeo turned Kiming away (${e.message}).`);
    } finally {
      await ctx.runMutation(internal.ingest.put, { digest: { key: mark, hash: String(offset) } });
      await finish(ctx, run, "backfill");
    }
    return { read: wanted - budget.left, offset, requests: run.requests };
  },
});

/**
 * A look that writes nothing, to see that the account works: signs in, lists the latest Cup of
 * the Day and its rounds. Three requests.
 *
 *     npx convex run nadeo:probe --prod
 */
export const probe = internalAction({
  args: {},
  returns: v.any(),
  handler: async () => {
    const account = credentials();
    if (!account) return { ok: false, why: "NADEO_LOGIN or NADEO_PASSWORD is not set." };
    const run: Run = { ...account, requests: 0, last: 0, once: true };
    try {
      // The newest cups listed are platform copies; the crossplay ones follow them.
      const cups = (await listed(run, "cotd", 3 * PLATFORMS))?.cups;
      const cup = cups?.[0];
      const rounds = cup
        ? await get<NadeoRound[]>(run, `${MEET}/api/competitions/${cup.competition.id}/rounds`)
        : null;
      return {
        ok: !!cups,
        requests: run.requests,
        session: run.session ? { until: new Date(run.session.accessUntil).toISOString() } : null,
        cup: cup
          ? {
              id: cup.competition.id,
              name: cup.competition.name,
              edition: cup.edition,
              partition: cup.competition.partition ?? null,
              players: cup.competition.nbPlayers ?? null,
              start: new Date(cup.competition.startDate * 1000).toISOString(),
              end: new Date(cup.competition.endDate * 1000).toISOString(),
            }
          : null,
        rounds: (rounds ?? []).map((r) => ({
          id: r.id,
          name: r.name,
          matches: r.nbMatches ?? null,
          qualifier: r.qualifierChallengeId ?? null,
        })),
      };
    } catch (e) {
      return { ok: false, requests: run.requests, why: String(e) };
    }
  },
});

/** Forget what was noted of one cup, so that the next run reads it whole again. */
export const forget = internalMutation({
  args: { competition: v.number() },
  returns: v.null(),
  handler: async (ctx, { competition }) => {
    await dropDigest(ctx, `nadeo:cup:${competition}`);
    return null;
  },
});
