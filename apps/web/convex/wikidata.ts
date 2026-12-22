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
import { patchShown } from "./changes";
import { unread, withPicture } from "./ingest";

/**
 * Pictures of players that no other source has, from Wikidata and Wikimedia Commons: chess
 * players by their FIDE number, players of the team games and Trackmania by their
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

/** Players of one game read in one run, onwards from where the last run stopped. */
const SCAN = 3000;
const CURSOR = "wd-cursor:";

/**
 * The players without a picture who have not been looked up on Wikidata yet. Each game's
 * players are read in the order they came into the store, from where the last run stopped
 * (`wd-cursor:<game>`), a few thousand at a time: the store holds far more than one read can.
 * They are read one after another and no further than the run can ask about.
 */
export const wanting = internalQuery({
  args: {},
  returns: v.object({
    wanted: v.array(v.object({ key: v.string(), kind: v.string(), id: v.string() })),
    cursors: v.array(v.object({ game: v.string(), at: v.number() })),
  }),
  handler: async (ctx) => {
    const out: { key: string; kind: string; id: string }[] = [];
    const cursors: { game: string; at: number }[] = [];
    for (const game of [
      "chess",
      "cs2",
      "lol",
      "rocket-league",
      "trackmania",
      "valorant",
      "dota2",
      "r6siege",
    ] as const) {
      if (out.length >= PER_RUN) break;
      const held = await ctx.db
        .query("digests")
        .withIndex("by_key", (q) => q.eq("key", `${CURSOR}${game}`))
        .first();
      const from = Number(held?.hash ?? 0);
      const rows = ctx.db
        .query("competitors")
        .withIndex("by_doc_discipline", (q) =>
          q.eq("doc.discipline", game).gt("_creationTime", from),
        );
      let reached = from;
      let read = 0;
      for await (const { key, doc, _creationTime } of rows) {
        if (out.length >= PER_RUN || read++ >= SCAN) break;
        reached = _creationTime;
        if (doc.kind !== "player" || doc.image) continue;
        const wanted =
          game === "chess"
            ? key.startsWith("fide-")
              ? { key, kind: "fide", id: key.slice(5) }
              : null
            : (() => {
                const page = liquipediaPage(game, doc.handle);
                return page ? { key, kind: "liquipedia", id: page } : null;
              })();
        if (!wanted) continue;
        const asked = await ctx.db
          .query("digests")
          .withIndex("by_key", (q) => q.eq("key", `${ASKED}${key}`))
          .first();
        if (!asked) out.push(wanted);
      }
      if (reached !== from) cursors.push({ game, at: reached });
    }
    return { wanted: out, cursors };
  },
});

/** What was found, and who was asked about, so that nobody is asked twice. */
export const setPictures = internalMutation({
  args: {
    found: v.array(v.object({ key: v.string(), image: v.string(), credit: v.string() })),
    asked: v.array(v.string()),
    /** Each game's players have been read up to here: the next run carries on after it. */
    cursors: v.optional(v.array(v.object({ game: v.string(), at: v.number() }))),
  },
  returns: v.null(),
  handler: async (ctx, { found, asked, cursors }) => {
    for (const { game, at } of cursors ?? []) {
      const key = `${CURSOR}${game}`;
      const row = await ctx.db
        .query("digests")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      if (!row) await ctx.db.insert("digests", { key, hash: String(at) });
      else await ctx.db.patch("digests", row._id, { hash: String(at) });
    }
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
      await patchShown(ctx, "competitors", row, { doc });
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
    const { wanted, cursors } = await ctx.runQuery(internal.wikidata.wanting, {});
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
      // An answer cut short says nothing about anyone: they would never be asked about again.
      const answer = await response.json().catch(() => null);
      if (!answer?.results) return null;
      const files = readPictures(answer);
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
        if (!info?.query) return null;
        for (const [file, picture] of Object.entries(readCommons(info)))
          for (const key of byFile.get(file) ?? []) found.push({ key, ...picture });
      }
      await ctx.runMutation(internal.wikidata.setPictures, {
        found,
        asked: batch.map((w) => w.key),
      });
    }
    // Everyone read was asked about: the next run reads on from here.
    await ctx.runMutation(internal.wikidata.setPictures, { found: [], asked: [], cursors });
    return null;
  },
});
