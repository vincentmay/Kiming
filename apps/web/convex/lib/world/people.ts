import type { Infer } from "convex/values";
import { countryOfFederation } from "@bearing/domain/lichess";
import type { Doc as Row } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { rowOf } from "../rows";
import { competitor, stint } from "../validators";

/** Teams and players read at once: the sides of those events, and the players on the teams. */
const PEOPLE = 8000;

/** Stints of one team, as far back as the store has them: the players it has ever had. */
export const TEAM_STINTS = 150;

/**
 * The teams and players a screen may need at once: those who play in the events read, and the
 * players on those teams now, with their stints. Everyone else (an old team, a player who has
 * left, an event long over) is read by the page that shows them (`archive`), or found by name
 * (`search`). `others` are read as they are, a team without its players.
 */
export async function peopleOf(
  ctx: QueryCtx,
  keys: Iterable<string>,
  others: Iterable<string> = [],
) {
  const competitors: Competitor[] = [];
  const stints: Stint[] = [];
  const had = new Set<string>();
  const read = async (key: string) => {
    if (had.has(key) || had.size >= PEOPLE) return;
    had.add(key);
    const row = await rowOf(ctx, "competitors", key);
    if (row) competitors.push(row.doc);
  };
  for (const key of keys) await read(key);
  // A chess player has no team; every other side is a team, with its players.
  const teams = competitors.filter((c) => c.kind === "team").map((c) => c.id);
  for (const teamId of teams) {
    const rows = await ctx.db
      .query("stints")
      .withIndex("by_doc_teamId", (q) => q.eq("doc.teamId", teamId))
      .take(TEAM_STINTS);
    for (const row of rows) {
      // A stint that is over belongs to the page of the player or the team.
      if (row.doc.to) continue;
      stints.push(row.doc);
      await read(row.doc.playerId);
    }
  }
  for (const key of others) await read(key);
  if (had.size >= PEOPLE)
    console.warn(`The frame reached its ceiling of ${PEOPLE} teams and players.`);
  return { competitors, stints };
}

export type Competitor = Infer<typeof competitor>;

export type Stint = Infer<typeof stint>;

/**
 * A chess player the search knows from the archive alone, or from Wikidata, as the screens know
 * players: with the picture of them Commons has, where there is one.
 */
export function archivePlayer(
  key: string,
  chess: NonNullable<Row<"finds">["chess"]>,
  person?: Row<"finds">["person"],
): Infer<typeof competitor> {
  return {
    kind: "player",
    id: key,
    discipline: "chess",
    handle: chess.handle,
    name: chess.name,
    country: countryOfFederation(chess.country),
    ...(chess.title && { title: chess.title }),
    ...(person?.image && { image: person.image }),
    ...(person?.image && person.credit && { imageCredit: person.credit }),
  };
}

/** A competitor without a picture of their own, given the one Wikidata knows of them. */
export function pictured(
  doc: Infer<typeof competitor>,
  person: Row<"finds">["person"],
): Infer<typeof competitor> {
  if (doc.kind !== "player" || doc.image || !person?.image) return doc;
  return { ...doc, image: person.image, ...(person.credit && { imageCredit: person.credit }) };
}
