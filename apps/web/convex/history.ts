import { namedTerms, searchTerms } from "@bearing/domain";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { patchShown } from "./changes";
import { unread, withPicture } from "./ingest";
import { personOfNote } from "./validators";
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
  person: v.optional(personOfNote),
});

/** A value as text with its fields in order, so that two writings of it compare equal. */
function stable(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(stable).join(",")}]`;
  if (x && typeof x === "object")
    return `{${Object.keys(x)
      .filter((k) => (x as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((x as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(x ?? null);
}

/** The same value, whatever the order its fields were written in. */
const same = (a: unknown, b: unknown) => stable(a) === stable(b);

/** A person's fields in one order, without the ones left out. */
function tidyPerson(p: typeof personOfNote.type | undefined) {
  if (!p) return undefined;
  return {
    q: p.q,
    aka: p.aka,
    fame: p.fame,
    ...(p.image && { image: p.image }),
    ...(p.credit && { credit: p.credit }),
    ...(p.born && { born: p.born }),
    ...(p.died && { died: p.died }),
  };
}

/**
 * Chess players of the archive and chess people of note, made findable: the importer's
 * `search.jsonl` (the FIDE players with ten games or more in Lichess's broadcasts, and everyone
 * Wikidata knows as a chess player with a Wikipedia article: `fide-<id>`, or `wd-<QID>` for the
 * great players of before FIDE's ids), as slim rows of `finds` and nothing else.
 *
 * A player Kiming already has as a competitor keeps their row's own words and record; a person
 * of note among them is given their other names (`person`) beside it, and those names become
 * words of the row. A competitor without a picture is given the person's picture from Commons
 * (as `wikidata.pictures` would, whose daily sweep through the store reaches a few thousand
 * players a day), and its colour is read. A row whose words and fields are already right is not
 * written again.
 * Internal: only the owner runs it, a batch at a time, with the importer's script
 * (`pnpm --filter @bearing/history history convex`).
 */
export const loadPlayers = internalMutation({
  args: { rows: v.array(row) },
  returns: v.object({
    written: v.number(),
    kept: v.number(),
    same: v.number(),
    pictured: v.optional(v.number()),
  }),
  handler: async (ctx, { rows }) => {
    if (rows.length > LOAD) throw new Error(`At most ${LOAD} rows a run.`);
    let written = 0;
    let kept = 0;
    let unchanged = 0;
    const pictured: string[] = [];
    for (const r of rows) {
      // A FIDE player, a person of Wikidata, or a player of Lumbra's Gigabase known by name
      // alone with a hundred games or more (`name-<slug>`, as their page is addressed).
      if (!/^(fide-\d+|wd-Q\d+|name-[a-z0-9-]{3,90})$/.test(r.key))
        throw new Error(`Not a chess player: ${r.key}`);
      const competitor = await ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", r.key))
        .first();
      const find = await ctx.db
        .query("finds")
        .withIndex("by_key", (q) => q.eq("key", r.key))
        .first();
      const person = tidyPerson(r.person);
      const named = person ? namedTerms([r.name, ...person.aka]) : undefined;
      if (competitor) {
        // Their own record stays theirs; only the names they go by are added, and a picture
        // where they have none.
        kept++;
        if (competitor.doc.kind === "player" && !competitor.doc.image && person?.image) {
          const doc = withPicture(competitor.doc, person.image, person.credit);
          await patchShown(ctx, "competitors", competitor, { doc });
          if (unread(doc)) pictured.push(r.key);
        }
        const terms = searchTerms(competitor.doc, person?.aka);
        if (find?.terms === terms && same(find.person, person) && find.named === named) {
          unchanged++;
          continue;
        }
        if (find) await ctx.db.patch("finds", find._id, { terms, person, named });
        else
          await ctx.db.insert("finds", {
            key: r.key,
            terms,
            ...(person && { person }),
            ...(named && { named }),
          });
        written++;
        continue;
      }
      const chess = {
        name: r.name,
        handle: r.handle,
        ...(r.title && { title: r.title }),
        ...(r.country && { country: r.country }),
        games: r.games,
      };
      const terms = searchTerms(archivePlayer(r.key, chess), person?.aka);
      if (
        find?.terms === terms &&
        same(find.chess, chess) &&
        same(find.person, person) &&
        find.named === named
      ) {
        unchanged++;
        continue;
      }
      if (find) await ctx.db.patch("finds", find._id, { terms, chess, person, named });
      else
        await ctx.db.insert("finds", {
          key: r.key,
          terms,
          chess,
          ...(person && { person }),
          ...(named && { named }),
        });
      written++;
    }
    // The new pictures have their colour read straight away, as `wikidata.setPictures` does.
    if (pictured.length)
      await ctx.scheduler.runAfter(0, internal.photoColoursRead.read, { keys: pictured });
    return {
      written,
      kept,
      same: unchanged,
      ...(pictured.length && { pictured: pictured.length }),
    };
  },
});
