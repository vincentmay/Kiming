import {
  type StoredMatch,
  type WikiMatch,
  articleUrl,
  daysFit,
  plan,
  readArticle,
  searchUrl,
  titleFits,
} from "@bearing/domain/wikipedia";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { patchShown } from "./changes";
import { fingerprint, numbered, readDigests } from "./ingest";
import { match } from "./validators";

/**
 * The maps of the Counter-Strike Majors, from Wikipedia: which map each game was played on and
 * its score in rounds, which PandaScore's free plan does not give. Every match of a Major's
 * article is an `{{Esports match}}` template; see `packages/domain/src/sources/wikipedia.ts`.
 * It asks for no key.
 *
 * Every three hours, for each Major in the store that has begun: the article is found once by
 * searching for the event's name, then read again on every run while the event goes on, and
 * one last time a day after it has ended. What it says of each map is written into the matches
 * the store already has, where the two agree on who won. An article that has not changed since
 * the last run causes no write at all.
 */

const DAY = 24 * 60 * 60 * 1000;
/** Wikipedia is asked one question at a time, with a breath between. */
const BREATH = 1500;
/** Search results looked at, one article each, before an event is said to have none. */
const TRIES = 3;
const AGENT = { "User-Agent": "Kiming (non-commercial esports schedule)" };
const SCOPE = "wikipedia";
/** Who the maps are credited to on a match's page. */
const SOURCE = "Wikipedia";

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Events whose article is looked for in one run; each is a search and a page or two. */
const SEARCHES = 4;

/**
 * The Counter-Strike events worth an article: the top tier, and anything called a Major, of any
 * year. PandaScore's sync names each apart as it hands it over (`pandascore.store`), so that the
 * store's thousands of events are not read to find the few.
 */
export const events = internalQuery({
  args: {},
  returns: v.array(
    v.object({ key: v.string(), name: v.string(), start: v.string(), end: v.string() }),
  ),
  handler: async (ctx) => {
    const rows = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", "major:").lt("key", "major:￿"))
      .take(2000);
    return rows.flatMap(({ key, hash }) => {
      try {
        const { name, start, end } = JSON.parse(hash) as {
          name: string;
          start: string;
          end: string;
        };
        return [{ key: key.slice("major:".length), name, start, end }];
      } catch {
        return [];
      }
    });
  },
});

/**
 * One event's matches that have a finished game, with the names of their teams. Read by key
 * from the event's own rounds, so that only this event's matches are read.
 */
export const stored = internalQuery({
  args: { key: v.string() },
  returns: v.array(
    v.object({
      id: v.string(),
      scheduledAt: v.string(),
      status: match.fields.status,
      sides: v.array(v.object({ name: v.string(), short: v.optional(v.string()) })),
      games: v.array(
        v.object({
          label: v.string(),
          status: match.fields.status,
          winner: v.optional(v.number()),
          scores: v.optional(v.array(v.number())),
        }),
      ),
    }),
  ),
  handler: async (ctx, { key }) => {
    const event = await ctx.db
      .query("tournaments")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();
    if (!event) return [];
    const ids = new Set(event.doc.stages.flatMap((s) => s.rounds.flatMap((r) => r.matchIds)));
    const teams = new Map<string, { name: string; short?: string }>();
    const team = async (id: string | null) => {
      if (!id) return { name: "" };
      const known = teams.get(id);
      if (known) return known;
      const row = await ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", id))
        .unique();
      const found =
        row?.doc.kind === "team" ? { name: row.doc.name, short: row.doc.short } : { name: "" };
      teams.set(id, found);
      return found;
    };
    const out: StoredMatch[] = [];
    for (const id of ids) {
      const row = await ctx.db
        .query("matches")
        .withIndex("by_key", (q) => q.eq("key", id))
        .unique();
      // Only a finished game can be given its map, so a match without one is not looked at.
      if (!row || !row.doc.games.some((g) => g.status === "finished")) continue;
      const doc = row.doc;
      const sides = [];
      for (const side of doc.sides) sides.push(await team(side.competitorId));
      out.push({
        id: doc.id,
        scheduledAt: doc.scheduledAt,
        status: doc.status,
        sides,
        games: doc.games.map((g) => ({
          label: g.label,
          status: g.status,
          winner: typeof g.winner === "number" ? g.winner : undefined,
          scores: g.scores,
        })),
      });
    }
    return out;
  },
});

const numbers = v.array(v.number());

/**
 * Writes the maps into the matches. A game whose label another source has already replaced
 * with a name, or whose score is already known, keeps what it has; a game the store no longer
 * has finished with the same winner is left alone. A match is rewritten only if it changed.
 */
export const apply = internalMutation({
  args: {
    fills: v.array(
      v.object({
        id: v.string(),
        games: v.array(
          v.object({ index: v.number(), label: v.string(), scores: numbers, winner: v.number() }),
        ),
      }),
    ),
    digest: v.object({ key: v.string(), hash: v.string() }),
  },
  returns: v.null(),
  handler: async (ctx, { fills, digest }) => {
    for (const fill of fills) {
      const row = await ctx.db
        .query("matches")
        .withIndex("by_key", (q) => q.eq("key", fill.id))
        .unique();
      if (!row) continue;
      let shown = false;
      const games = row.doc.games.map((game, i) => {
        const read = fill.games.find((g) => g.index === i);
        if (!read || game.status !== "finished" || game.winner !== read.winner) return game;
        const label = numbered(game.label) ? read.label : game.label;
        const scores = game.scores ?? read.scores;
        // Whatever the page now shows of this game that the article says, it credits it for.
        if (label === read.label || JSON.stringify(scores) === JSON.stringify(read.scores))
          shown = true;
        return label === game.label && scores === game.scores ? game : { ...game, label, scores };
      });
      const also =
        shown && !row.doc.also?.includes(SOURCE) ? [...(row.doc.also ?? []), SOURCE] : row.doc.also;
      const doc = { ...row.doc, games, also };
      if (JSON.stringify(doc) !== JSON.stringify(row.doc))
        await patchShown(ctx, "matches", row, { doc });
    }
    const held = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.eq("key", digest.key))
      .unique();
    if (!held) await ctx.db.insert("digests", digest);
    else if (held.hash !== digest.hash)
      await ctx.db.patch("digests", held._id, { hash: digest.hash });
    return null;
  },
});

/** When Wikipedia was last asked, so that the next question waits its turn. */
let last = 0;

/** Wikipedia's answer as JSON; null when it did not answer, or answered with an error. */
async function ask<T>(url: string): Promise<T | null> {
  const wait = last + BREATH - Date.now();
  if (wait > 0) await pause(wait);
  const response = await fetch(url, { headers: AGENT }).catch(() => null);
  last = Date.now();
  if (!response?.ok) return null;
  const body = (await response.json().catch(() => null)) as (T & { error?: unknown }) | null;
  return body && !body.error ? body : null;
}

/** An article's wikitext; null when Wikipedia did not give it. */
async function wikitext(title: string): Promise<string | null> {
  const body = await ask<{ parse?: { wikitext?: string } }>(articleUrl(title));
  return body?.parse?.wikitext ?? null;
}

interface Event {
  key: string;
  name: string;
  start: string;
  end: string;
}

/**
 * The event's article: the first search result that is a Major of the event's year, shares a
 * word of its name, holds matches and has them on the event's days. Undefined when there is
 * none; null when Wikipedia did not answer, so that it is asked again next time.
 */
async function find(
  event: Event,
): Promise<{ title: string; text: string; read: WikiMatch[] } | undefined | null> {
  const found = await ask<{ query?: { search?: { title: string }[] } }>(searchUrl(event.name));
  if (!found) return null;
  const years = [...new Set([event.start.slice(0, 4), event.end.slice(0, 4)])];
  const titles = (found.query?.search ?? [])
    .map((r) => r.title)
    .filter((title) => years.some((year) => titleFits(title, event.name, year)))
    .slice(0, TRIES);
  for (const title of titles) {
    const text = await wikitext(title);
    if (text === null) return null;
    if (!/\{\{\s*Esports match/i.test(text)) continue;
    const read = readArticle(text);
    if (daysFit(read, event.start, event.end)) return { title, text, read };
  }
  return undefined;
}

export const sync = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const now = Date.now();
    const today = new Date(now).toISOString().slice(0, 10);
    const list: Event[] = await ctx.runQuery(internal.wikipedia.events, {});
    // What was found and handed over before, for every event at once.
    const held: Record<string, string> = await readDigests(ctx, SCOPE);
    const note = (key: string, hash: string) =>
      ctx.runMutation(internal.ingest.put, { digest: { key, hash } });

    let searched = 0;
    for (const event of list) {
      const keys = {
        title: `${SCOPE}:${event.key}:title`,
        plan: `${SCOPE}:${event.key}:plan`,
        done: `${SCOPE}:${event.key}:done`,
      };
      if (event.start > today || held[keys.done]) continue;
      // A day after its last day the event is read one last time, for the results entered late.
      const over = now > Date.parse(`${event.end}T00:00:00Z`) + 2 * DAY;

      // The article is searched for once; an event without one is searched for again a day later.
      let title = held[keys.title];
      let read: WikiMatch[] | undefined;
      const none = title?.startsWith("none:");
      if (!title || (none && now - Number(title.slice("none:".length)) > DAY)) {
        // Years of Majors wait their turn: a few articles are looked for a run.
        if (searched++ >= SEARCHES) continue;
        const found = await find(event);
        if (found === null) continue;
        title = found ? found.title : `none:${now}`;
        read = found?.read;
        await note(keys.title, title);
      }
      if (title.startsWith("none:")) {
        if (over) await note(keys.done, "none");
        continue;
      }
      if (!read) {
        const text = await wikitext(title);
        if (text === null) continue;
        read = readArticle(text);
      }

      const stored: StoredMatch[] = await ctx.runQuery(internal.wikipedia.stored, {
        key: event.key,
      });
      const { fills, disagreements } = plan(read, stored);
      for (const said of disagreements)
        console.warn(`Wikipedia "${title}" and the store disagree, nothing taken: ${said}`);
      // What would be written is the same as last time: it was written then.
      const hash = fingerprint(fills);
      if (held[keys.plan] !== hash)
        await ctx.runMutation(internal.wikipedia.apply, {
          fills,
          digest: { key: keys.plan, hash },
        });
      if (over) await note(keys.done, title);
    }
    return null;
  },
});
