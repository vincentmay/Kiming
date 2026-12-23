import type { Infer } from "convex/values";
import { DAY } from "@bearing/domain/days";
import {
  afterGame,
  isFideId,
  isOnlineEvent,
  LIVE_VIEWS,
  type LiveGame,
  type LivePlace,
  livePlaces,
  liveShown,
  type LiveState,
  type LiveView,
  rankPlaces,
  speedOf,
} from "@bearing/domain/predict";
import type { Doc } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { same } from "../compare";
import { endOf, isBoard } from "../ratings/forecasts";
import { rowOf } from "../rows";
import { type competitor, fidePlayer, type match } from "../validators";

/**
 * Kiming's live chess rating (docs/research/RATINGS-V2.md §8; the owner's decisions 13b, 14b,
 * 15a): FIDE's rating of each time control, made live by every rated game the store reads, and
 * the overall view. The model is the domain's (`predict/chess-live.ts`); this keeps its state.
 *
 * - **When a game is over** (`noteLive`, called by `lichess.store` for the rounds it has just
 *   read): both players' rows are read and written again. Only FIDE-identified players, only
 *   games with a FIDE rating, never an online event (§8.6), never a game first read more than two
 *   weeks after it was played (the lists it was rated against have changed since). If either
 *   player is on a live table, or now belongs there, the one row of tables is moved too.
 * - **Once a day** (`rebuild`, cron "chess live tables"): the tables put together afresh from
 *   the indexes, so that whoever went inactive (§8.7: no game in the control for a year) leaves
 *   them and whoever passed the last place is in. When FIDE's top lists are new (`fide.ts`,
 *   monthly), every player on them is given FIDE's rating as the start of a control Kiming has no
 *   list in, and counts as active in each list they are on.
 *
 * Cost. A game over: two reads and two writes; with a player of the tables, one read and one
 * write more per read of a round (not per game). On a day of the big events, about 600 rated
 * games: about 1,200 reads and 1,200 writes, and some dozens of the tables. The daily job: one
 * read of FIDE's lists and of the tables, 200 rows of each of the four indexes, a competitor
 * row per player of the tables (about 250): about 1,050 reads and a write of the tables if they
 * changed; on the day after FIDE's lists are new, about 170 reads and writes more. The screens:
 * the Rankings read the one row of tables; a player's or a game's page one or two rows.
 */

type MatchDoc = Infer<typeof match>;

type Competitor = Infer<typeof competitor>;

type Event = Doc<"tournaments">["doc"];

export type Row = Doc<"chessLive">;

export type Player = Infer<typeof fidePlayer>;

/** Places the tables show, and keep: the rest makes room for whoever climbs between two days. */
export const SHOWN = 100;

export const KEPT = 120;

/** A game first read longer than this after it was played is not counted. */
const RECENT = 14 * DAY;

export const INDEX: Record<LiveView, "by_standard" | "by_rapid" | "by_blitz" | "by_overall"> = {
  standard: "by_standard",
  rapid: "by_rapid",
  blitz: "by_blitz",
  overall: "by_overall",
};

/** The names of the games that decide a level match, played quicker than those before them. */
const DECIDER = /armageddon|tie-?break|play-?off|sudden death/i;

/** A game whose name says it was played at another speed than the event's. */
const otherSpeed = (label: string, speed: LiveGame["speed"]) =>
  DECIDER.test(label) || (/blitz|bullet|rapid/i.test(label) && speedOf(label) !== speed);

/**
 * The games a match's row now counts for the live rating: those it has just said are over (or
 * was first written with), between two FIDE players, at an event over the board, with at least
 * one FIDE rating, played in the last two weeks. A round's board is one game; a match of many
 * games (for the world title) is one row, and gives each of its games as it ends. Its tie-breaks
 * do not count: the broadcast gives the players' ratings at the event's own speed alone.
 */
export function fedOf(
  before: MatchDoc | undefined,
  after: MatchDoc,
  event: Event,
  ratings: ReadonlyMap<string, number>,
  now: number,
): LiveGame[] {
  if (event.discipline !== "chess" || after.sides.length !== 2 || after.withdrawn) return [];
  if (isOnlineEvent(`${event.name} ${event.series ?? ""}`)) return [];
  const ids = after.sides.map((s) => s.competitorId);
  if (!isFideId(ids[0]) || !isFideId(ids[1]) || ids[0] === ids[1]) return [];
  const alone = isBoard(after);
  if (alone && (!endOf(after) || (before && endOf(before)))) return [];
  const speed = speedOf(event.name, event.timeControl?.speed);
  // A match's games are known by where the source keeps them, which a later one does not move.
  const had = new Set(
    (before?.games ?? []).flatMap((g) => (g.ref && g.winner !== undefined ? [g.ref] : [])),
  );
  return after.games.flatMap((g): LiveGame[] => {
    if (g.winner === undefined || g.status !== "finished" || g.detail === "Forfeit") return [];
    if (!alone && (!g.ref || had.has(g.ref))) return [];
    if (!alone && otherSpeed(g.label, speed)) return [];
    const at = Date.parse((alone ? undefined : g.startedAt) ?? after.scheduledAt);
    if (!Number.isFinite(at) || now - at > RECENT) return [];
    const white = g.firstSide === 1 ? 1 : 0;
    const [w, b] = white === 0 ? [ids[0]!, ids[1]!] : [ids[1]!, ids[0]!];
    const whiteRating = ratings.get(w);
    const blackRating = ratings.get(b);
    if (whiteRating === undefined && blackRating === undefined) return [];
    return [
      {
        white: w,
        black: b,
        whiteRating,
        blackRating,
        speed,
        score: g.winner === "draw" ? 0.5 : g.winner === white ? 1 : 0,
        at,
      },
    ];
  });
}

/** The FIDE rating each player of a broadcast was given in it. */
export function ratingsOf(competitors: readonly Competitor[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of competitors)
    if (c.kind === "player" && c.rating?.system === "FIDE" && c.rating.value > 0)
      out.set(c.id, c.rating.value);
  return out;
}

export async function liveOf(ctx: MutationCtx, player: string): Promise<Row | null> {
  return ctx.db
    .query("chessLive")
    .withIndex("by_player", (q) => q.eq("player", player))
    .first();
}

/** Write a player's state where it changed; says whether it did. */
export async function put(
  ctx: MutationCtx,
  player: string,
  row: Row | null,
  lists: LiveState,
  now: number,
): Promise<boolean> {
  const shown = liveShown(lists, now);
  const fields = {
    lists,
    standard: shown.standard,
    rapid: shown.rapid,
    blitz: shown.blitz,
    overall: shown.overall,
  };
  if (row) {
    const { lists: l, standard, rapid, blitz, overall } = row;
    if (same({ lists: l, standard, rapid, blitz, overall }, fields)) return false;
    await ctx.db.patch("chessLive", row._id, { ...fields, at: now });
  } else await ctx.db.insert("chessLive", { player, ...fields, at: now });
  return true;
}

/** A player as the tables show them, from the store's record. */
export function playerOf(doc: Competitor | undefined, id: string): Player | undefined {
  if (doc?.kind !== "player") return undefined;
  return {
    id,
    name: doc.name || doc.handle,
    ...(doc.title && { title: doc.title }),
    ...(doc.country && { country: doc.country }),
    ...(doc.image && { image: doc.image }),
  };
}

/**
 * Count the games a read of rounds found over (`fedOf`), in the order they were played, and move
 * the tables for the players among them who are on them or now belong there. `who` are the
 * broadcast's players, for a newcomer's name on the tables. Never stops the write it rides on.
 */
export async function noteLive(
  ctx: MutationCtx,
  games: LiveGame[],
  who: readonly Competitor[],
): Promise<void> {
  if (!games.length) return;
  try {
    const now = Date.now();
    const states = new Map<string, { row: Row | null; state: LiveState }>();
    const stateOf = async (player: string) => {
      let s = states.get(player);
      if (!s) {
        const row = await liveOf(ctx, player);
        s = { row, state: (row?.lists as LiveState | undefined) ?? {} };
        states.set(player, s);
      }
      return s;
    };
    for (const game of [...games].sort((a, b) => a.at - b.at)) {
      const w = await stateOf(game.white);
      const b = await stateOf(game.black);
      [w.state, b.state] = afterGame(w.state, b.state, game);
    }
    const moved: { player: string; state: LiveState }[] = [];
    for (const [player, { row, state }] of states)
      if (await put(ctx, player, row, state, now)) moved.push({ player, state });
    if (moved.length) await moveTables(ctx, moved, who, now);
  } catch (error) {
    console.error(`live rating: ${String(error)}`);
  }
}

/** The tables with these players' new ratings: in, out, or moved, where they belong. */
async function moveTables(
  ctx: MutationCtx,
  moved: { player: string; state: LiveState }[],
  who: readonly Competitor[],
  now: number,
) {
  const top = await ctx.db.query("chessLiveTop").first();
  // Before the first daily job there are no tables to move.
  if (!top) return;
  const ids = new Set(moved.map((m) => m.player));
  const next = Object.fromEntries(
    LIVE_VIEWS.map((view) => {
      const fresh = livePlaces(moved, view, now, moved.length);
      const kept = top[view].filter((p) => !ids.has(p.id));
      const last = kept.length >= KEPT ? kept[kept.length - 1]!.rating : -Infinity;
      return [view, rankPlaces([...kept, ...fresh.filter((p) => p.rating >= last)], KEPT)];
    }),
  ) as Record<LiveView, LivePlace[]>;
  const on = new Set(LIVE_VIEWS.flatMap((view) => next[view].map((p) => p.id)));
  const known = new Map(top.players.map((p) => [p.id, p]));
  const docs = new Map(who.map((c) => [c.id, c]));
  const players: Player[] = [];
  for (const id of on) {
    let p = known.get(id) ?? playerOf(docs.get(id), id);
    if (!p) {
      // New to the tables, in a broadcast whose players were the same as at the last read.
      const c = await rowOf(ctx, "competitors", id);
      p = playerOf(c?.doc, id);
    }
    if (p) players.push(p);
  }
  const doc = { ...next, players };
  if (
    same(doc, {
      standard: top.standard,
      rapid: top.rapid,
      blitz: top.blitz,
      overall: top.overall,
      players: top.players,
    })
  )
    return;
  await ctx.db.patch("chessLiveTop", top._id, { ...doc, at: now });
}
