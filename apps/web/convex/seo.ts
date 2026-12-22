// A page written out for whatever reads it without running the app: a search engine, a
// preview, a reader with scripts off (`@bearing/domain/seo`). The site asks here for the page at
// an address (`functions/_middleware.ts`, through /seo in `http.ts`) and keeps the answer at
// Cloudflare's edge; and for the sitemaps, the lists of every address there is.
//
// What this costs the store:
// - One page and its preview are one query (`page`): a handful of rows read by their keys, the
//   thing itself, who is in it and what it belongs to, each read once for both. The edge keeps
//   the answer, for every location together, for minutes to two weeks (`SeoPage.keep`,
//   `PAGE_KEPT`), so a page is worked out again only when a reader comes after that time.
// - The matches still to come, on a team's or a player's page, are one small row kept for all of
//   them (`upcoming`), written anew every other hour at most and only while pages are asked for.
//   The front page and the schedule read the parts of the world's snapshot that the store keeps
//   anyway (`seoHttp.ts`).
// - A page is written with the site's own address in it (`SITE`), whichever host asked: the
//   store then keeps one answer for a page, and nobody can have it worked out again by asking
//   under another name.
// - The sitemaps are lists of ids kept in `sitemaps`, filled once a day from the rows that are
//   new since the day before (`index`). Reading a sitemap reads one of those lists and never the
//   tables themselves. The first filling reads every table once; it is spread over days, a
//   set number of steps a day (`STEPS_A_RUN`).
import {
  type Competitor,
  type Discipline,
  type Match,
  type Organization,
  type Player,
  type Team,
} from "@bearing/domain";
import { SAMPLE_NOW } from "@bearing/domain/sample";
import { seasonById } from "@bearing/domain/seasons";
import {
  SITE,
  type SeoPage,
  eventPage,
  matchPage,
  nameOfCompetitor,
  orgPage,
  playerPage,
  rankingPage,
  rankingsPage,
  seasonPage,
  teamPage,
} from "@bearing/domain/seo";
import type { IndexRange, IndexRangeBuilder, NamedIndex, NamedTableInfo } from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { DataModel, Doc } from "./_generated/dataModel";
import {
  type MutationCtx,
  type QueryCtx,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { stored } from "./meetings";
import { drawnKind, pictureOf } from "./share";
import { Reader, type ShareCard, cardOf, matchesAhead } from "./shareCard";
import { disciplineId, match as matchDoc } from "./validators";

/**
 * What is known of a page: the page; that the store has no such thing; that it has none, but the
 * app puts such a page together itself; or that the store cannot be read just now, which says
 * nothing about the page.
 */
type Answer =
  | { state: "loading" }
  | { state: "missing" }
  | { state: "app" }
  | {
      state: "ok";
      page: SeoPage;
      /** Whose coming matches belong on the page: the team, or the player and their team. */
      follow?: string[];
      /** A match or an event that has long been over: its page hardly changes any more. */
      settled?: boolean;
    };

const LOADING = { state: "loading" } as const;
const MISSING = { state: "missing" } as const;

const DAY = 24 * 60 * 60 * 1000;
/** A week: how long after its end the page of a match or an event is taken as settled. */
const CORRECTED = 7 * DAY;

async function usable(ctx: QueryCtx) {
  const source = await ctx.db.query("source").first();
  return source && !source.loading ? source : null;
}

async function games(ctx: QueryCtx): Promise<Discipline[]> {
  return (await ctx.db.query("disciplines").take(50)).map((d) => d.doc);
}

/** The players in a team now, a dozen at most. */
async function playersOf(r: Reader, team: string): Promise<Player[]> {
  const stints = await r.ctx.db
    .query("stints")
    .withIndex("by_doc_teamId", (q) => q.eq("doc.teamId", team))
    .take(60);
  const out: Player[] = [];
  for (const { doc } of stints) {
    if (doc.to || out.length >= 12) continue;
    const c = await r.competitor(doc.playerId);
    if (c?.kind === "player") out.push({ ...c, role: c.role ?? doc.role });
  }
  return out;
}

async function aMatch(r: Reader, id: string): Promise<Answer> {
  const doc = await r.match(id);
  const event = doc ? await r.tournament(doc.tournamentId) : undefined;
  if (!doc || !event) return MISSING;
  const sides: (Competitor | undefined)[] = [];
  for (const side of doc.sides.slice(0, 8))
    sides.push(side.competitorId ? await r.competitor(side.competitorId) : undefined);
  const rosters: Player[][] = [];
  for (const c of sides)
    rosters.push(c?.kind === "team" && sides.length === 2 ? await playersOf(r, c.id) : []);
  const [a, b] = sides;
  // The latest meetings are what the page lists: no more of the record is read than that.
  const meetings = sides.length === 2 && a && b ? await stored(r.ctx, a.id, b.id, 24) : [];
  // What happened inside each game is the app's to show; the page written out says who won
  // what, which the lighter match already does.
  const light: Match = {
    ...doc,
    games: doc.games.map(({ label, status, scores, points, winner, detail, firstSide }) => ({
      label,
      status,
      scores,
      points,
      winner,
      detail,
      firstSide,
    })),
  };
  return {
    state: "ok",
    page: matchPage(SITE, {
      match: light,
      event,
      disciplines: await r.disciplines(),
      sides,
      rosters,
      meetings: meetings.filter((m) => m.id !== id).slice(0, 20),
    }),
    settled: doc.status === "finished" && Date.parse(doc.scheduledAt) < r.now - CORRECTED,
  };
}

async function aTeam(r: Reader, id: string): Promise<Answer> {
  const doc = await r.competitor(id);
  if (!doc || doc.kind !== "team") return MISSING;
  const [history, rating, rankings] = await Promise.all([
    r.ctx.db
      .query("histories")
      .withIndex("by_key", (q) => q.eq("key", id))
      .first(),
    r.rating(id),
    r.rankings(),
  ]);
  const table = rankings.find(
    (x) => x.discipline === doc.discipline && x.entries.some((e) => e.competitorId === id),
  );
  const at = table?.entries.findIndex((e) => e.competitorId === id) ?? -1;
  const entry = at >= 0 ? table!.entries[at]! : undefined;
  return {
    state: "ok",
    page: teamPage(SITE, {
      team: doc,
      disciplines: await r.disciplines(),
      players: await playersOf(r, id),
      history: (history?.games ?? []).slice(0, 40),
      rating: rating ? { rating: rating.rating, rank: rating.rank } : undefined,
      ranked:
        table && entry
          ? { title: table.title, rank: entry.rank ?? at + 1, points: entry.points }
          : undefined,
      events: [],
    }),
    follow: [id],
  };
}

async function aPlayer(r: Reader, id: string): Promise<Answer> {
  const doc = await r.competitor(id);
  if (!doc || doc.kind !== "player") return MISSING;
  const stints = await r.ctx.db
    .query("stints")
    .withIndex("by_doc_playerId", (q) => q.eq("doc.playerId", id))
    .take(30);
  const teams: { team: Team; role?: string; from?: string; to?: string }[] = [];
  for (const { doc: stint } of stints) {
    const c = await r.competitor(stint.teamId);
    if (c?.kind === "team")
      teams.push({ team: c, role: stint.role || undefined, from: stint.from, to: stint.to });
  }
  // The team of now first, then the latest left.
  teams.sort((x, y) => Number(!!x.to) - Number(!!y.to) || (y.to ?? "").localeCompare(x.to ?? ""));
  return {
    state: "ok",
    page: playerPage(SITE, {
      player: doc,
      disciplines: await r.disciplines(),
      teams,
      events: [],
    }),
    follow: [id, ...teams.filter((t) => !t.to).map((t) => t.team.id)],
  };
}

/** How many of an event's matches and of its field a page written out names. */
const EVENT_MATCHES = 40;
const EVENT_FIELD = 64;

async function anEvent(r: Reader, id: string): Promise<Answer> {
  const doc = await r.tournament(id);
  if (!doc) return MISSING;
  const participants: Competitor[] = [];
  for (const key of doc.participantIds.slice(0, EVENT_FIELD)) {
    const c = await r.competitor(key);
    if (c) participants.push(c);
  }
  // The latest rounds say the most: who is still in it, and who won.
  const ids = doc.stages.flatMap((s) => s.rounds.flatMap((x) => x.matchIds)).slice(-EVENT_MATCHES);
  const matches: Match[] = [];
  for (const key of ids) {
    const m = await r.match(key);
    if (m)
      matches.push({
        ...m,
        games: m.games.map(({ label, status, scores, points, winner }) => ({
          label,
          status,
          scores,
          points,
          winner,
        })),
      });
  }
  const names: Record<string, string> = {};
  for (const c of participants) names[c.id] = nameOfCompetitor(c);
  const wanted = new Set([
    ...matches.flatMap((m) => m.sides.flatMap((s) => (s.competitorId ? [s.competitorId] : []))),
    ...(doc.placements ?? []).flatMap((p) => p.competitorIds),
    ...(doc.standings ?? []).slice(0, 40).map((s) => s.competitorId),
  ]);
  let asked = 0;
  for (const key of wanted) {
    if (names[key] || asked >= 120) continue;
    asked++;
    const c = await r.competitor(key);
    if (c) names[key] = nameOfCompetitor(c);
  }
  const over = Date.parse(doc.end) + DAY;
  return {
    state: "ok",
    settled: over < r.now - CORRECTED,
    page: eventPage(SITE, {
      event: doc,
      disciplines: await r.disciplines(),
      participants,
      more: Math.max(0, doc.participantIds.length - participants.length),
      matches,
      names,
      state: r.now < Date.parse(doc.start) ? "upcoming" : r.now > over ? "final" : "live",
    }),
  };
}

type Row = { rank: number; name: string; id?: string; kind: "team" | "player"; points: number };

/** One game's tables: the ranking somebody else keeps, and Kiming's own rating of its teams. */
async function tablesOf(r: Reader, d: Discipline, most: number) {
  const tables: { title: string; unit: string; rows: Row[] }[] = [];
  for (const doc of await r.rankings()) {
    if (doc.discipline !== d.id) continue;
    const rows: Row[] = [];
    for (const [i, e] of doc.entries.slice(0, most).entries()) {
      const c = e.competitorId ? await r.competitor(e.competitorId) : undefined;
      const name = c ? nameOfCompetitor(c) : e.name;
      if (!name) continue;
      rows.push({
        rank: e.rank ?? i + 1,
        name,
        id: c?.id,
        kind: c?.kind ?? d.competitor,
        points: e.points,
      });
    }
    if (rows.length) tables.push({ title: doc.title, unit: "points", rows });
  }
  // Chess: FIDE's top players by standard, rapid and blitz rating, as Kiming last put the lists
  // together (`fide.ts`).
  const fide =
    d.id === "chess"
      ? await r.ctx.db
          .query("fide")
          .withIndex("by_kind", (q) => q.eq("kind", "top"))
          .first()
      : null;
  if (fide?.kind === "top") {
    const names = new Map(fide.players.map((p) => [p.id, p.name]));
    for (const [title, places] of [
      ["FIDE rating", fide.standard],
      ["FIDE rapid rating", fide.rapid],
      ["FIDE blitz rating", fide.blitz],
    ] as const)
      if (places.length)
        tables.push({
          title,
          unit: "",
          rows: places.slice(0, most).map((p) => ({
            rank: p.rank,
            name: names.get(p.id) ?? p.id,
            id: p.id,
            kind: "player" as const,
            points: p.rating,
          })),
        });
  }
  const rated = await r.ctx.db
    .query("ratings")
    .withIndex("by_game_and_rank", (q) => q.eq("game", d.id).gte("rank", 1))
    .take(most);
  if (rated.length)
    tables.push({
      title: "Kiming rating",
      unit: "",
      rows: rated.map((x, i) => ({
        rank: x.rank ?? i + 1,
        name: x.name,
        id: x.team,
        kind: "team" as const,
        points: x.rating,
      })),
    });
  return tables;
}

async function aRanking(r: Reader, id: string): Promise<Answer> {
  const disciplines = await r.disciplines();
  const d = disciplines.find((x) => x.id === id);
  if (!d) return MISSING;
  return {
    state: "ok",
    page: rankingPage(SITE, {
      discipline: d,
      disciplines,
      tables: await tablesOf(r, d, 50),
    }),
  };
}

/** A game's eras, for a game Kiming follows: a page the app reads from its history files (R2). */
async function eras(r: Reader, id: string): Promise<Answer> {
  return (await r.discipline(id)) ? { state: "app" } : MISSING;
}

async function everyRanking(r: Reader): Promise<Answer> {
  const disciplines = await r.disciplines();
  const tops = [];
  for (const d of disciplines) {
    const [first] = await tablesOf(r, d, 10);
    if (first) tops.push({ discipline: d, title: first.title, rows: first.rows });
  }
  return { state: "ok", page: rankingsPage(SITE, { disciplines, tops }) };
}

async function anOrg(r: Reader, id: string): Promise<Answer> {
  const found: Organization | undefined = (await r.ctx.db.query("organizations").take(2000)).find(
    (o) => o.doc.id === id,
  )?.doc;
  if (!found) return MISSING;
  const rows = await r.ctx.db
    .query("competitors")
    .withIndex("by_doc_orgId", (q) => q.eq("doc.orgId", id))
    .take(60);
  const all = rows.map((x) => x.doc);
  return {
    state: "ok",
    page: orgPage(SITE, {
      org: found,
      disciplines: await r.disciplines(),
      teams: all.filter((c): c is Team => c.kind === "team"),
      players: all.filter((c): c is Player => c.kind === "player"),
    }),
  };
}

async function aSeason(r: Reader, id: string): Promise<Answer> {
  const rules = seasonById(id);
  if (!rules) return MISSING;
  const row = await r.ctx.db
    .query("seasons")
    .withIndex("by_key", (q) => q.eq("key", id))
    .first();
  const events = [];
  for (const { tournament: key } of (row?.events ?? []).slice(-12)) {
    const t = await r.tournament(key);
    if (t) events.push({ id: t.id, name: t.name, start: t.start, end: t.end });
  }
  return {
    state: "ok",
    page: seasonPage(SITE, {
      season: {
        id: rules.id,
        name: rules.name,
        year: rules.year,
        steps: rules.steps.map((s) => ({ name: s.name })),
        rules: rules.rules,
      },
      disciplines: await r.disciplines(),
      events,
    }),
  };
}

/** The kinds of page there are, by the first word of their address. */
const PAGES = {
  match: aMatch,
  team: aTeam,
  player: aPlayer,
  tournament: anEvent,
  ranking: aRanking,
  rankings: everyRanking,
  org: anOrg,
  season: aSeason,
  eras,
} satisfies Record<string, (r: Reader, id: string) => Promise<Answer>>;
export type PageKind = keyof typeof PAGES;
export const isPage = (kind: string): kind is PageKind => Object.hasOwn(PAGES, kind);

/**
 * A page the app puts together itself though the store does not have it: a chess player the
 * store has in no event, looked up in FIDE's list, and a club made of its teams' names.
 */
const appsOwn = (kind: PageKind, id: string) =>
  kind === "org" || (kind === "player" && /^fide-\d+$/.test(id));

/**
 * A page written out, and what a preview of it says (`share`: a comparison, and a ranking opened
 * on one of its tables, have a card the page's own address does not name). Both are read
 * together, so that what they share is read once. `ahead`: the coming matches of the team the
 * page is about (`coming`). `now` is the asker's clock, rounded.
 */
export const page = internalQuery({
  args: {
    page: v.optional(
      v.object({
        kind: v.union(
          v.literal("match"),
          v.literal("team"),
          v.literal("player"),
          v.literal("tournament"),
          v.literal("ranking"),
          v.literal("rankings"),
          v.literal("org"),
          v.literal("season"),
          v.literal("eras"),
        ),
        id: v.string(),
      }),
    ),
    share: v.optional(v.object({ kind: v.union(drawnKind, v.literal("compare")), id: v.string() })),
    now: v.number(),
    ahead: v.optional(v.array(matchDoc)),
  },
  returns: v.object({
    found: v.union(
      v.null(),
      v.object({
        state: v.union(v.literal("loading"), v.literal("missing"), v.literal("app")),
      }),
      v.object({
        state: v.literal("ok"),
        page: v.any(),
        follow: v.optional(v.array(v.string())),
        settled: v.optional(v.boolean()),
      }),
    ),
    card: v.union(v.null(), v.any()),
    /** The fingerprint of the page's own picture, where one has been drawn. */
    picture: v.optional(v.string()),
  }),
  handler: async (
    ctx,
    args,
  ): Promise<{ found: Answer | null; card: ShareCard | null; picture?: string }> => {
    if (!(await usable(ctx))) return { found: LOADING, card: null };
    const r = new Reader(ctx, args.now, args.ahead);
    let found: Answer | null = null;
    if (args.page) {
      const { kind, id } = args.page;
      found = await PAGES[kind](r, id);
      if (found.state === "missing" && appsOwn(kind, id)) found = { state: "app" };
      if (found.state === "missing") return { found, card: null };
    }
    const { share } = args;
    const card = share ? await cardOf(r, share.kind, share.id) : null;
    return {
      found,
      card,
      // A settled page is kept for longer than a picture is: it names none.
      picture:
        card && share && share.kind !== "compare" && !(found?.state === "ok" && found.settled)
          ? await pictureOf(ctx, share.kind, share.id, card, args.now)
          : undefined,
    };
  },
});

/** The store's own clock: the sample lives at its pinned moment, moved on since it was loaded. */
export function clockOf(sample: number | null, now: number): number {
  return sample === null ? now : Date.parse(SAMPLE_NOW) + (now - sample);
}

const upcoming = v.object({
  /** When they were last read. */
  at: v.number(),
  sample: v.union(v.null(), v.number()),
  disciplines: v.array(v.any()),
  matches: v.array(matchDoc),
});

async function keptAhead(ctx: QueryCtx, source: Doc<"source">) {
  const row = await ctx.db.query("upcoming").first();
  // A store loaded anew holds other matches.
  const good = row && row.at >= source.loadedAt ? row : null;
  return {
    row,
    kept: {
      at: good?.at ?? 0,
      sample: source.kind === "sample" ? source.loadedAt : null,
      disciplines: await games(ctx),
      matches: (good?.matches ?? []) as Match[],
    },
  };
}

/**
 * The matches still to come, of tiers S to B in the next three weeks, as they were last read
 * (`look`): one row that changes every other hour, not the matches themselves, any of which
 * changing would have them all read again.
 */
export const coming = internalQuery({
  args: {},
  returns: v.union(v.null(), upcoming),
  handler: async (ctx) => {
    const source = await usable(ctx);
    return source ? (await keptAhead(ctx, source)).kept : null;
  },
});

/** Two hours: a page asked for later than this after the last look has the matches read anew. */
export const LOOK_AGAIN = 2 * 60 * 60 * 1000;

/**
 * Read the matches still to come afresh and keep them, unless somebody just has. Those being
 * played are among them, as what they are to a page kept for hours: a match at a time, with a
 * page of its own that says how it stands.
 */
export const look = internalMutation({
  args: { now: v.number() },
  returns: v.union(v.null(), upcoming),
  handler: async (ctx, { now }) => {
    const source = await usable(ctx);
    if (!source) return null;
    const { row, kept } = await keptAhead(ctx, source);
    if (kept.at > now - LOOK_AGAIN) return kept;
    const live = await ctx.db
      .query("matches")
      .withIndex("by_minor_and_live_and_at", (q) => q.eq("minor", undefined).eq("live", true))
      .take(100);
    const all = [
      ...live.map((m) => m.doc),
      ...(await matchesAhead(ctx, clockOf(kept.sample, now))),
    ];
    const matches = all.map((m): Match => ({
      id: m.id,
      tournamentId: m.tournamentId,
      stageId: m.stageId,
      roundId: m.roundId,
      scheduledAt: m.scheduledAt,
      bestOf: m.bestOf,
      status: "scheduled",
      sides: m.sides,
      games: [],
    }));
    if (row) await ctx.db.replace("upcoming", row._id, { at: now, matches });
    else await ctx.db.insert("upcoming", { at: now, matches });
    return { ...kept, at: now, matches };
  },
});

/**
 * What the first page and the schedule need besides the matches: the games, and when the sample
 * was loaded where the store holds the sample (which lives at its own pinned moment). Null
 * while the store is being loaded.
 */
export const base = internalQuery({
  args: {},
  returns: v.union(
    v.null(),
    v.object({ disciplines: v.array(v.any()), sample: v.union(v.null(), v.number()) }),
  ),
  handler: async (ctx) => {
    const source = await usable(ctx);
    if (!source) return null;
    return {
      disciplines: await games(ctx),
      sample: source.kind === "sample" ? source.loadedAt : null,
    };
  },
});

// ---- Sitemaps ----

/**
 * How many addresses one list holds: well under what a sitemap may (50,000), and under what an
 * array in the store may (8,192 values).
 */
export const SHARD = 5000;
/**
 * How many steps the job takes in one day. The first filling reads every match there is, each
 * whole; all at once that would be a day's reading of everything else many times over. So it
 * goes on from where it stopped, day after day, until it has caught up; from then on a day's
 * new rows are a handful of steps.
 */
const STEPS_A_RUN = 60;
/**
 * Matches looked at in one step of the daily job. Each step that finds some writes the last list
 * anew, with up to `SHARD` ids in it, so a day's matches (some 1,500) are few steps. A match with
 * all its games is up to 14 kB: were they all that large, a step would still read a sixth of what
 * one may.
 */
const STEP = 200;
/** A match is listed for good once it is this long past: by then it is over or never was. */
const SETTLED = 14 * 24 * 60 * 60 * 1000;

const KINDS = ["match", "team", "player", "tournament"] as const;
type Kind = (typeof KINDS)[number];
const kind = v.union(
  v.literal("match"),
  v.literal("team"),
  v.literal("player"),
  v.literal("tournament"),
);

/**
 * How far the daily job has read. `created`: per table, the moment of creation of the last row
 * it has seen. `at`: the scheduled time up to which matches are listed. `lists`: how many lists
 * each kind has. `generation`: the store's, so that a reloaded store starts its lists anew.
 */
interface Progress {
  generation: number;
  created: { competitors: number; tournaments: number; matches: number };
  at: number;
  /** Within the moment `at`, the moment of creation of the last match read. */
  tie?: number;
  lists: Record<Kind, number>;
}

const STATE = "sitemap";

async function progress(ctx: QueryCtx): Promise<Progress | null> {
  const row = await ctx.db
    .query("digests")
    .withIndex("by_key", (q) => q.eq("key", STATE))
    .first();
  try {
    return row ? (JSON.parse(row.hash) as Progress) : null;
  } catch {
    return null;
  }
}

async function setProgress(ctx: MutationCtx, next: Progress) {
  const row = await ctx.db
    .query("digests")
    .withIndex("by_key", (q) => q.eq("key", STATE))
    .first();
  const hash = JSON.stringify(next);
  if (row) await ctx.db.patch("digests", row._id, { hash });
  else await ctx.db.insert("digests", { key: STATE, hash });
}

/** Add ids to a kind's lists: the last one until it is full, then a new one. */
async function list(ctx: MutationCtx, state: Progress, what: Kind, ids: string[]) {
  let rest = ids;
  while (rest.length) {
    const n = Math.max(0, state.lists[what] - 1);
    const row = await ctx.db
      .query("sitemaps")
      .withIndex("by_kind_and_n", (q) => q.eq("kind", what).eq("n", n))
      .first();
    const room = SHARD - (row?.ids.length ?? 0);
    if (row && room <= 0) {
      await ctx.db.insert("sitemaps", { kind: what, n: n + 1, ids: rest.slice(0, SHARD) });
      state.lists[what] = n + 2;
      rest = rest.slice(SHARD);
      continue;
    }
    const take = rest.slice(0, room);
    if (row) await ctx.db.patch("sitemaps", row._id, { ids: [...row.ids, ...take] });
    else await ctx.db.insert("sitemaps", { kind: what, n, ids: take });
    state.lists[what] = Math.max(state.lists[what], n + 1);
    rest = rest.slice(room);
  }
}

/**
 * Rows of a table made after `cursor`, the oldest first: `most` of them, and with them any made
 * at the very moment of the last, so that the next step, which begins after that moment, misses
 * none. `more` says whether there may be others.
 */
async function made<T extends "competitors" | "tournaments" | "matches">(
  ctx: QueryCtx,
  table: T,
  cursor: number,
  most: number,
): Promise<{ rows: Doc<T>[]; more: boolean }> {
  const rows = (await ctx.db
    .query(table as "competitors" | "tournaments" | "matches")
    .withIndex("by_creation_time", (q) => q.gt("_creationTime", cursor))
    .take(most)) as unknown as Doc<T>[];
  if (rows.length < most) return { rows, more: false };
  const last = rows.at(-1)!._creationTime;
  const same = (await ctx.db
    .query(table as "competitors" | "tournaments" | "matches")
    .withIndex("by_creation_time", (q) => q.eq("_creationTime", last))
    .take(500)) as unknown as Doc<T>[];
  const had = new Set(rows.map((r) => r._id));
  return { rows: [...rows, ...same.filter((r) => !had.has(r._id))], more: true };
}

type Matches = Doc<"matches">[];
type AtRange = IndexRangeBuilder<
  Doc<"matches">,
  NamedIndex<NamedTableInfo<DataModel, "matches">, "by_minor_and_live_and_at">,
  2
>;

/**
 * The first `most` matches not being played in a range of time, of every tier, in order. The
 * tiers lie apart in the index; they are read side by side, each no further than it is needed.
 */
async function settled(
  ctx: QueryCtx,
  most: number,
  range: (q: AtRange) => IndexRange,
): Promise<Matches> {
  const [main, lower] = ([undefined, true] as const).map((minor) =>
    ctx.db
      .query("matches")
      .withIndex("by_minor_and_live_and_at", (q) => range(q.eq("minor", minor).eq("live", false)))
      [Symbol.asyncIterator](),
  );
  const rows: Matches = [];
  let a = await main!.next();
  let b = await lower!.next();
  while (!(a.done && b.done)) {
    const first =
      b.done ||
      (!a.done && (a.value.at - b.value.at || a.value._creationTime - b.value._creationTime) <= 0);
    rows.push((first ? a : b).value);
    if (rows.length === most) break;
    if (first) a = await main!.next();
    else b = await lower!.next();
  }
  await Promise.all([main!.return?.(), lower!.return?.()]);
  return rows;
}

/** A match with a page of its own worth finding: over, and between two that are known. */
function listed(doc: Match): boolean {
  return (
    doc.status === "finished" &&
    !doc.withdrawn &&
    doc.sides.length >= 2 &&
    doc.sides.every((s) => !!s.competitorId)
  );
}

/**
 * Once a day: every team, player and event new since the last run is added to the lists, and
 * every match that has become two weeks old. It works through the rows a few at a time and
 * calls itself until it is through or has taken its steps for the day (`STEPS_A_RUN`); where
 * it stopped is kept, and the next day goes on from there. The first filling reads every table
 * once, over as many days as that takes; after it a day's run reads only what is new.
 *
 * What it does not do: a match that was not over, or had a side still open, when it became two
 * weeks old is never listed; and what the store later removes stays in its list, where its
 * address then answers "not found".
 *
 * A match is listed by its time and not by when the store first had it: while it is still to
 * come it may have no sides yet, and the sitemap of what is on (`fresh`) lists it meanwhile.
 * A match the store is given long after it was played (history filled in) is past that edge
 * already, and is listed when it is seen as new.
 */
export const index = internalMutation({
  args: {
    edge: v.optional(v.number()),
    phase: v.optional(v.number()),
    /** How many steps this run has left; absent on the first. */
    left: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const source = await ctx.db.query("source").first();
    if (!source || source.loading) return null;
    const left = args.left ?? STEPS_A_RUN;
    let state = await progress(ctx);
    if (!state || state.generation !== source.generation) {
      // A store loaded anew holds other rows: the old lists go, a few at a time.
      const old = await ctx.db.query("sitemaps").take(20);
      for (const row of old) await ctx.db.delete("sitemaps", row._id);
      if (old.length === 20) {
        await ctx.scheduler.runAfter(0, internal.seo.index, { left });
        return null;
      }
      state = {
        generation: source.generation,
        // Matches are first listed by their time (below), all of them; only those the store
        // is given from now on are looked at as new.
        created: { competitors: 0, tournaments: 0, matches: Date.now() },
        at: 0,
        lists: { match: 0, team: 0, player: 0, tournament: 0 },
      };
    }
    // The edge is fixed for the whole run, so that every step agrees on what is settled.
    const edge = args.edge ?? Date.now() - SETTLED;
    const phase = args.phase ?? 0;
    let more = false;

    if (phase === 0) {
      const { rows, more: left } = await made(ctx, "competitors", state.created.competitors, 400);
      await list(
        ctx,
        state,
        "team",
        rows.filter((r) => r.doc.kind === "team").map((r) => r.key),
      );
      await list(
        ctx,
        state,
        "player",
        rows.filter((r) => r.doc.kind === "player").map((r) => r.key),
      );
      if (rows.length) state.created.competitors = rows.at(-1)!._creationTime;
      more = left;
    } else if (phase === 1) {
      const { rows, more: left } = await made(ctx, "tournaments", state.created.tournaments, 200);
      await list(
        ctx,
        state,
        "tournament",
        rows.map((r) => r.key),
      );
      if (rows.length) state.created.tournaments = rows.at(-1)!._creationTime;
      more = left;
    } else if (phase === 2) {
      // New to the store, but played before the place the lists had already reached (below).
      const { at, tie = 0 } = state;
      const { rows, more: left } = await made(ctx, "matches", state.created.matches, STEP);
      await list(
        ctx,
        state,
        "match",
        rows
          .filter((r) => (r.at < at || (r.at === at && r._creationTime <= tie)) && listed(r.doc))
          .map((r) => r.key),
      );
      if (rows.length) state.created.matches = rows.at(-1)!._creationTime;
      more = left;
    } else if (phase === 3) {
      // Many matches share a moment (a round of chess is a hundred games at one time), so the
      // place reached is a moment and, within it, the last row read: first the rest of that
      // moment, then what comes after it.
      const rows = await settled(ctx, STEP, (q) =>
        q.eq("at", state.at).gt("_creationTime", state.tie ?? 0),
      );
      if (rows.length < STEP)
        rows.push(
          ...(await settled(ctx, STEP - rows.length, (q) => q.gt("at", state.at).lte("at", edge))),
        );
      // One the store was given after the look at what is new (above) is left to that look,
      // which lists it tomorrow: listed here as well, it would stand in the lists twice.
      const seen = state.created.matches;
      await list(
        ctx,
        state,
        "match",
        rows.filter((r) => r._creationTime <= seen && listed(r.doc)).map((r) => r.key),
      );
      more = rows.length === STEP;
      const last = rows.at(-1);
      if (more && last) {
        state.at = last.at;
        state.tie = last._creationTime;
      } else if (edge >= state.at) {
        // Through: everything up to the edge has been seen, whatever shares its last moment.
        // (An edge behind the place reached is an older run's; it moves nothing back.)
        state.at = edge;
        state.tie = Number.MAX_SAFE_INTEGER;
      }
    }

    await setProgress(ctx, state);
    if (!more && phase >= 3) return null;
    // Out of steps for today: tomorrow's run goes on from the place reached.
    if (left <= 1) return null;
    await ctx.scheduler.runAfter(0, internal.seo.index, {
      edge,
      phase: more ? phase : phase + 1,
      left: left - 1,
    });
    return null;
  },
});

/** Which lists there are: each kind's count. */
export const lists = internalQuery({
  args: {},
  returns: v.array(v.object({ kind, count: v.number() })),
  handler: async (ctx) => {
    const state = await progress(ctx);
    return KINDS.map((k) => ({ kind: k, count: state?.lists[k] ?? 0 }));
  },
});

/** One list of ids. */
export const shard = internalQuery({
  args: { kind, n: v.number() },
  returns: v.union(v.null(), v.array(v.string())),
  handler: async (ctx, { kind: what, n }) => {
    const row = await ctx.db
      .query("sitemaps")
      .withIndex("by_kind_and_n", (q) => q.eq("kind", what).eq("n", n))
      .first();
    return row?.ids ?? null;
  },
});

/** The pages that are not a team, a player, an event or a match: the games' rankings, the organisations. */
export const others = internalQuery({
  args: {},
  returns: v.object({ games: v.array(disciplineId), orgs: v.array(v.string()) }),
  handler: async (ctx) => {
    if (!(await usable(ctx))) return { games: [], orgs: [] };
    return {
      games: (await games(ctx)).map((d) => d.id),
      orgs: (await ctx.db.query("organizations").take(2000)).map((o) => o.doc.id),
    };
  },
});
