"use node";

import { gunzipSync, gzipSync } from "node:zlib";
import {
  type PerfMap,
  type PlayerPerformance,
  WINDOW_DAYS,
  performanceOf,
} from "@bearing/domain/performance";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { type ActionCtx, internalAction } from "./_generated/server";
import { META } from "./performance";
import type { performanceRow } from "./validators";

/**
 * "How they played", worked out once a day (PLAYER-RATINGS.md §7.2, §8.1 phase 3): every League
 * and Dota 2 player's statistics over the last 12 months, from `perfMaps`, into `performance`.
 *
 * Cheap on purpose (Convex's free plan). The maps of the window are kept as a gzipped copy in file
 * storage (`performance` in `ratingMeta`), with the rows as they were last written. A run reads
 * the copy, the maps written since the last run (`performance.changed`, by `seen`), works out
 * every player afresh in memory, and writes only the rows that changed, and deletes the rows of
 * players with no map left in the window. Only where the copy is missing is it built from the
 * table (`performance.window`).
 *
 * Per run, in a usual day: one meta row, the day's new maps (tens of rows, about 1.5 KB each), one
 * file read and one file write (about 1–2 MB gzipped with a year of both games' history), and for
 * each changed row one index read and one write: the players who played that day, and those whose
 * percentile moved by a point (tens to a few hundred). The first run after the history is loaded
 * reads every map of the window once (some 10,000–25,000 rows) and writes every row.
 */

const DAY = 86_400_000;
/** Each look for new maps reaches back a little, for a write still under way at the last run. */
const OVERLAP = 60 * 60 * 1000;
const PAGE = 400;
const WRITE = 200;

type Row = typeof performanceRow.type;

interface Copy {
  maps: PerfMap[];
  /** Each row as last written, as JSON, by `<game>|<who>`. */
  rows: Record<string, string>;
}

async function readCopy(ctx: ActionCtx, file: Id<"_storage">): Promise<Copy | null> {
  const blob = await ctx.storage.get(file);
  if (!blob) return null;
  try {
    return JSON.parse(gunzipSync(Buffer.from(await blob.arrayBuffer())).toString("utf8")) as Copy;
  } catch {
    return null;
  }
}

interface Meta {
  key: string;
  at: number;
  file?: Id<"_storage">;
  mark?: number;
}
interface Page {
  page: PerfMap[];
  isDone: boolean;
  continueCursor: string;
}
interface Outcome {
  maps: number;
  read: number;
  players: number;
  written: number;
  gone: number;
  rebuilt: boolean;
}

/** Every page of `performance.changed` or `performance.window`. */
async function readAll(read: (cursor: string | null) => Promise<Page>): Promise<PerfMap[]> {
  const out: PerfMap[] = [];
  let cursor: string | null = null;
  do {
    const found = await read(cursor);
    out.push(...found.page);
    cursor = found.isDone ? null : found.continueCursor;
  } while (cursor);
  return out;
}

const rowOf = ({ from: _from, to: _to, ...p }: PlayerPerformance): Row => p;

export const recompute = internalAction({
  args: {},
  returns: v.object({
    maps: v.number(),
    read: v.number(),
    players: v.number(),
    written: v.number(),
    gone: v.number(),
    rebuilt: v.boolean(),
  }),
  handler: async (ctx): Promise<Outcome> => {
    const none = { maps: 0, read: 0, players: 0, written: 0, gone: 0, rebuilt: false };
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return none;
    const now = Date.now();
    const from = now - (WINDOW_DAYS + 1) * DAY;
    const metas: Meta[] = await ctx.runQuery(internal.ratings.meta, {});
    const meta = metas.find((m) => m.key === META);
    const kept = meta?.file && meta.mark !== undefined ? await readCopy(ctx, meta.file) : null;
    const rebuilt = !kept;
    const opts = (cursor: string | null) => ({ numItems: PAGE, cursor });
    const fresh = kept
      ? await readAll(
          (cursor): Promise<Page> =>
            ctx.runQuery(internal.performance.changed, {
              since: meta!.mark! - OVERLAP,
              paginationOpts: opts(cursor),
            }),
        )
      : await readAll(
          (cursor): Promise<Page> =>
            ctx.runQuery(internal.performance.window, { from, paginationOpts: opts(cursor) }),
        );

    const byKey = new Map<string, PerfMap>();
    for (const m of [...(kept?.maps ?? []), ...fresh]) if (m.at >= from) byKey.set(m.key, m);
    const maps = [...byKey.values()];
    const players = [
      ...performanceOf(maps, "lol", now),
      ...performanceOf(maps, "dota2", now),
    ].map(rowOf);

    const before = kept?.rows ?? {};
    const rows: Record<string, string> = {};
    const changed: Row[] = [];
    for (const row of players) {
      const key = `${row.game}|${row.who}`;
      const text = JSON.stringify(row);
      rows[key] = text;
      if (before[key] !== text) changed.push(row);
    }
    const gone = Object.keys(before)
      .filter((key) => !(key in rows))
      .map((key) => {
        const [game, ...who] = key.split("|");
        return { game: game as Row["game"], who: who.join("|") };
      });
    for (let i = 0; i < Math.max(changed.length, gone.length); i += WRITE)
      await ctx.runMutation(internal.performance.put, {
        rows: changed.slice(i, i + WRITE),
        gone: gone.slice(i, i + WRITE),
      });

    const copy: Copy = { maps, rows };
    const file = await ctx.storage.store(
      new Blob([gzipSync(Buffer.from(JSON.stringify(copy)))], { type: "application/gzip" }),
    );
    await ctx.runMutation(internal.ratings.putMeta, { key: META, at: now, file, mark: now });
    return {
      maps: maps.length,
      read: fresh.length,
      players: players.length,
      written: changed.length,
      gone: gone.length,
      rebuilt,
    };
  },
});
