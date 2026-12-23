import type { Infer } from "convex/values";
import { searchTerms } from "@bearing/domain";
import { hostsPart } from "@bearing/domain/organizers";
import { internal } from "../../_generated/api";
import type { MutationCtx } from "../../_generated/server";
import { same } from "../compare";
import { noteMatch } from "../ratings/forecasts";
import { rowOf } from "../rows";
import { seasonPart } from "../seasons/part";
import type { competitor, match, stint, tournament } from "../validators";
import { insertShown, patchShown } from "./changes";
import { writeEvent } from "./events";
import { keepDetail } from "./matches";
import { keepFound, keepPicture, putTerms, unread } from "./players";

/**
 * What a source hands over (`ingest.put`), written a kind at a time over what the store has: what
 * other sources found out is kept, and a row that has not changed is not written.
 */

/**
 * Teams and players. Of an event long over (`past`) only the ones the store lacks are written:
 * the others are left as they are now.
 */
export async function putCompetitors(
  ctx: MutationCtx,
  competitors: Infer<typeof competitor>[],
  past: boolean | undefined,
) {
  const fresh: string[] = [];
  for (const doc of competitors) {
    const row = await rowOf(ctx, "competitors", doc.id);
    // A picture another source found for a player (Wikidata, Lichess) is kept when this
    // source has none, and so is the colour read from the picture.
    const found = keepFound(doc, row?.doc);
    const kept =
      found.kind === "player"
        ? keepPicture(found, row?.doc.kind === "player" ? row.doc : found)
        : found;
    // An event long over leaves a team or player already here as it is now.
    const written = !row || (!past && !same(row.doc, kept));
    if (!row) await insertShown(ctx, "competitors", { key: doc.id, doc: kept });
    else if (written) await patchShown(ctx, "competitors", row, { doc: kept });
    // The words it is found by, where its names may have changed.
    if (!row || (written && searchTerms(row.doc) !== searchTerms(kept))) await putTerms(ctx, kept);
    if (written && unread(kept)) fresh.push(doc.id);
  }
  // New pictures have their colour read straight away.
  if (fresh.length)
    await ctx.scheduler.runAfter(0, internal.photoColoursRead.read, { keys: fresh });
}

/** Who plays where, and since when; of an event long over (`past`) only what the store lacks. */
export async function putStints(
  ctx: MutationCtx,
  stints: Infer<typeof stint>[],
  past: boolean | undefined,
) {
  for (const doc of stints) {
    const row = await rowOf(ctx, "stints", doc.id);
    // Since when, where another source has found it out, is kept.
    const kept =
      row && !doc.from && row.doc.from
        ? { ...doc, from: row.doc.from, ...(row.doc.fromBy && { fromBy: row.doc.fromBy }) }
        : doc;
    if (!row) await insertShown(ctx, "stints", { key: doc.id, doc });
    else if (!past && !same(row.doc, kept)) await patchShown(ctx, "stints", row, { doc: kept });
  }
}

/** Matches, `minor` those of an event of tier C or D, with the event where it is handed over too. */
export async function putMatches(
  ctx: MutationCtx,
  matches: Infer<typeof match>[],
  minor: true | undefined,
  event: Infer<typeof tournament> | undefined,
) {
  for (const fresh of matches) {
    const row = await rowOf(ctx, "matches", fresh.id);
    const doc = keepDetail(row?.doc, fresh);
    const live = doc.status === "live";
    const at = Date.parse(doc.scheduledAt);
    if (!row) await insertShown(ctx, "matches", { key: doc.id, live, at, minor, doc });
    else if (!same(row.doc, doc) || row.minor !== minor)
      await patchShown(ctx, "matches", row, { live, at, minor, doc });
    // The chance shown before it is kept as it begins, and scored once it is over.
    if (!row || !same(row.doc, doc)) await noteMatch(ctx, row?.doc, doc, event);
  }
}

/** An event, with what Kiming itself knows of it and what another source filled in more fully. */
export async function putEvent(ctx: MutationCtx, doc: Infer<typeof tournament>) {
  const row = await rowOf(ctx, "tournaments", doc.id);
  // The step of a season the event is, or the one it was given before (`seasons.ts`).
  Object.assign(doc, seasonPart(doc, row?.doc));
  // Who runs it: Kiming's own rules (`organizers.ts`).
  const hosts = hostsPart(doc);
  doc.organizer = hosts.organizer;
  if (hosts.hosts) doc.hosts = hosts.hosts;
  else delete doc.hosts;
  // Places and prize money that another source filled in more fully are kept.
  const old = row?.doc.placements;
  const fuller =
    old &&
    (old.length > (doc.placements?.length ?? 0) ||
      (old.some((p) => p.prize) && !doc.placements?.some((p) => p.prize)));
  if (row && fuller) {
    doc.placements = old;
    doc.prize ??= row.doc.prize;
  }
  await writeEvent(ctx, row, doc);
}
