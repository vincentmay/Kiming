import {
  type DirectoryShard,
  HISTORY_HOST,
  type HistoryManifest,
  type PlayerList,
  historyKeys,
  historyRoot,
  shardOf,
} from "@bearing/domain/chess-history";
import { countryOfFederation, fideNames } from "@bearing/domain/lichess";
import {
  type ChessLast,
  chessActive,
  chessCutoff,
  chessLastOf,
  chessLastOfBoth,
} from "@bearing/domain/predict";
import { paginationOptsValidator } from "convex/server";
import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  type MutationCtx,
  type QueryCtx,
  internalAction,
  internalMutation,
  internalQuery,
  query,
} from "./_generated/server";
import { Refused, pause, politely } from "./lichess";
import { fideFound, fidePlace, fidePlayer } from "./validators";
import { DAY, isoDay } from "@bearing/domain/days";

/**
 * FIDE's top chess players by standard, rapid and blitz rating: the three lists the Rankings
 * show for chess.
 *
 * FIDE's own rating lists may not be stored or shown without FIDE's written permission
 * (docs/DATA-SOURCES.md), so the lists are not read from them: each player is asked of Lichess's
 * list of FIDE players (`lichess.org/api/fide/player/<id>`), which gives their current ratings
 * in all three at once, one request a second, in the turns all of Kiming's chess jobs share
 * (`lichess.politely`).
 *
 * Who is asked: everyone with a rating of 2550 or more in any of the three last month (`watch`),
 * and every chess player in the store with a FIDE rating of 2550 or more from an event (of any
 * speed); the first time, and when asked for (`discover`), every grandmaster of the archive's
 * search rows (`finds`) too. A strong rapid or blitz player with a weaker classical rating is
 * kept by their best list. Measured on 2026-12-01 (December's lists): of the 1,965 grandmasters
 * asked, 560 had 2550 or more in some list, and so about 600 are asked each month; the hundredth
 * place came out at 2630 (standard) and 2613 (rapid, blitz), so nobody below 2550 reaches one
 * within a month, and anyone climbing towards it plays rated events, which bring them into the
 * store.
 *
 * Lichess marks a player inactive only when FIDE counts them inactive in every time control they
 * are rated in; those are left out of all three lists, as FIDE leaves the inactive out of its
 * own. Inactivity in one list alone is not in Lichess's answer (compared with FIDE's own top 100
 * of December 2026, that kept 6 such players on the standard list and about 40 on the rapid and on
 * the blitz list), so it is read from Kiming's own record of games (RATINGS-V2.md §8.7,
 * `playedOf`): a player is on a list only with a game in that time control within the year the
 * record reaches back from its last month. The rating itself is not touched.
 *
 * Once a month, on the third (FIDE publishes on the first; Lichess reads it every night at
 * four), and by hand: `npx convex run fide:refresh`.
 */

/** Places kept in each list: FIDE's top lists are a hundred long. */
export const TOP = 100;
/** A rating, in any of the three, worth asking about again next month; and a store rating. */
export const WATCH = 2550;
/** The three lists, classical first ("standard", as FIDE calls it). */
export const LISTS = ["standard", "rapid", "blitz"] as const;
export type FideList = (typeof LISTS)[number];
/** Players asked about in one turn, and while a round is being played (the games come first). */
const PER_TURN = 40;
const WHILE_PLAYING = 8;
/** Between two turns, so that the other chess jobs get theirs. */
const GAP = 15_000;
/** A refresh that has not finished in this long is let go, and the next one starts afresh. */
const STALE = 3 * DAY;
/** A list shorter than this does not replace a longer one: something went wrong. */
const ENOUGH = 50;

const AGENT = "Kiming/1.0 (https://kiming.vincentmay.com; non-commercial)";

type Found = Infer<typeof fideFound>;
type Place = Infer<typeof fidePlace>;
type Player = Infer<typeof fidePlayer>;

/** What Lichess says of a FIDE player. */
export interface LichessFidePlayer {
  id: number;
  name: string;
  title?: string;
  federation?: string;
  inactive?: boolean;
  standard?: number;
  rapid?: number;
  blitz?: number;
  photo?: { small?: string };
}

/** The best of a player's three ratings. */
function best(f: Pick<Found, FideList>): number {
  return Math.max(...LISTS.map((list) => f[list] ?? 0));
}

/** A player as kept during a refresh, or null when none of their ratings is worth keeping. */
export function foundOf(raw: LichessFidePlayer): Found | null {
  if (best(raw) < WATCH) return null;
  const country = countryOfFederation(raw.federation);
  return {
    id: raw.id,
    name: fideNames(raw.name, { fed: raw.federation, id: raw.id }).name,
    ...(raw.title && { title: raw.title }),
    ...(country && { country }),
    ...(raw.inactive && { inactive: true }),
    ...(raw.photo?.small && { image: raw.photo.small }),
    ...(raw.standard && { standard: raw.standard }),
    ...(raw.rapid && { rapid: raw.rapid }),
    ...(raw.blitz && { blitz: raw.blitz }),
  };
}

/**
 * One list from what a refresh found: the active players by that rating, the strongest first,
 * equal ratings sharing a place as in FIDE's own lists, a hundred at most. Only ratings at the
 * watch line or above: below it not everyone is asked.
 */
export function rankOf(found: Found[], list: FideList, now = Date.now()): Place[] {
  const active = found
    .filter((f) => !f.inactive && (f[list] ?? 0) >= WATCH && activeIn(f, list, now))
    .sort((a, b) => b[list]! - a[list]! || a.name.localeCompare(b.name));
  let rank = 0;
  return active.slice(0, TOP).map((f, i) => {
    if (i === 0 || active[i - 1]![list] !== f[list]) rank = i + 1;
    return { id: `fide-${f.id}`, rank, rating: f[list]! };
  });
}

/**
 * §8.7: whether a player has played in a list's time control within the year, by Kiming's record
 * of games (`played`). A player whose record could not be read is taken as active, as before.
 */
export function activeIn(f: Pick<Found, "played">, list: FideList, now: number): boolean {
  return !f.played || chessActive(f.played[list], chessCutoff(now, f.played.through));
}

/** Everyone on any of the lists, once, as the screens show them. */
export function playersOf(found: Found[], lists: Place[][]): Player[] {
  const on = new Set(lists.flat().map((p) => p.id));
  return found
    .filter((f) => on.has(`fide-${f.id}`))
    .map((f) => ({
      id: `fide-${f.id}`,
      name: f.name,
      ...(f.title && { title: f.title }),
      ...(f.country && { country: f.country }),
      ...(f.image && { image: f.image }),
    }));
}

/** A FIDE number from Kiming's id of a chess player, or null for one known by name alone. */
function numberOf(key: string): number | null {
  const m = /^fide-(\d{1,12})$/.exec(key);
  return m ? Number(m[1]) : null;
}

async function row<K extends "top" | "watch" | "run">(
  ctx: QueryCtx,
  kind: K,
): Promise<Extract<Doc<"fide">, { kind: K }> | null> {
  const found = await ctx.db
    .query("fide")
    .withIndex("by_kind", (q) => q.eq("kind", kind))
    .first();
  return (found as Extract<Doc<"fide">, { kind: K }> | null) ?? null;
}

/** The lists the Rankings show, or null before the first refresh. */
export const top = query({
  args: {},
  returns: v.union(
    v.null(),
    v.object({
      day: v.string(),
      players: v.array(fidePlayer),
      standard: v.array(fidePlace),
      rapid: v.array(fidePlace),
      blitz: v.array(fidePlace),
    }),
  ),
  handler: async (ctx) => {
    const list = await row(ctx, "top");
    if (!list) return null;
    const { day, players, standard, rapid, blitz } = list;
    return { day, players, standard, rapid, blitz };
  },
});

/** Who is to be asked again this month, and whether a refresh is under way. */
export const plan = internalQuery({
  args: { now: v.number() },
  returns: v.object({
    running: v.boolean(),
    watched: v.boolean(),
    watch: v.array(v.number()),
  }),
  handler: async (ctx, { now }) => {
    const [run, watch] = await Promise.all([row(ctx, "run"), row(ctx, "watch")]);
    return {
      running: !!run && now - run.started < STALE,
      watched: !!watch,
      watch: (watch?.players ?? [])
        .slice()
        .sort((a, b) => b.rating - a.rating)
        .map((p) => p.id),
    };
  },
});

/** One page of the store's chess players: those with a FIDE rating worth asking about. */
export const strongInStore = internalQuery({
  args: { paginationOpts: paginationOptsValidator },
  returns: v.object({ ids: v.array(v.number()), cursor: v.string(), done: v.boolean() }),
  handler: async (ctx, { paginationOpts }) => {
    const page = await ctx.db
      .query("competitors")
      .withIndex("by_doc_discipline", (q) => q.eq("doc.discipline", "chess"))
      .paginate(paginationOpts);
    const ids: number[] = [];
    for (const { key, doc } of page.page) {
      const id = numberOf(key);
      if (id === null || doc.kind !== "player") continue;
      // From an event of any speed: classical, rapid or blitz.
      if (doc.rating?.system === "FIDE" && doc.rating.value >= WATCH) ids.push(id);
    }
    return { ids, cursor: page.continueCursor, done: page.isDone };
  },
});

/** One page of the archive's search rows: the grandmasters with a FIDE number. */
export const titledInFinds = internalQuery({
  args: { paginationOpts: paginationOptsValidator },
  returns: v.object({ ids: v.array(v.number()), cursor: v.string(), done: v.boolean() }),
  handler: async (ctx, { paginationOpts }) => {
    const page = await ctx.db.query("finds").paginate(paginationOpts);
    const ids: number[] = [];
    for (const { key, chess } of page.page) {
      const id = numberOf(key);
      if (id !== null && chess?.title === "GM") ids.push(id);
    }
    return { ids, cursor: page.continueCursor, done: page.isDone };
  },
});

/** Begin a refresh with these players to ask, unless one is under way. */
export const begin = internalMutation({
  args: { queue: v.array(v.number()) },
  returns: v.boolean(),
  handler: async (ctx, { queue }) => {
    const now = Date.now();
    const run = await row(ctx, "run");
    if (run && now - run.started < STALE) return false;
    if (run) await ctx.db.delete("fide", run._id);
    await ctx.db.insert("fide", { kind: "run", started: now, queue, found: [], asked: 0 });
    return true;
  },
});

/** The next players to ask, or null when no refresh is under way (or it has gone stale). */
export const next = internalQuery({
  args: { count: v.number(), now: v.number() },
  returns: v.union(v.null(), v.array(v.number())),
  handler: async (ctx, { count, now }) => {
    const run = await row(ctx, "run");
    return run && now - run.started < STALE ? run.queue.slice(0, count) : null;
  },
});

const answer = v.object({ id: v.number(), found: v.optional(fideFound) });

/** Kiming's record of games: the broadcasts first, then the older games' root. */
const RECORD = [historyRoot("lichess-broadcast"), historyRoot("lumbra")] as const;

/** A file of the record: undefined where it is not there, null where it could not be read. */
async function recordFile<T>(key: string): Promise<T | null | undefined> {
  const response = await fetch(`${HISTORY_HOST}/${key}`, {
    headers: { Accept: "application/json", "User-Agent": AGENT },
  }).catch(() => null);
  if (response?.status === 404) return undefined;
  if (!response?.ok) return null;
  return (await response.json().catch(() => null)) as T | null;
}

/** A player's last game in each time control in one root of the record; null if unreadable. */
async function lastIn(root: string, manifest: HistoryManifest, pid: string) {
  const shard = shardOf(pid, manifest.hashes.length);
  const directory = await recordFile<DirectoryShard>(
    historyKeys.shard(root, shard, manifest.hashes[shard]!),
  );
  if (!directory) return null;
  const entry = directory.players[pid];
  if (!entry) return {};
  const list =
    entry.games ??
    (entry.list ? await recordFile<PlayerList>(historyKeys.list(root, pid, entry.list)) : null);
  if (!list) return null;
  return chessLastOf(list.g.map((g) => ({ day: g[1], speed: g[11], mark: g[12] })));
}

/**
 * RATINGS-V2.md §8.7: a player's last game in each time control, as the record of games has it,
 * read as the player pages read it. The older games' root is asked only where the broadcasts
 * leave a list the player is rated in without a game in the year. Undefined where the record
 * could not be read: the player is then taken as active.
 */
export async function playedOf(
  found: Found,
  manifests: readonly (HistoryManifest | null | undefined)[],
  now = Date.now(),
): Promise<Found["played"]> {
  const [broadcasts, older] = manifests;
  if (!broadcasts) return undefined;
  const pid = `fide-${found.id}`;
  let last: ChessLast | null = await lastIn(RECORD[0], broadcasts, pid);
  if (!last) return undefined;
  const cutoff = chessCutoff(now, broadcasts.to);
  if (older && LISTS.some((list) => found[list] && !chessActive(last![list], cutoff))) {
    const more = await lastIn(RECORD[1], older, pid);
    if (!more) return undefined;
    last = chessLastOfBoth(last, more);
  }
  return { through: broadcasts.to, ...last };
}

/**
 * Lichess's answers for some of the players: they leave the queue, and the strong ones are kept.
 * When the queue is empty the lists are put together and the refresh ends. Says how many are left.
 */
export const note = internalMutation({
  args: { answers: v.array(answer) },
  returns: v.number(),
  handler: async (ctx, { answers }) => {
    const run = await row(ctx, "run");
    if (!run) return 0;
    const done = new Set(answers.map((a) => a.id));
    const queue = run.queue.filter((id) => !done.has(id));
    const fresh = answers.flatMap((a) => (a.found ? [a.found] : []));
    const found = [...run.found.filter((f) => !done.has(f.id)), ...fresh];
    const asked = run.asked + answers.length;
    if (queue.length) {
      await ctx.db.patch("fide", run._id, { queue, found, asked });
      return queue.length;
    }
    await settle(ctx, found, asked);
    await ctx.db.delete("fide", run._id);
    return 0;
  },
});

/**
 * The new lists and who to watch next month. A player without a picture from Lichess is given
 * the one Kiming shows for them elsewhere (`competitors`), or their picture as a person of note
 * (`finds`); Kiming's own comes first, so that a player looks the same on every screen. A list
 * much shorter than the one before it means the refresh went wrong: the old lists stay.
 */
async function settle(ctx: MutationCtx, found: Found[], asked: number) {
  const day = isoDay(Date.now());
  const [standard, rapid, blitz] = LISTS.map((list) => rankOf(found, list, Date.now())) as [
    Place[],
    Place[],
    Place[],
  ];
  const players = playersOf(found, [standard, rapid, blitz]);
  for (const player of players) {
    const competitor = await ctx.db
      .query("competitors")
      .withIndex("by_key", (q) => q.eq("key", player.id))
      .first();
    const own = competitor?.doc.kind === "player" ? competitor.doc.image : undefined;
    if (own) {
      player.image = own;
      continue;
    }
    if (player.image) continue;
    const find = await ctx.db
      .query("finds")
      .withIndex("by_key", (q) => q.eq("key", player.id))
      .first();
    if (find?.person?.image) player.image = find.person.image;
  }
  const old = await row(ctx, "top");
  const thin = old
    ? LISTS.find(
        (list, i) => [standard, rapid, blitz][i]!.length < Math.min(ENOUGH, old[list].length),
      )
    : undefined;
  if (thin) {
    console.warn(`FIDE top: the ${thin} list came out short; the lists of ${old!.day} are kept.`);
  } else {
    const doc = { kind: "top" as const, day, asked, players, standard, rapid, blitz };
    if (old) await ctx.db.replace("fide", old._id, doc);
    else await ctx.db.insert("fide", doc);
  }
  const watched = found.map((f) => ({ id: f.id, rating: best(f) }));
  const watch = await row(ctx, "watch");
  if (watch) await ctx.db.replace("fide", watch._id, { kind: "watch", players: watched });
  else await ctx.db.insert("fide", { kind: "watch", players: watched });
}

/** Every page of a paginated query of numbers, read one after another. */
async function allPages(
  read: (cursor: string | null) => Promise<{ ids: number[]; cursor: string; done: boolean }>,
): Promise<number[]> {
  const ids: number[] = [];
  let cursor: string | null = null;
  for (;;) {
    const page = await read(cursor);
    ids.push(...page.ids);
    if (page.done) return ids;
    cursor = page.cursor;
  }
}

/**
 * Begin the month's refresh: who to ask is worked out here, the asking is done in turns by
 * `ask`. Does nothing while the deployment is on sample data, unless `anyway`. `discover` adds
 * the archive's grandmasters, as the first refresh does by itself; `also` adds FIDE numbers by
 * hand.
 */
export const refresh = internalAction({
  args: {
    discover: v.optional(v.boolean()),
    anyway: v.optional(v.boolean()),
    also: v.optional(v.array(v.number())),
  },
  returns: v.null(),
  handler: async (ctx, { discover, anyway, also }) => {
    if (!anyway && !(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const plan = await ctx.runQuery(internal.fide.plan, { now: Date.now() });
    if (plan.running) return null;
    const store = await allPages((cursor) =>
      ctx.runQuery(internal.fide.strongInStore, {
        paginationOpts: { numItems: 1000, cursor },
      }),
    );
    const titled =
      discover || !plan.watched
        ? await allPages((cursor) =>
            ctx.runQuery(internal.fide.titledInFinds, {
              paginationOpts: { numItems: 1000, cursor },
            }),
          )
        : [];
    // Last month's strongest first, so that an interrupted refresh has the top asked already.
    const queue = [...new Set([...plan.watch, ...store, ...(also ?? []), ...titled])];
    if (!queue.length) return null;
    if (await ctx.runMutation(internal.fide.begin, { queue }))
      await ctx.scheduler.runAfter(0, internal.fide.ask, {});
    return null;
  },
});

/** How often a turn that found Lichess busy with another job tries again soon. */
const TRIES = 30;

/** One turn of asking Lichess, then the next turn booked, until everyone has been asked. */
export const ask = internalAction({
  args: { tries: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { tries = 0 }) => {
    let left = -1;
    let trouble = false;
    let ran = false;
    try {
      ran = await politely(
        ctx,
        async () => {
          const playing = (await ctx.runQuery(internal.lichess.liveTours, {})).length > 0;
          const ids = await ctx.runQuery(internal.fide.next, {
            count: playing ? WHILE_PLAYING : PER_TURN,
            now: Date.now(),
          });
          if (!ids) return;
          const answers: Infer<typeof answer>[] = [];
          let refused = false;
          for (const id of ids) {
            await pause(1000);
            const response = await fetch(`https://lichess.org/api/fide/player/${id}`, {
              headers: { Accept: "application/json", "User-Agent": AGENT },
            }).catch(() => null);
            if (response?.status === 429) {
              refused = true;
              break;
            }
            // Not answered, or Lichess in trouble: what was answered is kept, the rest waits.
            if (!response || response.status >= 500) {
              trouble = true;
              break;
            }
            // Not a player Lichess knows (any more): left out.
            const raw = response.ok
              ? ((await response.json().catch(() => null)) as LichessFidePlayer | null)
              : null;
            const found = raw?.id === id ? foundOf(raw) : null;
            answers.push({ id, ...(found && { found }) });
          }
          // What the record of games says of each, all at once: it is Kiming's own, not Lichess.
          if (answers.some((a) => a.found)) {
            const manifests = await Promise.all(
              RECORD.map((root) => recordFile<HistoryManifest>(historyKeys.players(root))),
            );
            await Promise.all(
              answers.map(async (a) => {
                const played = a.found && (await playedOf(a.found, manifests));
                if (a.found && played) a.found.played = played;
              }),
            );
          }
          left = answers.length
            ? await ctx.runMutation(internal.fide.note, { answers })
            : ids.length;
          if (refused) throw new Refused();
        },
        (PER_TURN + 10) * 2_000,
      );
    } catch (error) {
      // Whatever went wrong, the refresh carries on a little later, until it is too old (`next`).
      console.error("FIDE top: a turn failed.", error);
      await ctx.scheduler.runAfter(5 * 60_000, internal.fide.ask, {});
      return null;
    }
    if (!ran) {
      // Another chess job has the turn, or Lichess asked for quiet: soon again, and after many
      // tries a little later.
      const wait = tries < TRIES ? 5_000 + Math.random() * 5_000 : 5 * 60_000;
      await ctx.scheduler.runAfter(wait, internal.fide.ask, {
        tries: tries < TRIES ? tries + 1 : 0,
      });
      return null;
    }
    if (left === 0 || left === -1) return null;
    await ctx.scheduler.runAfter(trouble ? 5 * 60_000 : GAP, internal.fide.ask, {});
    return null;
  },
});
