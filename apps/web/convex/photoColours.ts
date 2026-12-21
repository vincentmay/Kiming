import { pictureKey } from "@bearing/domain";
import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { patchShown } from "./changes";
import { unread } from "./ingest";

/**
 * The colour of each player's picture, read once on the server and kept on the player, where
 * their signature takes a little of it (`packages/domain/src/signature.ts`, which says what is
 * kept and what is worked out). Read here and not in each browser: there it would flicker in as
 * every picture arrived, cost every row a read of its pixels, and fail for pictures whose host
 * does not allow pages to read them. The reading itself is in `photoColoursRead.ts` (Node).
 *
 * A picture is read once. Whoever writes a new picture for a player leaves the old colour out
 * and asks for the new one to be read straight away (`ingest.put`, `lichess.setFace`,
 * `wikidata.setPictures`). The daily sweep finds whoever was missed through the `by_photo`
 * index: players with a picture and no colour, without looking at anyone else.
 */

/** Players read in one run: one picture a second, so a run is over in about four minutes. */
export const PER_RUN = 250;

/**
 * The pictures to read: those of the players named, or, for the sweep, of anyone with a
 * picture not read yet. Only players whose picture still waits are returned.
 */
export const wanting = internalQuery({
  args: { keys: v.optional(v.array(v.string())) },
  returns: v.array(v.object({ key: v.string(), image: v.string() })),
  handler: async (ctx, { keys }) => {
    const rows = [];
    if (keys) {
      for (const key of keys.slice(0, PER_RUN)) {
        const row = await ctx.db
          .query("competitors")
          .withIndex("by_key", (q) => q.eq("key", key))
          .first();
        if (row) rows.push(row);
      }
    } else {
      rows.push(
        ...(await ctx.db
          .query("competitors")
          .withIndex("by_photo", (q) =>
            q.eq("doc.kind", "player").eq("doc.photoColour.from", undefined).gt("doc.image", ""),
          )
          .take(PER_RUN)),
      );
    }
    return rows.flatMap(({ key, doc }) =>
      unread(doc) && doc.image ? [{ key, image: doc.image }] : [],
    );
  },
});

/** What was read. A picture that has changed in the meantime is left to the next read. */
export const set = internalMutation({
  args: {
    read: v.array(v.object({ key: v.string(), image: v.string(), colour: v.optional(v.string()) })),
  },
  returns: v.null(),
  handler: async (ctx, { read }) => {
    for (const { key, image, colour } of read) {
      const row = await ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      const from = pictureKey(image);
      if (row?.doc.kind !== "player" || row.doc.image !== image || !from) continue;
      const photoColour = colour ? { from, colour } : { from };
      // Every write sends the world again to every screen: one that changes nothing is skipped.
      if (JSON.stringify(row.doc.photoColour) === JSON.stringify(photoColour)) continue;
      await patchShown(ctx, "competitors", row, { doc: { ...row.doc, photoColour } });
    }
    return null;
  },
});
