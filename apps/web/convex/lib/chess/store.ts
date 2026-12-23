import type { Infer } from "convex/values";
import { isMinor, searchTerms } from "@bearing/domain";
import { hostsPart } from "@bearing/domain/organizers";
import type { LiveGame } from "@bearing/domain/predict";
import type { MutationCtx } from "../../_generated/server";
import { same, sameShape } from "../compare";
import { digestOf, setDigest } from "../digests";
import { noteMatch } from "../ratings/forecasts";
import { rowOf } from "../rows";
import { seasonPart } from "../seasons/part";
import { deleteShown, insertShown, patchShown } from "../store/changes";
import { writeEvent } from "../store/events";
import { keepPicture, putTerms } from "../store/players";
import type { competitor, match, tournament } from "../validators";
import { fedOf } from "./live";

type Event = Infer<typeof tournament>;
/** One game, or a match of several: each is a row of `matches`. */
type Game = Infer<typeof match>;
type TimeControl = Event["timeControl"];

/** The event's time control as read now, with the games' clock read before where this look has none. */
export function timeControlKept(
  fresh: TimeControl,
  before: TimeControl,
): { timeControl?: NonNullable<TimeControl> } {
  const clock = fresh?.clock ?? before?.clock;
  const whole = { ...before, ...fresh, ...(clock && { clock }) };
  return Object.keys(whole).length ? { timeControl: whole } : {};
}

/** The source's id of a game: of a match by where it is kept, of a board by the row's own. */
export const gameIdOf = (row: Game, game: Game["games"][number]) =>
  game.ref?.split("/")[1] ?? row.id.replace(/^lichess-/, "");

/** The players of one look, each written only where something about them changed. */
export async function storePlayers(ctx: MutationCtx, competitors: Infer<typeof competitor>[]) {
  // Rewriting a row that has not changed would wake every screen for nothing.
  for (const doc of competitors) {
    const row = await rowOf(ctx, "competitors", doc.id);
    if (!row) {
      await insertShown(ctx, "competitors", { key: doc.id, doc });
      await putTerms(ctx, doc);
      continue;
    }
    // A broadcast knows nothing of a player's picture; the one found for them is kept, and
    // the colour read from it.
    const kept =
      row.doc.kind === "player" && doc.kind === "player"
        ? {
            ...keepPicture({ ...doc, image: undefined, imageCredit: undefined }, row.doc),
            // The organisations a player plays for are found by the daily job (`seasons.ts`).
            ...(row.doc.orgs && { orgs: row.doc.orgs }),
            ...(row.doc.orgId && { orgId: row.doc.orgId }),
          }
        : doc;
    if (!same(row.doc, kept)) {
      await patchShown(ctx, "competitors", row, { doc: kept });
      if (searchTerms(row.doc) !== searchTerms(kept)) await putTerms(ctx, kept);
    }
  }
}

/** The event as this look read it, over what earlier looks knew: as it was before, and as it is. */
export async function storeEvent(ctx: MutationCtx, read: Event) {
  // Pairings of rounds fetched earlier are kept: this run may have fetched other rounds.
  const before = await rowOf(ctx, "tournaments", read.id);
  const known = new Map(
    (before?.doc.stages[0]?.rounds ?? []).map((r) => [r.id, r.matchIds] as const),
  );
  // A look that did not read the organiser's table leaves the last one read in place.
  const kept = {
    ...(before?.doc.standings && { standings: before.doc.standings }),
    ...(before?.doc.teams && { teams: before.doc.teams }),
  };
  const doc = {
    ...(read.standings ? {} : kept),
    ...read,
    // A look that did not read the written games does not know their clock: the one read
    // before is kept.
    ...timeControlKept(read.timeControl, before?.doc.timeControl),
    // The step of a season the event is, or the one it was given before (`seasons.ts`).
    ...seasonPart(read, before?.doc),
    // Who runs it: Kiming's own rules (`organizers.ts`).
    ...hostsPart(read),
    participantIds: [...new Set([...(before?.doc.participantIds ?? []), ...read.participantIds])],
    stages: read.stages.map((stage) => ({
      ...stage,
      rounds: stage.rounds.map((r) =>
        // Matches: a look may have seen only some of them; the ones known stay listed.
        stage.id === "matches"
          ? { ...r, matchIds: [...new Set([...(known.get(r.id) ?? []), ...r.matchIds])] }
          : r.matchIds.length
            ? r
            : { ...r, matchIds: known.get(r.id) ?? [] },
      ),
    })),
  };
  await writeEvent(ctx, before, doc);
  return { before: before?.doc, doc };
}

/**
 * The games of stages the event no longer has go from the store. The games already counted for
 * the live rating, by the source's ids, those of the rows that went among them.
 */
export async function dropOldStages(ctx: MutationCtx, before: Event | undefined, doc: Event) {
  // An event read game by game until it turned out to be played as matches (`mapBroadcast`)
  // has its games written twice: alone, and inside the matches. The ones alone belong to a
  // stage the event no longer has; left in the store they would stay "being played" for ever.
  const stages = new Set(doc.stages.map((stage) => stage.id));
  // Or the other way about. A game over was counted for the live rating under the row that
  // goes, and is not counted again under its new one, be that read now or at a later look.
  const countedKey = `${doc.id}:counted`;
  const counted = new Set((await digestOf(ctx, countedKey))?.split(" ") ?? []);
  const were = counted.size;
  for (const stage of before?.stages ?? []) {
    if (stages.has(stage.id)) continue;
    for (const id of stage.rounds.flatMap((r) => r.matchIds)) {
      const row = await rowOf(ctx, "matches", id);
      if (row && row.doc.stageId === stage.id) {
        for (const one of row.doc.games)
          if (one.winner !== undefined) counted.add(gameIdOf(row.doc, one));
        await deleteShown(ctx, "matches", row);
      }
    }
  }

  if (counted.size > were) await setDigest(ctx, countedKey, [...counted].join(" "));
  return counted;
}

/**
 * A match of several games, of which a look saw some: each game is known by the round it was
 * played in, and the ones not seen now stay as they are.
 */
function withGamesKept(kept: Game, m: Game): Game {
  const games = new Map(kept.games.map((one) => [one.label, one] as const));
  for (const one of m.games) {
    // A look that could not read the moves knows neither the opening nor the length.
    const before = games.get(one.label);
    games.set(one.label, one.detail || !before?.detail ? one : { ...one, detail: before.detail });
  }
  const inOrder = [...games.values()].sort(
    (x, y) =>
      (x.startedAt ?? "9").localeCompare(y.startedAt ?? "9") ||
      x.label.localeCompare(y.label, undefined, { numeric: true }),
  );
  const began = inOrder.find((one) => one.startedAt)?.startedAt;
  return {
    ...m,
    games: inOrder,
    bestOf: Math.max(m.bestOf, inOrder.length),
    // Still to be played, it stands at its next game; otherwise where it began.
    scheduledAt: m.status === "scheduled" ? m.scheduledAt : (began ?? m.scheduledAt),
  };
}

/**
 * The games (or matches of several games) of one look, each written only where it changed.
 * Returns those over since the last read, for Kiming's live rating (`lib/chess/live.ts`).
 */
export async function storeGames(
  ctx: MutationCtx,
  matches: Game[],
  of: {
    event: Event;
    ratings: Map<string, number>;
    /** The games already counted for the live rating. */
    counted: Set<string>;
  },
): Promise<LiveGame[]> {
  const { event, ratings, counted } = of;
  const now = Date.now();
  const fed: LiveGame[] = [];
  const feed = (before: Game | undefined, after: Game) => {
    const games = after.games.filter((one) => !counted.has(gameIdOf(after, one)));
    if (games.length) fed.push(...fedOf(before, { ...after, games }, event, ratings, now));
  };
  const minor = isMinor(event.tier) || undefined;
  for (const m of matches) {
    const row = await rowOf(ctx, "matches", m.id);
    const live = m.status === "live";
    const at = Date.parse(m.scheduledAt);
    if (!row) {
      await insertShown(ctx, "matches", { key: m.id, live, at, minor, doc: m });
      // A game first seen being played has its chance kept (`lib/ratings/forecasts.ts`).
      await noteMatch(ctx, undefined, m, event);
      feed(undefined, m);
      continue;
    }
    // An event moved to another tier takes its games with it.
    const moved = row.minor !== minor;
    if (m.games.some((one) => one.ref)) {
      const whole = withGamesKept(row.doc, m);
      if (moved || !same(row.doc, whole))
        await patchShown(ctx, "matches", row, {
          live,
          at: Date.parse(whole.scheduledAt),
          minor,
          doc: whole,
        });
      feed(row.doc, whole);
      continue;
    }
    // A run that could not read the moves knows neither the opening nor the length: what an
    // earlier one read of them stays.
    const doc = {
      ...m,
      games: m.games.map((game, i) => {
        const detail = game.detail ?? row.doc.games[i]?.detail;
        return detail ? { ...game, detail } : game;
      }),
    };
    const changed = !sameShape(row.doc, doc);
    if (moved || changed) await patchShown(ctx, "matches", row, { live, at, minor, doc });
    if (!changed) continue;
    // The chance shown before the game is kept as it begins, and scored once it is over.
    await noteMatch(ctx, row.doc, doc, event);
    feed(row.doc, doc);
  }
  return fed;
}
