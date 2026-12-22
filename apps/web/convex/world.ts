import { countryOfFederation } from "@bearing/domain/lichess";
import { searchTerms, searchText } from "@bearing/domain";
import { DAY } from "@bearing/domain/freshness";
import { SAMPLE_NOW } from "@bearing/domain/sample";
import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc as Row } from "./_generated/dataModel";
import { type QueryCtx, internalMutation, internalQuery, query } from "./_generated/server";
import {
  competitor,
  discipline,
  disciplineId,
  match,
  organization,
  ranking,
  stint,
  tournament,
} from "./validators";

/**
 * The world is read in three parts so that what changes often is small. A goal in a live match
 * re-sends the live matches only; the frame and the settled matches stay as they are.
 *
 * None of the three reads anything that changes on a timer, so a screen is sent new data only
 * when the world itself has changed. Every read has a ceiling.
 *
 * Nothing is removed once it is over: results and standings are history. What a screen reads
 * at once is the last few weeks (`since`); an older event, its players and its matches are read
 * by the page that shows them (`archive`, `detail`).
 */

/** The store can be read: it has been loaded, and is not in the middle of being reloaded. */
async function usable(ctx: QueryCtx) {
  const source = await ctx.db.query("source").first();
  return source && !source.loading ? source : null;
}

export const ready = query({
  args: {},
  returns: v.boolean(),
  handler: async (ctx) => (await usable(ctx)) !== null,
});

/** Everything but the matches: games, organisations, teams and players, events, rankings. */
export const frame = query({
  args: {
    /**
     * The first day whose events are wanted, some weeks back. Without it everything is read,
     * which is what the sample, small and whole, is.
     */
    since: v.optional(v.string()),
  },
  returns: v.object({
    /** False while the store is being loaded: there is nothing to show yet, ask again. */
    ready: v.boolean(),
    /** The games the store knows anything about (`knownGames`). */
    known: v.optional(v.array(v.string())),
    clock: v.union(v.null(), v.object({ pinned: v.string(), since: v.number() })),
    disciplines: v.array(discipline),
    organizations: v.array(organization),
    rankings: v.array(ranking),
    stints: v.array(stint),
    competitors: v.array(competitor),
    tournaments: v.array(tournament),
  }),
  handler: async (ctx, { since }) => {
    const source = await usable(ctx);
    if (!source) {
      return {
        ready: false,
        clock: null,
        disciplines: [],
        organizations: [],
        rankings: [],
        stints: [],
        competitors: [],
        tournaments: [],
      };
    }
    const whole = source.kind === "sample" || !since;
    const [disciplines, organizations, rankings] = await Promise.all([
      ctx.db.query("disciplines").take(50),
      ctx.db.query("organizations").take(2000),
      ctx.db.query("rankings").take(100),
    ]);
    // The sample is small and whole, and read whole.
    const tournaments = whole
      ? (await ctx.db.query("tournaments").take(1000)).map((row) => row.doc)
      : await recentEvents(ctx, since);
    const people = whole
      ? {
          competitors: (await ctx.db.query("competitors").take(8000)).map((row) => row.doc),
          stints: (await ctx.db.query("stints").take(8000)).map((row) => row.doc),
        }
      : await peopleOf(ctx, new Set(tournaments.flatMap((t) => t.participantIds)));
    return {
      ready: true,
      known: await knownGames(
        ctx,
        disciplines.map((d) => d.doc.id),
      ),
      // Sample data has a pinned instant that moves on from the moment it was loaded. Real data
      // lives in real time and has no clock of its own.
      clock: source.kind === "sample" ? { pinned: SAMPLE_NOW, since: source.loadedAt } : null,
      disciplines: disciplines.map((d) => d.doc),
      organizations: organizations.map((d) => d.doc),
      rankings: rankings.map((d) => d.doc),
      stints: people.stints,
      competitors: people.competitors,
      tournaments,
    };
  },
});

/** Events of the top three tiers in the window; more than any few weeks have had. */
const EVENTS = 1000;
/** Teams and players read at once: the sides of those events, and the players on the teams. */
const PEOPLE = 8000;
/** Stints of one team, as far back as the store has them: the players it has ever had. */
const TEAM_STINTS = 150;

/**
 * Events of tiers S to B that end on `since` or later, and any not yet given an end of their
 * own. Those of tiers C and D are kept in the store and read by the pages that show them.
 */
async function recentEvents(ctx: QueryCtx, since: string): Promise<Tournament[]> {
  const [ended, open] = await Promise.all([
    endedEvents(ctx, since, undefined),
    openEvents(ctx, since, undefined),
  ]);
  return [...ended, ...open];
}

/**
 * Events that end on `since` or later and before `today`; without `today`, every one that ends
 * on `since` or later.
 */
async function endedEvents(ctx: QueryCtx, since: string, today: string | undefined) {
  const rows = await ctx.db
    .query("tournaments")
    .withIndex("by_minor_and_end", (q) => {
      const from = q.eq("minor", undefined).gte("end", since);
      return today ? from.lt("end", today) : from;
    })
    .take(EVENTS);
  return rows.map((row) => row.doc);
}

/**
 * Events not given an end of their own, of the weeks read; with `today`, also those that end
 * today or later.
 */
async function openEvents(ctx: QueryCtx, since: string, today: string | undefined) {
  const [later, unsorted] = await Promise.all([
    today
      ? ctx.db
          .query("tournaments")
          .withIndex("by_minor_and_end", (q) => q.eq("minor", undefined).gte("end", today))
          .take(EVENTS)
      : [],
    ctx.db
      .query("tournaments")
      .withIndex("by_minor_and_end", (q) => q.eq("minor", undefined).eq("end", undefined))
      .take(EVENTS),
  ]);
  return [...later, ...unsorted.filter((row) => row.doc.end >= since)].map((row) => row.doc);
}

/**
 * The teams and players a screen may need at once: those who play in the events read, and the
 * players on those teams now, with their stints. Everyone else (an old team, a player who has
 * left, an event long over) is read by the page that shows them (`archive`), or found by name
 * (`search`). `others` are read as they are, a team without its players.
 */
export async function peopleOf(
  ctx: QueryCtx,
  keys: Iterable<string>,
  others: Iterable<string> = [],
) {
  const competitors: Competitor[] = [];
  const stints: Stint[] = [];
  const had = new Set<string>();
  const read = async (key: string) => {
    if (had.has(key) || had.size >= PEOPLE) return;
    had.add(key);
    const row = await ctx.db
      .query("competitors")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first();
    if (row) competitors.push(row.doc);
  };
  for (const key of keys) await read(key);
  // A chess player has no team; every other side is a team, with its players.
  const teams = competitors.filter((c) => c.kind === "team").map((c) => c.id);
  for (const teamId of teams) {
    const rows = await ctx.db
      .query("stints")
      .withIndex("by_doc_teamId", (q) => q.eq("doc.teamId", teamId))
      .take(TEAM_STINTS);
    for (const row of rows) {
      // A stint that is over belongs to the page of the player or the team.
      if (row.doc.to) continue;
      stints.push(row.doc);
      await read(row.doc.playerId);
    }
  }
  for (const key of others) await read(key);
  if (had.size >= PEOPLE)
    console.warn(`The frame reached its ceiling of ${PEOPLE} teams and players.`);
  return { competitors, stints };
}

// ---- The snapshot's parts ----
//
// The snapshot the edge keeps (`edge.ts`, `functions/data/world.json.ts`) is put together from
// these parts. The store keeps the answer of each and works one out afresh only when something
// it read has changed, so the parts are cut along the lines where things change: what hardly
// ever does (games, organisations, rankings; events that are over; the people) apart from what
// does (events under way). Being internal, only the snapshot asks for them.

const people = v.object({ competitors: v.array(competitor), stints: v.array(stint) });

/**
 * The games the store knows anything about: one team or player of a game is enough. A game whose
 * season is over has no event in the weeks the screens read, yet its teams, history and search
 * results are there, so it is still offered; a game with no source at all is not.
 */
async function knownGames(ctx: QueryCtx, ids: Infer<typeof disciplineId>[]): Promise<string[]> {
  const out: string[] = [];
  for (const id of ids) {
    const one = await ctx.db
      .query("competitors")
      .withIndex("by_doc_discipline", (q) => q.eq("doc.discipline", id))
      .first();
    if (one) out.push(id);
  }
  return out;
}

/** Whether the store can be read, which data it holds, and the small tables read whole. */
export const frameBase = internalQuery({
  args: {},
  returns: v.union(
    v.null(),
    v.object({
      sample: v.union(v.null(), v.object({ loadedAt: v.number() })),
      disciplines: v.array(discipline),
      known: v.array(v.string()),
      organizations: v.array(organization),
      rankings: v.array(ranking),
    }),
  ),
  handler: async (ctx) => {
    const source = await usable(ctx);
    if (!source) return null;
    const [disciplines, organizations, rankings] = await Promise.all([
      ctx.db.query("disciplines").take(50),
      ctx.db.query("organizations").take(2000),
      ctx.db.query("rankings").take(100),
    ]);
    return {
      sample: source.kind === "sample" ? { loadedAt: source.loadedAt } : null,
      disciplines: disciplines.map((d) => d.doc),
      known: await knownGames(
        ctx,
        disciplines.map((d) => d.doc.id),
      ),
      organizations: organizations.map((d) => d.doc),
      rankings: rankings.map((d) => d.doc),
    };
  },
});

/**
 * Events of tiers S to B of the weeks read: those over before `today` (`open: false`), which
 * hardly change, or those that end today or later or have no end yet (`open: true`), which do.
 */
export const frameEvents = internalQuery({
  args: { since: v.string(), today: v.string(), open: v.boolean() },
  returns: v.array(tournament),
  handler: async (ctx, { since, today, open }) => {
    if (!(await usable(ctx))) return [];
    return open ? await openEvents(ctx, since, today) : await endedEvents(ctx, since, today);
  },
});

/**
 * The teams and players of the events read, one share of them (see `edge.ts`): each by its
 * key, the players on the teams now, and their stints. Asked with the same keys, the store
 * answers from what it kept for as long as none of these people has changed.
 */
export const framePeople = internalQuery({
  args: { keys: v.array(v.string()) },
  returns: people,
  handler: async (ctx, { keys }) => {
    if (!(await usable(ctx))) return { competitors: [], stints: [] };
    return await peopleOf(ctx, keys);
  },
});

/** Matches of tiers S to B that are over or have not begun, due in a span of time. */
export const matchSpan = internalQuery({
  args: { from: v.number(), to: v.optional(v.number()) },
  returns: v.array(match),
  handler: async (ctx, { from, to }) => {
    if (!(await usable(ctx))) return [];
    const rows = await ctx.db
      .query("matches")
      .withIndex("by_minor_and_live_and_at", (q) => {
        const after = q.eq("minor", undefined).eq("live", false).gte("at", from);
        return to === undefined ? after : after.lt("at", to);
      })
      .take(SPAN);
    return rows.map((r) => light(r.doc));
  },
});

/**
 * Matches of one span at most: more than any week has had. The busiest so far, in December 2026,
 * had 3,750, nearly all of them games of chess opens.
 */
const SPAN = 6000;

type Tournament = Infer<typeof tournament>;
type Competitor = Infer<typeof competitor>;
type Stint = Infer<typeof stint>;

/** Teams of one organisation; more than any organisation fields. */
const ORG_TEAMS = 40;
/** Stints of one player: every team they have played for. */
const PLAYER_STINTS = 60;

/**
 * Events from before the weeks a screen reads at once, with their players; teams or players no
 * recent event has, with their stints, a team's players now and a player's team now; and the
 * teams of organisations. Asked for by the page that shows one of them, and for what the viewer
 * follows.
 */
export const archive = query({
  args: {
    tournaments: v.array(v.string()),
    competitors: v.array(v.string()),
    organizations: v.optional(v.array(v.string())),
  },
  returns: v.object({
    tournaments: v.array(tournament),
    competitors: v.array(competitor),
    stints: v.optional(v.array(stint)),
  }),
  handler: async (ctx, args) => {
    if (!(await usable(ctx))) return { tournaments: [], competitors: [], stints: [] };
    const tournaments: Tournament[] = [];
    for (const key of args.tournaments.slice(0, 20)) {
      const row = await ctx.db
        .query("tournaments")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      if (row) tournaments.push(row.doc);
    }
    const competitors: Competitor[] = [];
    const had = new Set<string>();
    const read = async (key: string) => {
      if (had.has(key) || had.size >= 1200) return null;
      had.add(key);
      const row = await ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      if (row) competitors.push(row.doc);
      return row?.doc ?? null;
    };
    const stints = new Map<string, Stint>();
    for (const key of args.competitors.slice(0, 200)) {
      const doc = await read(key);
      if (doc?.kind === "team") {
        const rows = await ctx.db
          .query("stints")
          .withIndex("by_doc_teamId", (q) => q.eq("doc.teamId", key))
          .take(TEAM_STINTS);
        for (const row of rows) {
          stints.set(row.key, row.doc);
          if (!row.doc.to) await read(row.doc.playerId);
        }
      } else if (doc?.kind === "player") {
        const rows = await ctx.db
          .query("stints")
          .withIndex("by_doc_playerId", (q) => q.eq("doc.playerId", key))
          .take(PLAYER_STINTS);
        for (const row of rows) {
          stints.set(row.key, row.doc);
          if (!row.doc.to) await read(row.doc.teamId);
        }
      }
    }
    for (const org of (args.organizations ?? []).slice(0, 50)) {
      const rows = await ctx.db
        .query("competitors")
        .withIndex("by_doc_orgId", (q) => q.eq("doc.orgId", org))
        .take(ORG_TEAMS);
      for (const row of rows)
        if (!had.has(row.key)) {
          had.add(row.key);
          competitors.push(row.doc);
        }
    }
    for (const key of tournaments.flatMap((t) => t.participantIds)) await read(key);
    return { tournaments, competitors, stints: [...stints.values()] };
  },
});

/** What one search returns at most, of each kind. */
const FOUND = 8;

/**
 * A chess player the search knows from the archive alone, or from Wikidata, as the screens know
 * players: with the picture of them Commons has, where there is one.
 */
export function archivePlayer(
  key: string,
  chess: NonNullable<Row<"finds">["chess"]>,
  person?: Row<"finds">["person"],
): Infer<typeof competitor> {
  return {
    kind: "player",
    id: key,
    discipline: "chess",
    handle: chess.handle,
    name: chess.name,
    country: countryOfFederation(chess.country),
    ...(chess.title && { title: chess.title }),
    ...(person?.image && { image: person.image }),
    ...(person?.image && person.credit && { imageCredit: person.credit }),
  };
}

/** A competitor without a picture of their own, given the one Wikidata knows of them. */
function pictured(
  doc: Infer<typeof competitor>,
  person: Row<"finds">["person"],
): Infer<typeof competitor> {
  if (doc.kind !== "player" || doc.image || !person?.image) return doc;
  return { ...doc, image: person.image, ...(person.credit && { imageCredit: person.credit }) };
}

/**
 * Teams, players and events by name, for the search: the ones no screen has at hand (a team of
 * an earlier year, an event long over) are found here. Whole words, the last one as typed so
 * far: "fnat" finds Fnatic.
 *
 * Teams and players are found by the words Kiming writes for them (`terms`, `searchTerms`):
 * accents and case folded on both sides ("liem" finds Lê Quang Liêm), a handle split where its
 * case changes or punctuation joins it, and every ending of a handle's words, so that the
 * middle of a handle is found too ("olive" finds EvenOliveTM, "massa" finds MASSA_). Convex
 * itself has no fuzzy matching: a word typed wrong finds nothing. Rows not yet given their words
 * are still found by name and handle as before.
 *
 * A chess player of note is also found by the other names they go by ("bobby fischer",
 * "michail tal"); `people` hands those names and how well known each is to the screen, which
 * ranks what it was given by them.
 */
export const search = query({
  args: { text: v.string() },
  returns: v.object({
    competitors: v.array(competitor),
    tournaments: v.array(tournament),
    people: v.optional(
      v.array(
        v.object({
          id: v.string(),
          aka: v.array(v.string()),
          fame: v.number(),
          born: v.optional(v.number()),
          died: v.optional(v.number()),
        }),
      ),
    ),
  }),
  handler: async (ctx, { text }) => {
    const words = text.trim().slice(0, 80);
    if (words.length < 2 || !(await usable(ctx))) return { competitors: [], tournaments: [] };
    const folded = searchText(words);
    // People of note first, in their own index, asked by all the typed words and by each word
    // of three letters or more alone: the index ranks a short row with one of the words above a
    // long one with all of them, and the best known have the most names ("robert james
    // fischer" found every Robert before Fischer, and Fischer by "fischer" alone).
    const asks = folded
      ? [folded, ...new Set(folded.split(" ").filter((w) => w.length >= 3))].slice(0, 5)
      : [];
    const [namedLists, terms0, names, handles, events] = await Promise.all([
      Promise.all(
        [...new Set(asks)].map((ask) =>
          ctx.db
            .query("finds")
            .withSearchIndex("search_named", (q) => q.search("named", ask))
            .take(FOUND),
        ),
      ),
      folded
        ? ctx.db
            .query("finds")
            .withSearchIndex("search_terms", (q) => q.search("terms", folded))
            .take(FOUND)
        : [],
      ctx.db
        .query("competitors")
        .withSearchIndex("search_doc_name", (q) => q.search("doc.name", words))
        .take(FOUND),
      ctx.db
        .query("competitors")
        .withSearchIndex("search_doc_handle", (q) => q.search("doc.handle", words))
        .take(FOUND),
      ctx.db
        .query("tournaments")
        .withSearchIndex("search_doc_name", (q) => q.search("doc.name", words))
        .take(FOUND),
    ]);
    const seen = new Set<string>();
    const terms = [];
    const people = [];
    // The people found, those with more of the typed words among their names first, then the
    // better known; only the first few are read further.
    const typed = folded.split(" ");
    const once = new Set<string>();
    const named = namedLists.flat().filter((f) => !once.has(f.key) && once.add(f.key));
    const hits = (f: (typeof named)[number]) => {
      const own = new Set((f.named ?? "").split(" "));
      return typed.filter((w, i) =>
        i === typed.length - 1 ? [...own].some((o) => o.startsWith(w)) : own.has(w),
      ).length;
    };
    const people0 = named
      .map((f) => ({ f, hits: hits(f), fame: f.person?.fame ?? 0 }))
      .sort((a, b) => b.hits - a.hits || b.fame - a.fame)
      .slice(0, FOUND)
      .map((x) => x.f);
    const keys = new Set<string>();
    const finds = [...people0, ...terms0].filter((f) => !keys.has(f.key) && keys.add(f.key));
    for (const find of finds) {
      const row = await ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", find.key))
        .first();
      if (row) terms.push({ key: row.key, doc: pictured(row.doc, find.person) });
      // A chess player of the archive or of Wikidata alone: their page reads the files.
      else if (find.chess)
        terms.push({ key: find.key, doc: archivePlayer(find.key, find.chess, find.person) });
      if (find.person)
        people.push({
          id: find.key,
          aka: find.person.aka,
          fame: find.person.fame,
          ...(find.person.born && { born: find.person.born }),
          ...(find.person.died && { died: find.person.died }),
        });
    }
    const competitors = [...terms, ...handles, ...names].flatMap((row) => {
      if (seen.has(row.key)) return [];
      seen.add(row.key);
      return [row.doc];
    });
    return {
      competitors: competitors.slice(0, 2 * FOUND),
      tournaments: events.map((row) => row.doc),
      ...(people.length && { people }),
    };
  },
});

/** Rows given their search words in one run of `fillTerms`. */
const FILL = 200;

/**
 * Gives every team and player the words it is found by (`finds`), a page at a time, each page
 * booking the next; words already right are not written again. Once, after the deploy that adds
 * them; teams and players written since are given theirs as they are written. It reads the
 * competitors table once through, and writes only the small `finds` rows, which no screen
 * reads whole.
 *
 *     npx convex run world:fillTerms --prod
 */
export const fillTerms = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  returns: v.object({ written: v.number(), done: v.boolean() }),
  handler: async (ctx, { cursor }) => {
    const page = await ctx.db
      .query("competitors")
      .paginate({ numItems: FILL, cursor: cursor ?? null });
    let written = 0;
    for (const row of page.page) {
      const find = await ctx.db
        .query("finds")
        .withIndex("by_key", (q) => q.eq("key", row.key))
        .first();
      const terms = searchTerms(row.doc, find?.person?.aka);
      if (find?.terms === terms) continue;
      if (!find) await ctx.db.insert("finds", { key: row.key, terms });
      else await ctx.db.patch("finds", find._id, { terms });
      written++;
    }
    if (!page.isDone)
      await ctx.scheduler.runAfter(0, internal.world.fillTerms, { cursor: page.continueCursor });
    return { written, done: page.isDone };
  },
});

/**
 * Matches that are over or have not begun, from `since` on. The screen passes the start of a
 * day some weeks back, so the window is the same for everyone and only moves once a day.
 * Matches of events of tiers C and D are left out, as their events are (`frame`).
 */
export const settled = query({
  args: { since: v.number() },
  returns: v.array(match),
  handler: async (ctx, { since }) => {
    if (!(await usable(ctx))) return [];
    const rows = await ctx.db
      .query("matches")
      .withIndex("by_minor_and_live_and_at", (q) =>
        q.eq("minor", undefined).eq("live", false).gte("at", since),
      )
      .take(4000);
    return rows.map((r) => light(r.doc));
  },
});

type Doc = Infer<typeof match>;

/**
 * A match as a list needs it: who, when, the score of every game. What happened inside a game
 * (rounds, the players' lines, the draft, the moves) is most of a match's weight and is wanted
 * by one page at a time, so it is left out here and asked for with `detail`.
 */
const INSIDE = [
  "rounds",
  "lines",
  "events",
  "draft",
  "lead",
  "moves",
  "evals",
  "clocks",
  "objectives",
  "vods",
] as const;

export function light(doc: Doc): Doc {
  // Every broadcast of a match is for its own page; a list offers the main one, `stream`.
  const slim = { ...doc };
  delete slim.streams;
  return {
    ...slim,
    games: doc.games.map((game) => {
      const rest = { ...game };
      for (const part of INSIDE) delete rest[part];
      return rest;
    }),
  };
}

/** How long a game of chess that is over keeps its last position and its board's broadcast. */
const BOARD_KEPT = 2 * DAY;

/**
 * A game of chess that ended days ago without its last position and its board's own broadcast:
 * thousands of boards a month, most of the snapshot's weight, and wanted only by the page of the
 * game, which reads the whole match (`detail`). A list shows such a game by its result and
 * opening; the event's broadcast is still on its newer boards. The same all day, like the rest
 * of what the snapshot says.
 */
export function boardless(doc: Doc, now: number): Doc {
  if (!doc.id.startsWith("lichess-") || doc.status !== "finished") return doc;
  const today = Math.floor(now / DAY) * DAY;
  if (!(Date.parse(doc.scheduledAt) < today - BOARD_KEPT)) return doc;
  const { stream: _, ...rest } = doc;
  return { ...rest, games: doc.games.map(({ chess: __, ...game }) => game) };
}

/** How many matches one `listed` read returns at most. */
export const LISTED = 500;

/**
 * Matches by name, as a list needs them (`light`): the matches of an event from before the
 * weeks the screens read at once, or of a lower tier, which those screens leave out. A chess
 * open has hundreds of games; the page asks for them a few hundred at a time.
 */
export const listed = query({
  args: { ids: v.array(v.string()) },
  returns: v.array(match),
  handler: async (ctx, { ids }) => {
    if (!(await usable(ctx))) return [];
    const out: Doc[] = [];
    for (const id of ids.slice(0, LISTED)) {
      const row = await ctx.db
        .query("matches")
        .withIndex("by_key", (q) => q.eq("key", id))
        .first();
      if (row) out.push(light(row.doc));
    }
    return out;
  },
});

/** Where a game of chess has its moves (`records`): by its name on Lichess, as in its match's
 * id, or in the name of the game where the match has several. */
export function recordKey(match: string, game: { ref?: string }): string {
  return game.ref ? `lichess-${game.ref.split("/").at(-1)}` : match;
}

/** Matches whole, with everything known of the inside of their games. At most two hundred at once. */
export const detail = query({
  args: { ids: v.array(v.string()) },
  returns: v.array(match),
  handler: async (ctx, { ids }) => {
    if (!(await usable(ctx))) return [];
    const out: Doc[] = [];
    for (const id of ids.slice(0, 200)) {
      const row = await ctx.db
        .query("matches")
        .withIndex("by_key", (q) => q.eq("key", id))
        .first();
      if (!row) continue;
      // A game of chess keeps its moves apart; a page that asks for the match whole has them put
      // back.
      const games = [];
      for (const game of row.doc.games) {
        const apart = id.startsWith("lichess-") && game.status === "finished" && !game.moves;
        const record = apart
          ? await ctx.db
              .query("records")
              .withIndex("by_key", (q) => q.eq("key", recordKey(id, game)))
              .first()
          : null;
        games.push(
          record
            ? { ...game, moves: record.moves, evals: record.evals, clocks: record.clocks }
            : game,
        );
      }
      out.push({ ...row.doc, games });
    }
    return out;
  },
});

/** Matches being played right now. */
export const live = query({
  args: {},
  returns: v.array(match),
  handler: async (ctx) => {
    if (!(await usable(ctx))) return [];
    const rows = await ctx.db
      .query("matches")
      .withIndex("by_minor_and_live_and_at", (q) => q.eq("minor", undefined).eq("live", true))
      .take(500);
    // The moves of a game of chess are for the page that shows it, which asks for them and
    // listens to the game being played; every other screen is spared them. So is every
    // broadcast but the main one (`stream`), which is sent again with every point scored.
    return rows.map(({ doc: { streams: _streams, ...doc } }) => ({
      ...doc,
      games: doc.games.map(
        ({ moves: _moves, evals: _evals, clocks: _clocks, vods: _vods, ...game }) => game,
      ),
    }));
  },
});

/**
 * Matches around now that are not being played: those due within the next half hour, and those
 * that began in the last hours and are over. Read live beside `live`, so that a match that ends,
 * or is moved just before it begins, is shown as it is at once and not when the next snapshot
 * comes (see `recentWindow` in the domain's `freshness.ts`, which sets the window).
 *
 * Apart from `live`, which changes with every point scored: this changes only when one of these
 * few matches does. The window is passed in, as a query does not read the clock.
 */
export const recent = query({
  args: { from: v.number(), to: v.number() },
  returns: v.array(match),
  handler: async (ctx, { from, to }) => {
    if (!(await usable(ctx))) return [];
    // A window wider than a day is not what this is for.
    const start = Math.max(from, to - 24 * 60 * 60 * 1000);
    const rows = await ctx.db
      .query("matches")
      .withIndex("by_minor_and_live_and_at", (q) =>
        q.eq("minor", undefined).eq("live", false).gte("at", start).lt("at", to),
      )
      .take(500);
    return rows.map((r) => light(r.doc));
  },
});
