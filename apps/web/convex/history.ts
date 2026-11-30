import { searchTerms } from "@bearing/domain";
import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { archivePlayer } from "./world";

/** Rows one run takes at most: a batch of the importer's list. */
const LOAD = 300;

const row = v.object({
  key: v.string(),
  name: v.string(),
  handle: v.string(),
  title: v.optional(v.string()),
  country: v.optional(v.string()),
  games: v.number(),
});

/**
 * Chess players of the archive, made findable: the FIDE players with ten games or more in
 * Lichess's broadcasts (the importer's `search.jsonl`), as slim rows of `finds` and nothing
 * else. A player Kiming already has as a competitor keeps their own row untouched; a row whose
 * words and numbers are already right is not written again. Internal: only the owner runs it,
 * a batch at a time, with the importer's script (`pnpm --filter @bearing/history convex`).
 */
export const loadPlayers = internalMutation({
  args: { rows: v.array(row) },
  returns: v.object({ written: v.number(), kept: v.number(), same: v.number() }),
  handler: async (ctx, { rows }) => {
    if (rows.length > LOAD) throw new Error(`At most ${LOAD} rows a run.`);
    let written = 0;
    let kept = 0;
    let same = 0;
    for (const r of rows) {
      if (!/^fide-\d+$/.test(r.key)) throw new Error(`Not a FIDE player: ${r.key}`);
      const competitor = await ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", r.key))
        .first();
      const find = await ctx.db
        .query("finds")
        .withIndex("by_key", (q) => q.eq("key", r.key))
        .first();
      if (competitor) {
        kept++;
        continue;
      }
      const chess = {
        name: r.name,
        handle: r.handle,
        ...(r.title && { title: r.title }),
        ...(r.country && { country: r.country }),
        games: r.games,
      };
      const terms = searchTerms(archivePlayer(r.key, chess));
      const had = find?.chess;
      if (
        find?.terms === terms &&
        had?.name === chess.name &&
        had.handle === chess.handle &&
        had.title === chess.title &&
        had.country === chess.country &&
        had.games === chess.games
      ) {
        same++;
        continue;
      }
      if (find) await ctx.db.patch("finds", find._id, { terms, chess });
      else await ctx.db.insert("finds", { key: r.key, terms, chess });
      written++;
    }
    return { written, kept, same };
  },
});
