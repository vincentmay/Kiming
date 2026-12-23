import type { Infer } from "convex/values";
import { pictureKey, readablePicture, searchTerms } from "@bearing/domain";
import type { MutationCtx } from "../../_generated/server";
import { rowOf } from "../rows";
import { competitor } from "../validators";

type PlayerDoc = Extract<Infer<typeof competitor>, { kind: "player" }>;

/**
 * The colour read from a player's picture, kept only while it is still that picture. A picture
 * that cannot be read is marked as read at once, so that nobody asks its host for it; any other
 * new picture is left without a colour, to be read (`photoColours.ts`). No picture, no colour.
 */
function withColourOf(doc: PlayerDoc, kept: PlayerDoc["photoColour"]): PlayerDoc {
  const { photoColour: _, ...rest } = doc;
  const key = pictureKey(rest.image);
  if (!rest.image || !key) return rest;
  if (kept?.from === key) return { ...rest, photoColour: kept };
  return readablePicture(rest.image) ? rest : { ...rest, photoColour: { from: key } };
}

/**
 * A player written again keeps what other sources found for them: the picture, where the new
 * copy has none, and the colour read from that picture while it is still the same picture.
 */
export function keepPicture(fresh: PlayerDoc, before: PlayerDoc): PlayerDoc {
  const kept: PlayerDoc =
    !fresh.image && before.image
      ? { ...fresh, image: before.image, imageCredit: before.imageCredit }
      : fresh;
  return withColourOf(kept, before.photoColour);
}

/**
 * What other jobs found out about a team or player that its source does not say, kept when the
 * source writes it again: a team's organisation (`seasons.linkOrgs`), a driver's country
 * (`nadeo.countries`).
 */
export function keepFound(
  fresh: Infer<typeof competitor>,
  before: Infer<typeof competitor> | undefined,
): Infer<typeof competitor> {
  if (fresh.kind === "team" && before?.kind === "team" && !fresh.orgId && before.orgId)
    return { ...fresh, orgId: before.orgId };
  if (fresh.kind === "player" && before?.kind === "player" && !fresh.country && before.country)
    return { ...fresh, country: before.country };
  return fresh;
}

/**
 * The words a team or player is found by (`finds`), written where they changed: with every
 * write of a competitor whose handle or name may have changed. Other names a person of note
 * goes by stay among them.
 */
export async function putTerms(ctx: MutationCtx, doc: Infer<typeof competitor>) {
  const row = await rowOf(ctx, "finds", doc.id);
  // A person of note keeps the other names they go by (`history:loadPlayers`).
  const terms = searchTerms(doc, row?.person?.aka);
  if (!row) await ctx.db.insert("finds", { key: doc.id, terms });
  else if (row.terms !== terms) await ctx.db.patch("finds", row._id, { terms });
}

/** A player with a new picture: the colour read from the one before goes with it. */
export function withPicture(doc: PlayerDoc, image: string, imageCredit?: string): PlayerDoc {
  return withColourOf({ ...doc, image, imageCredit }, doc.photoColour);
}

/** Whether a player's picture is still to be read for its colour. */
export function unread(doc: Infer<typeof competitor>): boolean {
  return doc.kind === "player" && !!doc.image && !doc.photoColour;
}
