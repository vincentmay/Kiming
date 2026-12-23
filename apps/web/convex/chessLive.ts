import { type Infer, v } from "convex/values";
import {
  listedIn,
  LIVE_VIEWS,
  type LivePlace,
  livePlaces,
  type LiveState,
  type LiveView,
  SPEEDS,
} from "@bearing/domain/predict";
import { internalMutation, query } from "./_generated/server";
import { INDEX, KEPT, liveOf, type Player, playerOf, put, type Row, SHOWN } from "./lib/chess/live";
import { same } from "./lib/compare";
import { rowOf } from "./lib/rows";
import { fidePlayer, livePlace, liveState } from "./lib/validators";

/** The live chess ratings the screens read, and their tables put together daily (`lib/chess/live.ts`). */

/** Rows read from each index for the daily tables. */
const READ = 200;

/** The live tables, put together afresh: once a day (cron "chess live tables"). */
export const rebuild = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    // Nothing while the deployment is on sample data.
    const source = await ctx.db.query("source").first();
    if (source?.kind !== "live" || source.loading) return null;
    const now = Date.now();
    const top = await ctx.db.query("chessLiveTop").first();
    const fide = await ctx.db
      .query("fide")
      .withIndex("by_kind", (q) => q.eq("kind", "top"))
      .first();
    const lists = fide?.kind === "top" ? fide : undefined;
    // FIDE's new lists: the start of every control Kiming has no list in, and who is listed.
    if (lists && lists.day !== top?.fideDay) {
      const seeded = new Map<string, { row: Row | null; state: LiveState }>();
      for (const speed of SPEEDS)
        for (const place of lists[speed]) {
          let s = seeded.get(place.id);
          if (!s) {
            const row = await liveOf(ctx, place.id);
            s = { row, state: (row?.lists as LiveState | undefined) ?? {} };
            seeded.set(place.id, s);
          }
          s.state = listedIn(s.state, speed, place.rating, now);
        }
      for (const [player, { row, state }] of seeded) await put(ctx, player, row, state, now);
    }
    // The candidates: the top of each index, their ratings as of today.
    const rows = new Map<string, Row>();
    for (const view of LIVE_VIEWS) {
      const best = await ctx.db.query("chessLive").withIndex(INDEX[view]).order("desc").take(READ);
      for (const row of best) rows.set(row.player, row);
    }
    const candidates = [...rows.values()].map((row) => ({
      player: row.player,
      state: row.lists as LiveState,
    }));
    // A rating that went inactive today changes the overall view kept on its row.
    for (const row of rows.values()) await put(ctx, row.player, row, row.lists as LiveState, now);
    const tables = Object.fromEntries(
      LIVE_VIEWS.map((view) => [view, livePlaces(candidates, view, now, KEPT)]),
    ) as Record<LiveView, LivePlace[]>;
    const on = [...new Set(LIVE_VIEWS.flatMap((view) => tables[view].map((p) => p.id)))];
    const fromFide = new Map((lists?.players ?? []).map((p) => [p.id, p]));
    const players: Player[] = [];
    for (const id of on) {
      const c = await rowOf(ctx, "competitors", id);
      const p = playerOf(c?.doc, id) ?? fromFide.get(id);
      if (p) players.push(p);
    }
    const doc = { ...tables, players, fideDay: lists?.day ?? top?.fideDay };
    if (!top) await ctx.db.insert("chessLiveTop", { ...doc, at: now });
    else {
      const { standard, rapid, blitz, overall, players: was, fideDay } = top;
      if (!same({ standard, rapid, blitz, overall, players: was, fideDay }, doc))
        await ctx.db.patch("chessLiveTop", top._id, { ...doc, at: now });
    }
    return null;
  },
});

const table = v.array(livePlace);

/** The live tables the Rankings show, a hundred places each; null before the first daily job. */
export const top = query({
  args: {},
  returns: v.union(
    v.null(),
    v.object({
      at: v.number(),
      standard: table,
      rapid: table,
      blitz: table,
      overall: table,
      players: v.array(fidePlayer),
    }),
  ),
  handler: async (ctx) => {
    const row = await ctx.db.query("chessLiveTop").first();
    if (!row) return null;
    const cut = (places: LivePlace[]) => places.slice(0, SHOWN);
    const shown = {
      standard: cut(row.standard),
      rapid: cut(row.rapid),
      blitz: cut(row.blitz),
      overall: cut(row.overall),
    };
    const on = new Set(LIVE_VIEWS.flatMap((view) => shown[view].map((p) => p.id)));
    return { at: row.at, ...shown, players: row.players.filter((p) => on.has(p.id)) };
  },
});

/** Players' live states, for a player's page and a game's chances: a few at a time. */
export const of = query({
  args: { players: v.array(v.string()) },
  returns: v.array(v.object({ player: v.string(), lists: liveState })),
  handler: async (ctx, { players }) => {
    const out: { player: string; lists: Infer<typeof liveState> }[] = [];
    for (const player of [...new Set(players)].slice(0, 12)) {
      const row = await ctx.db
        .query("chessLive")
        .withIndex("by_player", (q) => q.eq("player", player))
        .first();
      if (row) out.push({ player, lists: row.lists });
    }
    return out;
  },
});
