import { type Infer, v } from "convex/values";
import type { GameResult, Tournament } from "@bearing/domain";
import {
  type LichessBroadcast,
  type LichessPlay,
  mapBroadcast,
  nextLook,
} from "@bearing/domain/lichess";
import { internal } from "../../_generated/api";
import type { ActionCtx } from "../../_generated/server";
import { plain } from "../compare";
import { fingerprint, readDigests } from "../digests";
import { CHECKED_EVERY } from "../store/events";
import { competitor, match } from "../validators";
import { recordKey } from "../world/light";
import { ratingsOf } from "./live";

/**
 * Hand a broadcast over to the store, and only what is new of it. What a function reads is
 * what the plan counts: comparing every game of a round with the store every thirty seconds
 * read far more than it ever wrote. So each game, the list of players and the event carry a
 * fingerprint of what was last handed over, and a piece that matches its fingerprint stays
 * where it is. The time of checking is renewed at most every half hour.
 */
export async function hand(
  ctx: ActionCtx,
  broadcast: LichessBroadcast,
  /** Hand every match over, whatever was handed over before: the store has lost some of them. */
  force = false,
  /** The event's tier where it is not Lichess's own: the breadth's events are of tier C. */
  tier?: Tournament["tier"],
  /**
   * The notes of how it is played (`:play`, `:play-whole`), where they are known already. Of the
   * others only those of the pieces seen are read then: a look at one round asks nothing of the
   * hundreds of games of the rounds before it.
   */
  playNotes?: Record<string, string>,
): Promise<{ play: LichessPlay; turned: boolean }> {
  const scope = `lichess-${broadcast.tour.id}`;
  const held: Record<string, string> = playNotes ?? (await readDigests(ctx, scope));
  // How the broadcast is played (in rounds, or as matches) is found out once two rounds have
  // been seen side by side, and remembered: a look at one round alone cannot tell.
  const play = held[`${scope}:play`] as LichessPlay | undefined;
  // What a look at every round begun found stands until another such look: a look at the
  // latest rounds alone, one of them begun on the names of the round before, would turn it
  // back and forth every hour, each turn reading the broadcast whole again.
  const settled = held[`${scope}:play-whole`] === "1";
  const mapped = plain(mapBroadcast(broadcast, Date.now(), play, settled));
  // Found to be played otherwise than was thought: the rounds read before are read again.
  const said = { play: mapped.play, turned: play !== undefined && play !== mapped.play };
  if (tier) mapped.tournament.tier = tier;
  if (playNotes) {
    const pieces = ["players", "event", "table", "seen"];
    for (const match of mapped.matches) {
      pieces.push(`m:${match.id}`);
      for (const one of match.games) if (one.ref) pieces.push(`g:${one.ref}`);
    }
    const notes: { key: string; hash: string }[] = await ctx.runQuery(internal.ingest.digestsOf, {
      keys: pieces.map((piece) => `${scope}:${piece}`),
    });
    for (const { key, hash } of notes) held[key] = hash;
  }
  const fresh: { key: string; hash: string }[] = [];
  const changed = (key: string, value: unknown) => {
    const hash = fingerprint(value);
    if (held[`${scope}:${key}`] === hash && !(force && key.startsWith("m:"))) return false;
    fresh.push({ key: `${scope}:${key}`, hash });
    return true;
  };
  if (mapped.play !== (play ?? "games")) fresh.push({ key: `${scope}:play`, hash: mapped.play });
  if (mapped.whole && !settled) fresh.push({ key: `${scope}:play-whole`, hash: "1" });
  // Found to be played otherwise than it was stored: its rounds are read whole again at the next
  // hourly look (`sync`), whichever look found it out.
  if (said.turned) fresh.push({ key: `series:${broadcast.tour.id}`, hash: "due" });
  // A match is read by every list; the moves of its games are not for lists. They are kept
  // apart, each game's once it is over. While a game is being played its moves are not kept at
  // all: the page showing it listens to Lichess.
  const records: Infer<typeof writtenGame>[] = [];
  for (const match of mapped.matches)
    for (const one of match.games) {
      if (!one.ref) continue;
      const record = recordOf(match.id, one);
      if (record && changed(`g:${one.ref}`, record)) records.push(record);
    }
  // A match of one game bears one fingerprint, its moves in it: they go with it to the store.
  const matches = mapped.matches.filter((m) => changed(`m:${m.id}`, m));
  for (const match of matches)
    for (const one of match.games) {
      if (one.ref) continue;
      const record = recordOf(match.id, one);
      if (record) records.push(record);
    }
  const people = changed("players", mapped.competitors);
  // The organiser's table is read on some looks and not others; a look without it changes
  // nothing about it, and the store keeps the last one read.
  const { standings, teams, ...rest } = mapped.tournament;
  const event = changed("event", { ...rest, provenance: null });
  const table = broadcast.standings ? changed("table", { standings, teams }) : false;
  // A round whose games are not the ones it had changes the event's lists, and so the event:
  // the games it no longer has are settled where it is written (`droppedGames`).
  // The time of checking alone is written at most every six hours (`CHECKED_EVERY`).
  const sixHours = String(Math.floor(Date.now() / CHECKED_EVERY));
  // Before the event, and in batches of their own: a large open has more games than one mutation
  // can look up beside all else it writes.
  for (let i = 0; i < records.length; i += RECORDS)
    await ctx.runMutation(internal.lichess.keepRecords, {
      records: records.slice(i, i + RECORDS),
    });
  if (!matches.length && !people && !event && !table && !records.length) {
    if (held[`${scope}:seen`] === sixHours) return said;
    await ctx.runMutation(internal.lichess.checked, {
      key: mapped.tournament.id,
      at: mapped.tournament.provenance.checkedAt,
      note: { key: `${scope}:seen`, hash: sixHours },
    });
    return said;
  }
  fresh.push({ key: `${scope}:seen`, hash: sixHours });
  await ctx.runMutation(internal.lichess.store, {
    tournament: mapped.tournament,
    competitors: people ? mapped.competitors : [],
    // Unchanged players are not written again, but the games over count at their ratings.
    ratings: people ? undefined : ratingsIn(mapped.competitors, matches),
    matches,
    notes: fresh,
  });
  return said;
}

/** The written record of a game that is over (`records`). */
export const writtenGame = v.object({
  key: v.string(),
  moves: v.array(v.string()),
  evals: v.optional(v.array(v.number())),
  clocks: v.optional(v.array(v.number())),
});

/** Records written in one go. */
const RECORDS = 400;

/**
 * Takes a game's moves, and what is noted beside them, out of it: its record, as the store keeps
 * it apart from the match (`records`), where the game is over.
 */
function recordOf(match: string, game: GameResult): Infer<typeof writtenGame> | null {
  const { moves, evals, clocks } = game;
  delete game.moves;
  delete game.evals;
  delete game.clocks;
  if (!moves?.length || game.status !== "finished") return null;
  return { key: recordKey(match, game), moves, evals, clocks };
}

/**
 * Note when a broadcast is to be looked at next: when its next round is due. Without this a
 * round whose pairings were not out at the last hourly look went unseen until the next one.
 */
export async function noteNext(
  ctx: ActionCtx,
  broadcast: LichessBroadcast,
  from: number | undefined,
) {
  const now = Date.now();
  const next = nextLook(broadcast.rounds, now);
  if (!nextChanged(from, next, now)) return;
  await ctx.runMutation(internal.looks.set, {
    key: `lichess-${broadcast.tour.id}`,
    from: next || null,
  });
}

/**
 * Whether when an event is next due (`was`, undefined where it is not on the list of `looks`)
 * has to be written anew as `next` (0 for an event with nothing left to come).
 */
export function nextChanged(was: number | undefined, next: number, now: number): boolean {
  if ((was ?? 0) === next) return false;
  // While a round is being played the next look is "now", a new instant every minute. A row
  // that says "due" already says all the minutely look asks of it (`toursToLook`): writing it
  // again every minute cost a call a minute for each event under way.
  const due = (at: number) => at > 0 && at <= now;
  return !(due(was ?? 0) && due(next));
}

/** The FIDE ratings of those who have a game over among these matches. */
function ratingsIn(
  competitors: readonly Infer<typeof competitor>[],
  matches: readonly Infer<typeof match>[],
) {
  const over = new Set(
    matches
      .filter((m) => m.games.some((g) => g.winner !== undefined))
      .flatMap((m) => m.sides.flatMap((s) => s.competitorId ?? [])),
  );
  return [...ratingsOf(competitors)]
    .filter(([id]) => over.has(id))
    .map(([id, value]) => ({ id, value }));
}
