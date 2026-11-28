import {
  WIKIDATA_SPARQL,
  type WikidataKey,
  commonsInfoUrl,
  liquipediaPage,
  picturesQuery,
  readCommons,
  readPictures,
} from "@bearing/domain/wikidata";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery } from "./_generated/server";
import { unread, withPicture } from "./ingest";

/**
 * Pictures of players that no other source has, from Wikidata and Wikimedia Commons: chess
 * players by their FIDE number, Counter-Strike, Rocket League and Trackmania players by their
 * Liquipedia page. Commons pictures are freely licensed, and each is shown with who took it and
 * its licence. Once a day, for the players still without a picture who have not been looked up
 * yet; each player is asked about once.
 *
 * Wikidata asks for one query at a time and a User-Agent that names the tool; Commons the same.
 */

const AGENT = {
  "User-Agent": "Kiming/1.0 (https://kiming.vincentmay.com; non-commercial)",
  Accept: "application/json",
};
/** People asked about in one query, and in one run. */
const BATCH = 200;
const PER_RUN = 1200;
const ASKED = "wd:";

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The players without a picture who have not been looked up on Wikidata yet. */
export const wanting = internalQuery({
  args: {},
  returns: v.array(v.object({ key: v.string(), kind: v.string(), id: v.string() })),
  handler: async (ctx) => {
    const asked = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", ASKED).lt("key", `${ASKED}￿`))
      .take(16000);
    const done = new Set(asked.map((row) => row.key.slice(ASKED.length)));
    const out: { key: string; kind: string; id: string }[] = [];
    for (const game of ["chess", "cs2", "rocket-league", "trackmania"] as const) {
      const rows = await ctx.db
        .query("competitors")
        .withIndex("by_doc_discipline", (q) => q.eq("doc.discipline", game))
        .take(6000);
      for (const { key, doc } of rows) {
        if (doc.kind !== "player" || doc.image || done.has(key)) continue;
        if (game === "chess") {
          if (key.startsWith("fide-")) out.push({ key, kind: "fide", id: key.slice(5) });
          continue;
        }
        const page = liquipediaPage(game, doc.handle);
        if (page) out.push({ key, kind: "liquipedia", id: page });
      }
    }
    return out.slice(0, PER_RUN);
  },
});

/** What was found, and who was asked about, so that nobody is asked twice. */
export const setPictures = internalMutation({
  args: {
    found: v.array(v.object({ key: v.string(), image: v.string(), credit: v.string() })),
    asked: v.array(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { found, asked }) => {
    const hit = new Map(found.map((f) => [f.key, f]));
    for (const key of asked) {
      const note = `${ASKED}${key}`;
      const row = await ctx.db
        .query("digests")
        .withIndex("by_key", (q) => q.eq("key", note))
        .first();
      const hash = hit.has(key) ? "found" : "none";
      if (!row) await ctx.db.insert("digests", { key: note, hash });
      else if (row.hash !== hash) await ctx.db.patch("digests", row._id, { hash });
    }
    const fresh: string[] = [];
    for (const { key, image, credit } of found) {
      const row = await ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      // A picture another source found is kept: Lichess's, PandaScore's.
      if (row?.doc.kind !== "player" || row.doc.image) continue;
      const doc = withPicture(row.doc, image, credit);
      await ctx.db.patch("competitors", row._id, { doc });
      if (unread(doc)) fresh.push(key);
    }
    // The new pictures have their colour read straight away.
    if (fresh.length)
      await ctx.scheduler.runAfter(0, internal.photoColoursRead.read, { keys: fresh });
    return null;
  },
});

export const pictures = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const wanted: { key: string; kind: string; id: string }[] = await ctx.runQuery(
      internal.wikidata.wanting,
      {},
    );
    for (let i = 0; i < wanted.length; i += BATCH) {
      const batch = wanted.slice(i, i + BATCH);
      const keys = batch.map((w) => ({ kind: w.kind, id: w.id }) as WikidataKey);
      await pause(2000);
      const response = await fetch(
        `${WIKIDATA_SPARQL}?query=${encodeURIComponent(picturesQuery(keys))}`,
        { headers: { ...AGENT, Accept: "application/sparql-results+json" } },
      ).catch(() => null);
      // Turned away or not answered: stop, and carry on tomorrow with whoever is left.
      if (!response?.ok) return null;
      const files = readPictures(await response.json().catch(() => null));
      const byFile = new Map<string, string[]>();
      for (const w of batch) {
        const file = files[`${w.kind}:${w.id}`];
        if (file) byFile.set(file, [...(byFile.get(file) ?? []), w.key]);
      }
      const found: { key: string; image: string; credit: string }[] = [];
      const names = [...byFile.keys()];
      for (let j = 0; j < names.length; j += 50) {
        await pause(1000);
        const info = await fetch(commonsInfoUrl(names.slice(j, j + 50)), { headers: AGENT })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null);
        if (!info) return null;
        for (const [file, picture] of Object.entries(readCommons(info)))
          for (const key of byFile.get(file) ?? []) found.push({ key, ...picture });
      }
      await ctx.runMutation(internal.wikidata.setPictures, {
        found,
        asked: batch.map((w) => w.key),
      });
    }
    return null;
  },
});
