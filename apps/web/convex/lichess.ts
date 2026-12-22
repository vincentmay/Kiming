import {
  type LichessBroadcast,
  type LichessPlay,
  type LichessGame,
  type LichessRound,
  type LichessStanding,
  type LichessTeamRow,
  type LichessTour,
  gamesOfPgn,
  mapBroadcast,
  nextLook,
  roundsInPlay,
  roundsToFetch,
} from "@bearing/domain/lichess";
import { type GameResult, type Tournament, isMinor, searchTerms } from "@bearing/domain";
import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  type ActionCtx,
  type MutationCtx,
  type QueryCtx,
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { deleteShown, insertShown, patchShown } from "./changes";
import { underWay } from "./fixtures";
import type { LiveGame } from "@bearing/domain/predict";
import { fedOf, noteLive, ratingsOf } from "./chessLive";
import { noteMatch } from "./forecasts";
import {
  CHECKED_EVERY,
  fingerprint,
  keepPicture,
  putTerms,
  unread,
  withPicture,
  readDigests,
  sameShape,
} from "./ingest";
import { dueLooks, lookOf } from "./looks";
import { hostsPart } from "@bearing/domain/organizers";
import { putHosted } from "./hosted";
import { seasonPart } from "./seasons";
import { competitor, match, tournament } from "./validators";
import { recordKey } from "./world";

/**
 * The first real source: chess broadcasts from Lichess, which are open and free to use.
 *
 * It runs only when the deployment has been switched to live data (`sample:useLive`). Schedules
 * are refreshed every hour by a cron job. While a round is being played, `ingest.tick` has the
 * rounds in progress fetched again every thirty seconds: three requests, where it used to be
 * nine, which Lichess answered by turning Bearing away for minutes at a time.
 *
 * Lichess asks two things of whoever uses its API: one request at a time, and a full minute's
 * wait after a "too many requests". Both are kept for all of Bearing's chess jobs together by
 * `politely`: only one of them runs at any moment, and a refusal quiets them all.
 *
 * The store is what lists and scores are read from. A page showing a game that is being
 * played does not wait for it: the browser listens to Lichess's own stream of the round
 * (`src/lib/chess-live.ts`), which carries each move as it is made.
 */

const BASE = "https://lichess.org/api/broadcast";
/** How many broadcasts are followed at once: the top of the game, not every club night. */
const TOURS = 5;

/** Lichess has said: not now. */
export class Refused extends Error {
  constructor() {
    super("Lichess asked for a pause (429).");
  }
}

/** Set when a request for written games was turned away, which does not end a run. */
let turnedAway = false;

/**
 * Lichess asks whoever it turns away to wait a full minute before asking anything again. All
 * of Bearing's chess jobs keep to that together: a refusal in one of them quiets every one of
 * them for a few minutes, where before each simply tried again half a minute later and was
 * turned away again.
 */
export async function politely(
  ctx: ActionCtx,
  job: () => Promise<unknown>,
  /** The longest the job may take; its turn lapses then even if it never says it is done. */
  span = 60_000,
): Promise<boolean> {
  if (!(await ctx.runMutation(internal.lichess.begin, { span }))) return false;
  await inTurn(ctx, job);
  return true;
}

/** A job that has the turn already, and gives it back. */
async function inTurn(ctx: ActionCtx, job: () => Promise<unknown>) {
  turnedAway = false;
  try {
    await job();
  } catch (error) {
    if (!(error instanceof Refused)) {
      await ctx.runMutation(internal.lichess.end, { refused: false });
      throw error;
    }
    turnedAway = true;
  }
  await ctx.runMutation(internal.lichess.end, { refused: turnedAway });
}

const QUIET = "quiet:lichess";
const BUSY = "busy:lichess";

/** Take the turn to ask Lichess, unless it asked for quiet or another job has the turn. */
export const begin = internalMutation({
  args: { span: v.number() },
  returns: v.boolean(),
  handler: async (ctx, { span }) => await takeTurn(ctx, span),
});

async function takeTurn(ctx: MutationCtx, span: number): Promise<boolean> {
  const now = Date.now();
  const quiet = await noteOf(ctx, QUIET);
  if (Number((quiet ?? "0").split(":")[0]) > now) return false;
  if (Number((await noteOf(ctx, BUSY)) ?? 0) > now) return false;
  await remember(ctx, { key: BUSY, hash: String(now + span) });
  return true;
}

/** How a match stands: from its short row, or, over for longer than those reach, from itself. */
async function statusOf(ctx: QueryCtx, id: string) {
  const row = await ctx.db
    .query("fixtures")
    .withIndex("by_key", (q) => q.eq("key", id))
    .first();
  if (row) return row.status;
  const match = await ctx.db
    .query("matches")
    .withIndex("by_key", (q) => q.eq("key", id))
    .first();
  return match?.doc.status;
}

/** What is noted under a key (`digests`). */
async function noteOf(ctx: QueryCtx, key: string): Promise<string | undefined> {
  const row = await ctx.db
    .query("digests")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first();
  return row?.hash;
}

/** Give the turn back; after a refusal nothing is asked for a little over a minute. */
export const end = internalMutation({
  args: { refused: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { refused }) => {
    await remember(ctx, { key: BUSY, hash: "0" });
    if (!refused) return null;
    // Turned away again soon after the last pause: Lichess is still counting, so the pause
    // doubles, up to five minutes. Otherwise a little over the minute it asks for.
    const now = Date.now();
    const [until = 0, span = 0] = ((await noteOf(ctx, QUIET)) ?? "0").split(":").map(Number);
    // At most five minutes: games being played are what the pause holds back.
    const next = now - until < 5 * 60_000 && span ? Math.min(span * 2, 5 * 60_000) : 70_000;
    await remember(ctx, { key: QUIET, hash: `${now + next}:${next}` });
    return null;
  },
});

async function get<T>(path: string): Promise<T | null> {
  const response = await fetch(path.startsWith("https://") ? path : `${BASE}${path}`, {
    headers: { Accept: "application/json", "User-Agent": "Bearing (esports schedule viewer)" },
  });
  if (response.status === 429) throw new Refused();
  if (!response.ok) return null;
  return (await response.json()) as T;
}

export const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/**
 * The written games of a round. They are an extra: a board to replay is good to have, but a
 * schedule must not fail for want of one. So a refusal here is not an error; the caller stops
 * asking for the rest of its run, and the moves already in the store are kept.
 */
async function written(roundId: string): Promise<string | null> {
  await pause(300);
  const response = await fetch(`${BASE}/round/${roundId}.pgn`, {
    headers: { "User-Agent": "Bearing (esports schedule viewer)" },
  }).catch(() => null);
  if (response?.status === 429) turnedAway = true;
  if (!response || response.status === 429) return null;
  return response.ok ? response.text() : "";
}

interface Top {
  active?: { tour: LichessTour }[];
  upcoming?: { tour: LichessTour }[];
}

/** Which of an event's rounds are over and in the store (`noteRounds`): those are not read again. */
async function keptOf(ctx: ActionCtx, rounds: LichessRound[]): Promise<Set<string>> {
  const keys = rounds.filter((r) => r.finished).map((r) => `round2:${r.id}`);
  if (!keys.length) return new Set();
  const notes: { key: string }[] = await ctx.runQuery(internal.ingest.digestsOf, { keys });
  return new Set(notes.map(({ key }) => key.slice("round2:".length)));
}

/** A broadcast with the rounds that matter now; `whole` asks for every round it has. */
async function fetchBroadcast(
  tourId: string,
  whole = false,
  /** Asks which rounds the store has already (`keptOf`), to read a few of the others too. */
  have?: (rounds: LichessRound[]) => Promise<Set<string>>,
  /** Only what is being played, and these rounds, which the store believes are. */
  playing?: string[],
  /** Rounds to read whatever else is asked: ones the store is missing, found by the backfill. */
  also: string[] = [],
  /** Whether the written games, with their moves, are read too: not for the lower tiers. */
  readMoves = true,
): Promise<(LichessBroadcast & { over: string[] }) | null> {
  const detail = await get<{
    tour: LichessTour;
    rounds: LichessRound[];
    group?: LichessBroadcast["group"];
  }>(`/${tourId}`);
  if (!detail) return null;
  // Besides the rounds that matter now, a few earlier ones the store has not seen yet: a round
  // that is over never changes, so each is read once and the event fills in backwards.
  const kept = await have?.(detail.rounds);
  const earlier = kept
    ? detail.rounds.filter((r) => r.finished && !kept.has(r.id)).slice(-EARLIER_PER_RUN)
    : [];
  const wanted = whole
    ? detail.rounds.slice(0, 24)
    : playing
      ? [
          ...new Set([
            ...roundsInPlay(detail.rounds, Date.now()),
            // A round the store still shows as being played is looked at until it no longer is.
            ...detail.rounds.filter((r) => playing.includes(r.id)).slice(-2),
          ]),
        ]
      : [...new Set([...roundsToFetch(detail.rounds), ...earlier])];
  for (const round of detail.rounds)
    if (also.includes(round.id) && !wanted.includes(round)) wanted.push(round);
  const games: Record<string, LichessGame[]> = {};
  let refused = false;
  for (const round of wanted) {
    await pause(300);
    const answer = await get<{ games?: LichessGame[] }>(`/-/-/${round.id}`);
    if (!answer?.games) continue;
    // The moves are in the round's written games, which is a second address. Once it asks for
    // a pause, the rest of this run goes without. While a round is being played the lists need
    // only where each game stands, which the first address gives, and the page showing a game
    // listens to Lichess itself; the moves are read once the round is over. That halves what
    // the minutely look asks of Lichess.
    const later = (!!playing && !round.finished) || !readMoves;
    const pgn = refused || later ? null : await written(round.id);
    if (pgn === null && !later) refused = true;
    const moves = gamesOfPgn(pgn ?? "");
    games[round.id] = answer.games.map((game) => ({ ...game, ...moves[game.id] }));
  }
  const over = wanted.filter((r) => r.finished && games[r.id]).map((r) => r.id);
  // The organiser's own table: on every hourly look, and while games are followed only on the
  // one look that follows a round's end (looks are half a minute apart), when it changes. Every
  // look of the minutes after would ask Lichess again for the same table.
  const ended = wanted.some((r) => r.finished && Date.now() - (r.finishedAt ?? 0) < 40_000);
  const table = !playing || ended ? await standingsOf(detail.tour) : undefined;
  return { tour: detail.tour, rounds: detail.rounds, games, group: detail.group, over, ...table };
}

/**
 * The organiser's table of players and, in a competition between teams, of teams, as Lichess
 * publishes them. A player's score there is what the organiser counts (a win is worth two in
 * some events) and their place has the organiser's tie-breaks applied.
 */
async function standingsOf(
  tour: LichessTour,
): Promise<{ standings?: LichessStanding[]; teams?: LichessTeamRow[] }> {
  await pause(300);
  const standings = await get<LichessStanding[]>(
    `https://lichess.org/broadcast/${tour.id}/players`,
  );
  if (!Array.isArray(standings) || !standings.length) return {};
  if (!tour.teamTable && !standings.some((p) => p.team)) return { standings };
  await pause(300);
  const teams = await get<LichessTeamRow[]>(
    `https://lichess.org/broadcast/${tour.id}/teams/standings`,
  );
  return { standings, teams: Array.isArray(teams) && teams.length ? teams : undefined };
}

/**
 * Hand a broadcast over to the store, and only what is new of it. What a function reads is
 * what the plan counts: comparing every game of a round with the store every thirty seconds
 * read far more than it ever wrote. So each game, the list of players and the event carry a
 * fingerprint of what was last handed over, and a piece that matches its fingerprint stays
 * where it is. The time of checking is renewed at most every half hour.
 */
async function hand(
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
    matches,
    notes: fresh,
  });
  return said;
}

/** The written record of a game that is over (`records`). */
const writtenGame = v.object({
  key: v.string(),
  moves: v.array(v.string()),
  evals: v.optional(v.array(v.number())),
  clocks: v.optional(v.array(v.number())),
});
/** Records written in one go. */
const RECORDS = 400;

/** Writes the records of games that are over, those that are new or say something else. */
export const keepRecords = internalMutation({
  args: { records: v.array(writtenGame) },
  returns: v.null(),
  handler: async (ctx, { records }) => {
    for (const record of records) {
      const row = await recordAt(ctx, record.key);
      if (!row) await ctx.db.insert("records", record);
      else if (
        !same([row.moves, row.evals, row.clocks], [record.moves, record.evals, record.clocks])
      )
        await ctx.db.replace("records", row._id, record);
    }
    return null;
  },
});

const recordAt = (ctx: QueryCtx, key: string) =>
  ctx.db
    .query("records")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first();

/**
 * The games of a match as the store has it, those that are over without the moves they still had
 * inside: written to `records` first, unless it has a fuller copy.
 */
async function parted(ctx: MutationCtx, row: Doc<"matches">): Promise<GameResult[]> {
  const games = row.doc.games.map((game) => ({ ...game }));
  for (const game of games) {
    const record = game.status === "finished" && game.moves ? recordOf(row.key, game) : null;
    if (!record) continue;
    const had = await recordAt(ctx, record.key);
    const full = (r: Infer<typeof writtenGame>) =>
      r.moves.length + (r.evals?.length ?? 0) + (r.clocks?.length ?? 0);
    if (!had) await ctx.db.insert("records", record);
    else if (full(had) < full(record)) await ctx.db.replace("records", had._id, record);
  }
  return games;
}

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
async function noteNext(ctx: ActionCtx, broadcast: LichessBroadcast, from: number | undefined) {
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

/** Every hour: the leading broadcasts, their rounds and the games of the rounds that matter now. */
export const sync = internalAction({
  args: {},
  handler: async (ctx) => {
    await politely(
      ctx,
      async () => {
        if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return;
        const top = await get<Top>("/top?page=1");
        const tours = [...(top?.active ?? []), ...(top?.upcoming ?? [])]
          .map((entry) => entry.tour)
          .filter((tour) => (tour.tier ?? 0) >= 4)
          // The top of the game first; the tier below it only fills what room is left.
          .sort((a, b) => (b.tier ?? 0) - (a.tier ?? 0))
          .slice(0, TOURS);
        const parts = new Map<string, string>();
        const looks: { key: string; from: number }[] = await ctx.runQuery(internal.looks.list, {
          prefix: "lichess-",
        });
        const due = new Map(looks.map((row) => [row.key, row.from]));
        const gathered: Record<string, string> = await readDigests(ctx, "series");
        for (const tour of tours) {
          const broadcast = await fetchBroadcast(tour.id, false, (rounds) => keptOf(ctx, rounds));
          if (!broadcast) continue;
          const { play, turned } = await hand(ctx, broadcast);
          await noteNext(ctx, broadcast, due.get(`lichess-${tour.id}`));
          // Found to be played as matches: its earlier rounds, read before that was known,
          // are read once more, so that every match has all its games. Found to be played in
          // rounds after all (a round that began on the names of the round before): its rounds
          // are read once more, each as its own round again.
          const gather = gathered[`series:${tour.id}`];
          if (turned || gather === "due" || (play !== "games" && !gather)) {
            const all = await fetchBroadcast(tour.id, true);
            if (all) {
              // Every match handed over again: one laid out anew (rounds to matches, or back) lost
              // the matches of the old layout, which the notes still count as handed over.
              await hand(ctx, all, true);
              await ctx.runMutation(internal.ingest.put, {
                digest: { key: `series:${tour.id}`, hash: "whole" },
              });
            }
          }
          if (broadcast.over.length)
            await ctx.runMutation(internal.lichess.noteRounds, { ids: broadcast.over });
          for (const part of broadcast.group?.tours ?? []) parts.set(part.id, tour.id);
        }
        // An event is often several broadcasts: its group stage, its semifinals, its final. The
        // parts that are not among the leading broadcasts are read whole, a few a run, and one
        // that is over is read once.
        const chosen = new Set(tours.map((tour) => tour.id));
        const known: Record<string, string> = await readDigests(ctx, "tour");
        let read = 0;
        for (const id of parts.keys()) {
          if (chosen.has(id) || known[`tour:${id}`] === "whole" || read >= PARTS_PER_RUN) continue;
          read++;
          const broadcast = await fetchBroadcast(id, true);
          if (!broadcast) continue;
          // A part stands as high as the event it is part of: the screens show it with the rest.
          const lead = tours.find((tour) => tour.id === parts.get(id))?.tier ?? 0;
          broadcast.tour = { ...broadcast.tour, tier: Math.max(broadcast.tour.tier ?? 0, lead) };
          await hand(ctx, broadcast);
          if (broadcast.rounds.length && broadcast.rounds.every((round) => round.finished))
            await ctx.runMutation(internal.ingest.put, {
              digest: { key: `tour:${id}`, hash: "whole" },
            });
        }
        // Games still said to be played that their event no longer lists: no request.
        await ctx.runMutation(internal.lichess.orphans, {});
        await finishLeft(ctx);
      },
      240_000,
    );
  },
});

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
/** No game of chess takes this long: one under way since before then was not seen to end. */
const LONG = 12 * HOUR;
/** Events with such games asked about in one hourly run. */
const LEFT_EVENTS = 3;

/**
 * Games the store has as being played that were not seen to end: begun half a day ago or more, in
 * an event with no round due. Three events' an hour, each event in its turn, with the rounds to
 * read once more; `refs` are the unfinished games of its matches of several games.
 */
export const left = internalQuery({
  args: { now: v.number() },
  returns: v.array(
    v.object({
      tour: v.string(),
      /** The event's tier as the store has it: a part of a larger event stands with its lead. */
      tier: v.optional(tournament.fields.tier),
      rounds: v.array(v.string()),
      refs: v.array(v.object({ key: v.string(), ref: v.string() })),
    }),
  ),
  handler: async (ctx, { now }) => {
    const due = new Set((await dueLooks(ctx, now)).map((row) => row.key));
    const events = new Map<string, Doc<"fixtures">[]>();
    for (const minor of [undefined, true] as const)
      for (const row of await underWay(ctx, "lichess-", minor).take(500))
        if (row.at < now - LONG && !due.has(row.tournamentId))
          events.set(row.tournamentId, [...(events.get(row.tournamentId) ?? []), row]);
    const ids = [...events.keys()].sort();
    const first = ids.length && (Math.floor(now / HOUR) * LEFT_EVENTS) % ids.length;
    const out = [];
    for (const id of [...ids.slice(first), ...ids.slice(0, first)].slice(0, LEFT_EVENTS)) {
      const rounds = new Set<string>();
      const refs = [];
      for (const { key, stageId, roundId } of events.get(id)!) {
        if (stageId !== "matches") {
          rounds.add(roundId.slice("lichess-".length));
          continue;
        }
        const row = await ctx.db
          .query("matches")
          .withIndex("by_key", (q) => q.eq("key", key))
          .first();
        const games = row?.doc.games ?? [];
        const open = games.filter((game) => game.status !== "finished");
        for (const { ref } of open) if (ref) refs.push({ key, ref });
        for (const { ref } of open.length ? open : games.slice(-1))
          if (ref) rounds.add(ref.split("/")[0]!);
      }
      const event = await ctx.db
        .query("tournaments")
        .withIndex("by_key", (q) => q.eq("key", id))
        .first();
      out.push({
        tour: id.slice("lichess-".length),
        tier: event?.doc.tier,
        rounds: [...rounds],
        refs,
      });
    }
    return out;
  },
});

/**
 * The games `left` over: the rounds they are in are read once more, two an event, and written
 * whatever was handed over before. A game a round that is over does not have, or whose round the
 * event no longer has, was set up anew under another name and is taken out (`drop`).
 */
async function finishLeft(ctx: ActionCtx) {
  const events: {
    tour: string;
    tier?: Tournament["tier"];
    rounds: string[];
    refs: { key: string; ref: string }[];
  }[] = await ctx.runQuery(internal.lichess.left, { now: Date.now() });
  for (const { tour, tier, rounds, refs } of events) {
    const broadcast = await fetchBroadcast(
      tour,
      false,
      undefined,
      rounds,
      [],
      !(tier && isMinor(tier)),
    );
    // An event without any round is a fault of the answer, not of the event.
    if (!broadcast?.rounds.length) continue;
    await hand(ctx, broadcast, true, tier);
    const known = new Set(broadcast.rounds.map((round) => round.id));
    const games = refs.filter(({ ref }) => {
      const [round, id] = ref.split("/") as [string, string];
      if (!known.has(round)) return true;
      const listed = broadcast.over.includes(round) ? broadcast.games[round]! : [];
      return listed.length > 0 && !listed.some((game) => game.id === id);
    });
    if (games.length) await ctx.runMutation(internal.lichess.drop, { games });
  }
}

/** Takes games out of the matches they were in; a match with none left was never played. */
export const drop = internalMutation({
  args: { games: v.array(v.object({ key: v.string(), ref: v.string() })) },
  returns: v.null(),
  handler: async (ctx, args) => {
    for (const key of new Set(args.games.map((game) => game.key))) {
      const row = await ctx.db
        .query("matches")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      if (!row) continue;
      const gone = new Set(args.games.filter((game) => game.key === key).map((game) => game.ref));
      const games = row.doc.games.filter((game) => !game.ref || !gone.has(game.ref));
      if (!games.length) {
        await withdraw(ctx, row);
        continue;
      }
      const status = games.every((game) => game.status === "finished")
        ? "finished"
        : games.some((game) => game.status === "live")
          ? "live"
          : "scheduled";
      const next = games.find((game) => game.status !== "finished")?.startedAt;
      const scheduledAt = (status === "scheduled" && next) || row.doc.scheduledAt;
      await patchShown(ctx, "matches", row, {
        live: status === "live",
        at: Date.parse(scheduledAt),
        doc: { ...row.doc, games, status, scheduledAt },
      });
    }
    return null;
  },
});
/** Events looked at by one run of the backfill, and rounds read for each. */
const BACKFILL_EVENTS = 4;
const BACKFILL_ROUNDS = 8;
/** Organisers' tables read in one run, for events with nothing missing. */
const BACKFILL_TABLES = 8;
/** How many matches the backfill may read from the store to find what is missing. */
const BACKFILL_READS = 4000;

/**
 * The chess events whose rounds the store may lack: those under way or over since `since`, and
 * not yet found whole. The lower tiers are the breadth's to read, a round once it is over
 * (`breadth`). For each round, whether the store has it whole: listed games, every one
 * of them in the store, and none still waiting to be played.
 */
export const gaps = internalQuery({
  args: { since: v.string() },
  returns: v.array(
    v.object({
      tour: v.string(),
      end: v.string(),
      asMatches: v.boolean(),
      rounds: v.array(v.object({ id: v.string(), whole: v.boolean() })),
    }),
  ),
  handler: async (ctx, { since }) => {
    const filled = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", "filled:").lt("key", "filled:￿"))
      .take(2000);
    const done = new Set(filled.map((row) => row.key.slice("filled:".length)));
    const events = await ctx.db
      .query("tournaments")
      .withIndex("by_minor_and_end", (q) => q.eq("minor", undefined).gte("end", since))
      .take(500);
    const out = [];
    let reads = 0;
    for (const { key, doc } of events) {
      if (!key.startsWith("lichess-") || done.has(key) || reads > BACKFILL_READS) continue;
      const rounds = [];
      for (const stage of doc.stages)
        for (const round of stage.rounds) {
          let whole = round.matchIds.length > 0;
          for (const id of round.matchIds) {
            if (!whole) break;
            reads++;
            const status = await statusOf(ctx, id);
            whole = !!status && status !== "scheduled";
          }
          rounds.push({ id: round.id, whole });
        }
      out.push({
        tour: key.slice("lichess-".length),
        end: doc.end,
        asMatches: doc.stages.some((stage) => stage.id === "matches"),
        rounds,
      });
    }
    return out;
  },
});

/**
 * Every six hours: what the store should have of each chess event and does not. A round that
 * was over before the hourly look reached its event, games that were set up anew under other
 * names, matches lost from the store: each is read again from Lichess, whatever was handed over
 * before. An event found whole after it has ended is not looked at again.
 *
 * `days` reaches further back, for a repair by hand: `npx convex run lichess:backfill '{"days":30}'`.
 */
export const backfill = internalAction({
  args: { days: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { days }) => {
    await politely(
      ctx,
      async () => {
        if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return;
        const since = new Date(Date.now() - (days ?? 3) * DAY).toISOString().slice(0, 10);
        const events: {
          tour: string;
          end: string;
          asMatches: boolean;
          rounds: { id: string; whole: boolean }[];
        }[] = await ctx.runQuery(internal.lichess.gaps, { since });
        const tabled: Record<string, string> = await readDigests(ctx, "table");
        const today = new Date().toISOString().slice(0, 10);
        let looked = 0;
        let tables = 0;
        for (const event of events) {
          if (looked >= BACKFILL_EVENTS && tables >= BACKFILL_TABLES) break;
          const due = tabled[`table:${event.tour}`] !== today && tables < BACKFILL_TABLES;
          if (looked >= BACKFILL_EVENTS && !due) continue;
          // The backfill is never urgent; it leaves Lichess room for the games being played.
          await pause(1500);
          const detail = await get<{ tour: LichessTour; rounds: LichessRound[] }>(`/${event.tour}`);
          if (!detail) continue;
          const whole = new Set(event.rounds.filter((r) => r.whole).map((r) => r.id));
          const lacking = event.asMatches
            ? event.rounds.some((r) => !r.whole)
              ? detail.rounds.filter((r) => r.finished)
              : []
            : detail.rounds.filter((r) => r.finished && !whole.has(`lichess-${r.id}`));
          const over =
            detail.rounds.length > 0 &&
            detail.rounds.every((r) => r.finished) &&
            event.end < new Date().toISOString().slice(0, 10);
          if (lacking.length && looked < BACKFILL_EVENTS) {
            looked++;
            const broadcast = event.asMatches
              ? await fetchBroadcast(event.tour, true)
              : await fetchBroadcast(
                  event.tour,
                  false,
                  undefined,
                  undefined,
                  lacking.slice(0, BACKFILL_ROUNDS).map((r) => r.id),
                );
            if (!broadcast) continue;
            await hand(ctx, broadcast, true);
            if (broadcast.over.length)
              await ctx.runMutation(internal.lichess.noteRounds, { ids: broadcast.over });
            await ctx.runMutation(internal.ingest.put, {
              digest: { key: `table:${event.tour}`, hash: today },
            });
            // Whether it is whole now is for the next run to find out.
            continue;
          }
          // Nothing missing: the organiser's table is still read once a day, for every event the
          // store follows and not only the few the hourly look reads.
          if (due) {
            tables++;
            const table = await standingsOf(detail.tour);
            if (table.standings)
              await hand(ctx, { tour: detail.tour, rounds: detail.rounds, games: {}, ...table });
            await ctx.runMutation(internal.ingest.put, {
              digest: { key: `table:${event.tour}`, hash: today },
            });
          }
          if (over && !lacking.length)
            await ctx.runMutation(internal.ingest.put, {
              digest: { key: `filled:lichess-${event.tour}`, hash: "whole" },
            });
        }
      },
      300_000,
    );
    return null;
  },
});

/** One event to look at now, with all the look needs to know of it. */
const looked = v.object({
  /** Its Lichess id. */
  tour: v.string(),
  /** The rounds the store has games under way in. */
  rounds: v.array(v.string()),
  /** When it was due (`looks`). */
  from: v.optional(v.number()),
  /** The notes of how it is played (`hand`). */
  notes: v.array(v.object({ key: v.string(), hash: v.string() })),
});

/**
 * Once a minute (`ingest.tick`), given what is due: has the events looked at that have a game
 * under way or a round about to begin. The turn to ask Lichess is taken here, and everything the
 * look needs goes with it, so that it asks the store nothing before it asks Lichess.
 */
export async function lookAtChess(ctx: MutationCtx, looks: Doc<"looks">[]): Promise<void> {
  const due = await toursToLook(ctx, looks, Date.now());
  if (!due.length || !(await takeTurn(ctx, 25_000))) return;
  const tours: Infer<typeof looked>[] = [];
  for (const { tour, rounds } of due) {
    const scope = `lichess-${tour}`;
    const look = looks.find((row) => row.key === scope) ?? (await lookOf(ctx, scope));
    const notes = [];
    for (const key of [`${scope}:play`, `${scope}:play-whole`]) {
      const hash = await noteOf(ctx, key);
      if (hash !== undefined) notes.push({ key, hash });
    }
    tours.push({ tour, rounds, from: look?.from, notes });
  }
  await ctx.scheduler.runAfter(0, internal.lichess.refresh, { tours });
}

/** What `lookAtChess` found due: only the rounds in progress. The turn is taken already. */
export const refresh = internalAction({
  args: { tours: v.array(looked) },
  returns: v.null(),
  handler: async (ctx, { tours }) => {
    await inTurn(ctx, async () => {
      for (const { tour, rounds, from, notes } of tours) {
        const broadcast = await fetchBroadcast(tour, false, undefined, rounds);
        if (!broadcast) {
          // Not answered for a day: taken down. The hourly look puts back what still leads.
          if (from && from < Date.now() - DAY)
            await ctx.runMutation(internal.looks.set, { key: `lichess-${tour}`, from: null });
          continue;
        }
        const playNotes = Object.fromEntries(notes.map((note) => [note.key, note.hash]));
        await hand(ctx, broadcast, false, undefined, playNotes);
        await noteNext(ctx, broadcast, from);
      }
    });
    return null;
  },
});

/**
 * Read these broadcasts whole once more, by Lichess ids, and store them as they are read now:
 * for events stored wrongly before a fix (a Swiss stored as matches), which Lichess no longer
 * lists among its leading broadcasts and so no hourly look reaches. Run by hand:
 * `npx convex run lichess:reread '{"ids":["1V1OT8Fs"]}'`. One request a round, under the turn
 * every chess job shares.
 */
export const reread = internalAction({
  args: { ids: v.array(v.string()) },
  // False when another chess job had the turn: run it again a minute later.
  returns: v.boolean(),
  handler: async (ctx, { ids }) => {
    return await politely(
      ctx,
      async () => {
        for (const id of ids.slice(0, 10)) {
          const broadcast = await fetchBroadcast(id, true);
          if (!broadcast) continue;
          // Every match handed over again, as the read whole in `sync` does.
          await hand(ctx, broadcast, true);
          await ctx.runMutation(internal.ingest.put, {
            digest: { key: `series:${id}`, hash: "whole" },
          });
          if (broadcast.over.length)
            await ctx.runMutation(internal.lichess.noteRounds, { ids: broadcast.over });
        }
      },
      300_000,
    );
  },
});

/**
 * The Lichess broadcasts to look at now, by Lichess ids: those with a game in progress, with
 * the rounds those games are in, and those whose next round is due.
 */
export const liveTours = internalQuery({
  args: {},
  returns: v.array(v.object({ tour: v.string(), rounds: v.array(v.string()) })),
  handler: async (ctx) => {
    const now = Date.now();
    return await toursToLook(ctx, await dueLooks(ctx, now), now);
  },
});

async function toursToLook(ctx: QueryCtx, looks: Doc<"looks">[], now: number) {
  // The lower tiers' games are left to their own gentle look (`minor`): asking Lichess
  // about them every minute is not what they are kept for.
  const rows = await underWay(ctx, "lichess-", undefined).take(500);
  const due = new Set(looks.map((row) => row.key));
  const tours = new Map<string, Set<string>>();
  for (const { tournamentId, roundId, at } of rows) {
    // One begun long ago is asked about here only while its event is due; what is left over
    // from a look that failed is not chased every minute (`finishLeft`).
    if (!tournamentId.startsWith("lichess-") || (at < now - LONG && !due.has(tournamentId)))
      continue;
    const tour = tournamentId.slice("lichess-".length);
    const rounds = tours.get(tour) ?? new Set<string>();
    if (roundId.startsWith("lichess-")) rounds.add(roundId.slice("lichess-".length));
    tours.set(tour, rounds);
  }
  // An event whose next round is due is looked at even though the store knows of no game in it
  // yet: the pairings of a round are often out only as it begins.
  for (const { key } of looks) {
    const tour = key.startsWith("lichess-") && key.slice("lichess-".length);
    if (tour && !tours.has(tour)) tours.set(tour, new Set());
  }
  return [...tours].map(([tour, rounds]) => ({ tour, rounds: [...rounds] }));
}

/** Drop `undefined` fields, which the database has no word for. */
function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

type TimeControl = Infer<typeof tournament>["timeControl"];

/** The event's time control as read now, with the games' clock read before where this look has none. */
export function timeControlKept(
  fresh: TimeControl,
  before: TimeControl,
): { timeControl?: NonNullable<TimeControl> } {
  const clock = fresh?.clock ?? before?.clock;
  const whole = { ...before, ...fresh, ...(clock && { clock }) };
  return Object.keys(whole).length ? { timeControl: whole } : {};
}

/** Write one mapped broadcast into the store. */
export const store = internalMutation({
  args: {
    tournament,
    competitors: v.array(competitor),
    matches: v.array(match),
    /** The fingerprints of what is handed over here, kept for the next time. */
    notes: v.optional(v.array(v.object({ key: v.string(), hash: v.string() }))),
  },
  handler: async (ctx, args) => {
    for (const note of args.notes ?? []) await remember(ctx, note);
    // Rewriting a row that has not changed would wake every screen for nothing.
    for (const doc of args.competitors) {
      const row = await ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", doc.id))
        .first();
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
    // Pairings of rounds fetched earlier are kept: this run may have fetched other rounds.
    const before = await ctx.db
      .query("tournaments")
      .withIndex("by_key", (q) => q.eq("key", args.tournament.id))
      .first();
    const known = new Map(
      (before?.doc.stages[0]?.rounds ?? []).map((r) => [r.id, r.matchIds] as const),
    );
    // A look that did not read the organiser's table leaves the last one read in place.
    const kept = {
      ...(before?.doc.standings && { standings: before.doc.standings }),
      ...(before?.doc.teams && { teams: before.doc.teams }),
    };
    const doc = {
      ...(args.tournament.standings ? {} : kept),
      ...args.tournament,
      // A look that did not read the written games does not know their clock: the one read
      // before is kept.
      ...timeControlKept(args.tournament.timeControl, before?.doc.timeControl),
      // The step of a season the event is, or the one it was given before (`seasons.ts`).
      ...seasonPart(args.tournament, before?.doc),
      // Who runs it: Kiming's own rules (`organizers.ts`).
      ...hostsPart(args.tournament),
      participantIds: [
        ...new Set([...(before?.doc.participantIds ?? []), ...args.tournament.participantIds]),
      ],
      stages: args.tournament.stages.map((stage) => ({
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
    // The time of checking differs on every run. Alone it is a reason to write only every six
    // hours: the event is read by every open screen, and each write sends it to all of them.
    const settled =
      before && same({ ...before.doc, provenance: null }, { ...doc, provenance: null });
    const recent =
      before &&
      Date.parse(doc.provenance.checkedAt) - Date.parse(before.doc.provenance.checkedAt) <
        CHECKED_EVERY;
    // An event of the lower tiers is kept, but left out of what the screens read at once.
    const minor = isMinor(doc.tier) || undefined;
    if (!before) await insertShown(ctx, "tournaments", { key: doc.id, end: doc.end, minor, doc });
    else if (!(settled && recent) || before.end !== doc.end || before.minor !== minor)
      await patchShown(ctx, "tournaments", before, { end: doc.end, minor, doc });
    if (!settled) await putHosted(ctx, doc);

    // An event read game by game until it turned out to be played as matches (`mapBroadcast`)
    // has its games written twice: alone, and inside the matches. The ones alone belong to a
    // stage the event no longer has; left in the store they would stay "being played" for ever.
    const stages = new Set(doc.stages.map((stage) => stage.id));
    for (const stage of before?.doc.stages ?? []) {
      if (stages.has(stage.id)) continue;
      for (const id of stage.rounds.flatMap((r) => r.matchIds)) {
        const row = await ctx.db
          .query("matches")
          .withIndex("by_key", (q) => q.eq("key", id))
          .first();
        if (row && row.doc.stageId === stage.id) await deleteShown(ctx, "matches", row);
      }
    }

    const event = doc;
    // The games over since the last read, for Kiming's live rating (`chessLive.ts`).
    const ratings = ratingsOf(args.competitors);
    const now = Date.now();
    const fed: LiveGame[] = [];
    const feed = (before: Infer<typeof match> | undefined, after: Infer<typeof match>) => {
      const game = fedOf(before, after, event, ratings, now);
      if (game) fed.push(game);
    };
    for (const m of args.matches) {
      const row = await ctx.db
        .query("matches")
        .withIndex("by_key", (q) => q.eq("key", m.id))
        .first();
      const live = m.status === "live";
      const at = Date.parse(m.scheduledAt);
      if (!row) {
        await insertShown(ctx, "matches", { key: m.id, live, at, minor, doc: m });
        // A game first seen being played has its chance kept (`forecasts.ts`).
        await noteMatch(ctx, undefined, m, event);
        feed(undefined, m);
        continue;
      }
      // An event moved to another tier takes its games with it.
      const moved = row.minor !== minor;
      // Moves it still has inside are not lost with what is written over them (`partRecords`).
      await parted(ctx, row);
      // A match of several games: this look saw some of them. Each game is known by the
      // round it was played in; the ones not seen now stay as they are.
      if (m.games.some((one) => one.ref)) {
        const games = new Map(row.doc.games.map((one) => [one.label, one] as const));
        for (const one of m.games) {
          // A look that could not read the moves knows neither the opening nor the length.
          const before = games.get(one.label);
          games.set(
            one.label,
            one.detail || !before?.detail ? one : { ...one, detail: before.detail },
          );
        }
        const inOrder = [...games.values()].sort(
          (x, y) =>
            (x.startedAt ?? "9").localeCompare(y.startedAt ?? "9") ||
            x.label.localeCompare(y.label, undefined, { numeric: true }),
        );
        const began = inOrder.find((one) => one.startedAt)?.startedAt;
        const whole = {
          ...m,
          games: inOrder,
          bestOf: Math.max(m.bestOf, inOrder.length),
          // Still to be played, it stands at its next game; otherwise where it began.
          scheduledAt: m.status === "scheduled" ? m.scheduledAt : (began ?? m.scheduledAt),
        };
        if (moved || !same(row.doc, whole))
          await patchShown(ctx, "matches", row, {
            live,
            at: Date.parse(whole.scheduledAt),
            minor,
            doc: whole,
          });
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
    await noteLive(ctx, fed, args.competitors);

    // Organisers now and then set a round's games up anew, under new names, or a round anew
    // under a new name; the old names then answer nothing. Their games are in no round any
    // more and would stay "being played" for ever. They are what an earlier read listed and
    // this one does not: in a round read now, or in a round the event no longer has.
    await settleDropped(ctx, doc.id, droppedGames(before?.doc, doc, args.tournament));
  },
});

/** Matches one step of `partRecords` looks at. */
const PARTED = 250;

/**
 * Once, by hand: the moves of the games that still have them inside their match are written to
 * `records` and taken out of it. It carries on by itself from the last match it looked at, and
 * can be started again from any.
 */
export const partRecords = internalMutation({
  args: { after: v.optional(v.string()) },
  returns: v.object({ matches: v.number(), last: v.string() }),
  handler: async (ctx, { after = "lichess-" }) => {
    const rows = await ctx.db
      .query("matches")
      .withIndex("by_key", (q) => q.gt("key", after).lt("key", "lichess."))
      .take(PARTED);
    let matches = 0;
    for (const row of rows) {
      if (!row.doc.games.some((game) => game.moves && game.status === "finished")) continue;
      matches++;
      await patchShown(ctx, "matches", row, {
        doc: { ...row.doc, games: await parted(ctx, row) },
      });
    }
    const last = rows.at(-1)?.key ?? after;
    if (rows.length === PARTED)
      await ctx.scheduler.runAfter(0, internal.lichess.partRecords, { after: last });
    else console.log(`lichess: the moves are apart, up to ${last}`);
    return { matches, last };
  },
});

type StoredTournament = Infer<typeof tournament>;

/**
 * The games an earlier read listed in a round of the event and this read does not: in a
 * round read now (its list is the one Lichess gives today), or in a round the event no longer
 * has. A round not read now keeps its list, so it drops nothing; neither does a read that
 * finds the event without any round, which is a fault of the answer, not of the event.
 * Matches of a broadcast played as matches only ever gather games, so they drop nothing here.
 */
export function droppedGames(
  before: StoredTournament | undefined,
  after: StoredTournament,
  read: StoredTournament,
): string[] {
  if (!before) return [];
  const now = new Map(after.stages.map((stage) => [stage.id, stage] as const));
  const fresh = new Map(
    read.stages.flatMap((stage) => stage.rounds.map((round) => [round.id, round] as const)),
  );
  const listed = new Set(after.stages.flatMap((stage) => stage.rounds.flatMap((r) => r.matchIds)));
  const out = new Set<string>();
  for (const stage of before.stages) {
    if (stage.id !== "rounds") continue;
    const kept = now.get(stage.id);
    if (!kept?.rounds.length) continue;
    const rounds = new Set(kept.rounds.map((round) => round.id));
    for (const round of stage.rounds) {
      const gone = !rounds.has(round.id);
      const reread = !!fresh.get(round.id)?.matchIds.length;
      if (!gone && !reread) continue;
      for (const id of round.matchIds) if (!listed.has(id)) out.add(id);
    }
  }
  return [...out];
}

/**
 * Games an organiser took out of an event. A game of the same two players in the event, under
 * another name, took its place: it is deleted, and the event's page and every list show the
 * new one (who sat at which board goes with the players). A game nobody took the place of is
 * kept, as withdrawn: neither live nor over, so no screen calls it under way or gives it a
 * result. A game that was over before it was taken out is left as it was: it was played.
 */
async function settleDropped(ctx: MutationCtx, tournamentId: string, ids: string[]) {
  if (!ids.length) return;
  const event = await ctx.db
    .query("tournaments")
    .withIndex("by_key", (q) => q.eq("key", tournamentId))
    .first();
  const listed = new Set(
    (event?.doc.stages ?? []).flatMap((stage) => stage.rounds.flatMap((r) => r.matchIds)),
  );
  for (const id of ids.slice(0, ORPHANS_AT_ONCE)) {
    if (listed.has(id)) continue;
    const row = await ctx.db
      .query("matches")
      .withIndex("by_key", (q) => q.eq("key", id))
      .first();
    if (!row || row.doc.tournamentId !== tournamentId) continue;
    let replaced = false;
    for (const sides of [row.doc.sides, [...row.doc.sides].reverse()]) {
      const same = await ctx.db
        .query("matches")
        .withIndex("by_doc_sides_and_at", (q) => q.eq("doc.sides", sides))
        .take(50);
      if (
        same.some((m) => m.key !== id && m.doc.tournamentId === tournamentId && listed.has(m.key))
      )
        replaced = true;
      if (replaced) break;
    }
    if (replaced) {
      await deleteShown(ctx, "matches", row);
      continue;
    }
    if (row.doc.status !== "finished" && !row.doc.withdrawn) await withdraw(ctx, row);
  }
}

/** A game that was never played: neither live nor over. */
async function withdraw(ctx: MutationCtx, row: Doc<"matches">) {
  await patchShown(ctx, "matches", row, {
    live: false,
    doc: {
      ...row.doc,
      status: "scheduled",
      withdrawn: true,
      games: row.doc.games.map((g) =>
        g.status === "live" ? { ...g, status: "scheduled" as const } : g,
      ),
    },
  });
}

/** Games settled in one transaction; the rest at the next read or the hourly look. */
const ORPHANS_AT_ONCE = 200;

/**
 * Every hour, after the hourly look: chess games the store holds as being played that their
 * event no longer lists, whatever left them so (a round set up anew before this check was
 * made on every read, a round whose games were read under other names). No request to
 * Lichess: the store's live games of chess and their events are read, nothing else.
 */
export const orphans = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const rows = [
      ...(await underWay(ctx, "lichess-", undefined).take(500)),
      ...(await underWay(ctx, "lichess-", true).take(500)),
    ];
    const byEvent = new Map<string, string[]>();
    for (const row of rows) {
      const list = byEvent.get(row.tournamentId) ?? [];
      list.push(row.key);
      byEvent.set(row.tournamentId, list);
    }
    let settled = 0;
    for (const [tournamentId, ids] of byEvent) {
      const event = await ctx.db
        .query("tournaments")
        .withIndex("by_key", (q) => q.eq("key", tournamentId))
        .first();
      // An event the store does not have cannot say which of its games it lists.
      if (!event) continue;
      const listed = new Set(event.doc.stages.flatMap((s) => s.rounds.flatMap((r) => r.matchIds)));
      const left = ids.filter((id) => !listed.has(id));
      settled += left.length;
      await settleDropped(ctx, tournamentId, left);
    }
    return settled;
  },
});

/**
 * Pictures of chess players. Lichess keeps a page for every player FIDE lists, and for the
 * better known a photograph with the name of who took it and its licence. Each player is asked
 * about once; the strongest first, a few dozen a run, one request at a time.
 */
async function remember(ctx: MutationCtx, note: { key: string; hash: string }) {
  const row = await ctx.db
    .query("digests")
    .withIndex("by_key", (q) => q.eq("key", note.key))
    .first();
  if (!row) await ctx.db.insert("digests", note);
  else if (row.hash !== note.hash) await ctx.db.patch("digests", row._id, { hash: note.hash });
}

/** Nothing new, but looked at: the event says when its facts were last confirmed. */
export const checked = internalMutation({
  args: {
    key: v.string(),
    at: v.string(),
    note: v.object({ key: v.string(), hash: v.string() }),
  },
  returns: v.null(),
  handler: async (ctx, { key, at, note }) => {
    await remember(ctx, note);
    const row = await ctx.db
      .query("tournaments")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first();
    if (row)
      await patchShown(ctx, "tournaments", row, {
        doc: { ...row.doc, provenance: { ...row.doc.provenance, checkedAt: at } },
      });
    return null;
  },
});

/** Remember rounds that are over and stored, so that they are not asked for again. */
export const noteRounds = internalMutation({
  args: { ids: v.array(v.string()) },
  returns: v.null(),
  handler: async (ctx, { ids }) => {
    for (const id of ids) {
      const key = `round2:${id}`;
      const row = await ctx.db
        .query("digests")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      if (!row) await ctx.db.insert("digests", { key, hash: "over" });
    }
    return null;
  },
});

const FACES_PER_RUN = 40;
/** Players asked about in one run while a round is being played. */
const FACES_WHILE_PLAYING = 8;
/** Earlier rounds of a running event read in one run. */
const EARLIER_PER_RUN = 3;
/** Parts of an event read whole in one run. */
const PARTS_PER_RUN = 3;

/** Events looked through for players without a face, and players read from them at most. */
const FACES_EVENTS = 30;
const FACES_READS = 2500;
/**
 * A player Lichess had no picture of is asked again after this long: Lichess adds pictures of
 * FIDE players all the time (a picture of Brandon Jacobson came after he was first asked).
 */
const FACES_AGAIN = 60 * DAY;

/** Whether a player asked about before is due to be asked again (`face:<key>` notes). */
export function faceDue(
  note: { hash: string; _creationTime: number } | null,
  now: number,
): boolean {
  if (!note) return true;
  if (!note.hash.startsWith("none")) return false;
  // "none:<when>"; the first notes said only "none", and were written when they were asked.
  const at = Number(note.hash.split(":")[1]) || note._creationTime;
  return now - at > FACES_AGAIN;
}

/**
 * Players of the chess events of the top tiers that end on `since` or later, without a picture
 * and not yet asked about, or asked long enough ago without a picture (`faceDue`); the
 * strongest first. Only those events' players are read: the store
 * holds far more chess players than any one read could.
 */
export const faceless = internalQuery({
  args: { since: v.string(), now: v.optional(v.number()) },
  returns: v.array(v.string()),
  handler: async (ctx, { since, now }) => {
    const events = await ctx.db
      .query("tournaments")
      .withIndex("by_doc_discipline_and_end", (q) =>
        q.eq("doc.discipline", "chess").gte("end", since),
      )
      .take(FACES_EVENTS);
    const keys = new Set(
      events
        .filter((row) => !row.minor)
        .flatMap((row) => row.doc.participantIds.filter((id) => id.startsWith("fide-"))),
    );
    const out: { key: string; rating: number }[] = [];
    for (const key of [...keys].slice(0, FACES_READS)) {
      const row = await ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      if (row?.doc.kind !== "player" || row.doc.image) continue;
      const asked = await ctx.db
        .query("digests")
        .withIndex("by_key", (q) => q.eq("key", `face:${key}`))
        .first();
      if (now === undefined ? !asked : faceDue(asked, now))
        out.push({ key, rating: row.doc.rating?.value ?? 0 });
    }
    return out
      .sort((x, y) => y.rating - x.rating)
      .slice(0, FACES_PER_RUN)
      .map((p) => p.key);
  },
});

export const setFace = internalMutation({
  args: { key: v.string(), image: v.optional(v.string()), credit: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { key, image, credit }) => {
    const note = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.eq("key", `face:${key}`))
      .first();
    const hash = image ? "found" : `none:${Date.now()}`;
    if (!note) await ctx.db.insert("digests", { key: `face:${key}`, hash });
    else await ctx.db.patch("digests", note._id, { hash });
    if (!image) return null;
    const row = await ctx.db
      .query("competitors")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first();
    if (row?.doc.kind !== "player") return null;
    const doc = withPicture(row.doc, image, credit);
    await patchShown(ctx, "competitors", row, { doc });
    // A picture that can be read has its colour read straight away; Lichess's own cannot, and
    // are marked as read by `withPicture`.
    if (unread(doc))
      await ctx.scheduler.runAfter(0, internal.photoColoursRead.read, { keys: [key] });
    return null;
  },
});

/** How often a run of faces that found the turn taken tries again, a few seconds apart. */
const FACES_TRIES = 20;

export const faces = internalAction({
  args: { tries: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { tries = 0 }) => {
    const ran = await politely(
      ctx,
      async () => {
        if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
        // While a round is being played the turn belongs mostly to the games: only a few are
        // asked about then. Some round is being played nearly always, so none at all would
        // leave the best-known players without a face for good.
        const playing = await ctx.runQuery(internal.lichess.liveTours, {});
        const since = new Date(Date.now() - 30 * DAY).toISOString().slice(0, 10);
        const all: string[] = await ctx.runQuery(internal.lichess.faceless, {
          since,
          now: Date.now(),
        });
        const wanted = playing.length ? all.slice(0, FACES_WHILE_PLAYING) : all;
        for (const key of wanted) {
          await pause(1000);
          const response = await fetch(
            `https://lichess.org/api/fide/player/${key.slice("fide-".length)}`,
            {
              headers: {
                Accept: "application/json",
                "User-Agent": "Bearing (esports schedule viewer)",
              },
            },
          ).catch(() => null);
          // Told to slow down, or not answered: stop, and carry on another day.
          if (response?.status === 429) throw new Refused();
          if (!response) return null;
          const body = response.ok
            ? ((await response.json().catch(() => null)) as {
                photo?: { small?: string; credit?: string };
              } | null)
            : null;
          await ctx.runMutation(internal.lichess.setFace, {
            key,
            image: body?.photo?.small,
            credit: body?.photo?.credit,
          });
        }
        // More may be waiting; a full run books the next.
        if (!playing.length && wanted.length >= FACES_PER_RUN)
          await ctx.scheduler.runAfter(30_000, internal.lichess.faces, {});
        return null;
      },
      120_000,
    );
    // While rounds are on, the games hold the turn most of the time, between their runs half a
    // minute apart: the faces wait for a gap.
    if (!ran && tries < FACES_TRIES)
      await ctx.scheduler.runAfter(4_000 + Math.random() * 4_000, internal.lichess.faces, {
        tries: tries + 1,
      });
    return null;
  },
});

// ---------------------------------------------------------------------------------------------
// Breadth

/** Broadcasts read in one run of the breadth, and the breath between two of them. */
const BREADTH_EVENTS = 3;
const BREADTH_BREATH = 2_000;
/** A broadcast under way is read again after this long, for the rounds that are over since. */
const BREADTH_AGAIN = 12 * 60 * 60_000;
/** Lichess lists past broadcasts back to about its fifth page; later ones are "too old". */
const BREADTH_PAGES = 5;
/** A broadcast that runs for longer than this is a league of engines, not an event. */
const BREADTH_SPAN = 400 * DAY;

/** `/api/broadcast/top`: on its first page what is under way, on every page what is over. */
interface Listing {
  active?: { tour: LichessTour }[];
  past?: { currentPageResults?: { tour: LichessTour }[] };
}

export interface Pick {
  id: string;
  /** Over: read once, whole. Otherwise read again now and then, the rounds that are over. */
  over: boolean;
  /** Below the top two tiers of chess: kept as tier C, without the moves. */
  lower: boolean;
}

/**
 * Which broadcasts of one page of the listing to read now: tier 3 and up, none that the hourly
 * look follows, none read whole before, an event under way only half a day after it was last
 * read. What is over comes first, the higher tiers first.
 */
export function breadthPicks(
  listing: Listing,
  /** For each broadcast listed, what is noted of it: `tour:<id>` and `breadth:<id>`. */
  noted: Record<string, string>,
  now: number,
): Pick[] {
  const tier = (tour: LichessTour) => tour.tier ?? 0;
  const active = (listing.active ?? []).map((entry) => entry.tour);
  // What the hourly look follows (`sync`): the top of what is under way.
  const followed = new Set(
    active
      .filter((tour) => tier(tour) >= 4)
      .sort((a, b) => tier(b) - tier(a))
      .slice(0, TOURS)
      .map((tour) => tour.id),
  );
  const fit = (tour: LichessTour) => {
    const [start = 0, end = start] = tour.dates ?? [];
    return tier(tour) >= 3 && !followed.has(tour.id) && end - start <= BREADTH_SPAN;
  };
  const due = (tour: LichessTour) =>
    fit(tour) &&
    noted[`tour:${tour.id}`] !== "whole" &&
    now - Number(noted[`breadth:${tour.id}`] ?? 0) > BREADTH_AGAIN;
  const over = (listing.past?.currentPageResults ?? [])
    .map((entry) => entry.tour)
    .filter(due)
    .sort((a, b) => tier(b) - tier(a));
  const going = active
    .filter(due)
    .sort(
      (a, b) =>
        Number(noted[`breadth:${a.id}`] ?? 0) - Number(noted[`breadth:${b.id}`] ?? 0) ||
        tier(b) - tier(a),
    );
  return [
    ...over.map((tour) => ({ id: tour.id, over: true, lower: tier(tour) < 4 })),
    ...going.map((tour) => ({ id: tour.id, over: false, lower: tier(tour) < 4 })),
  ];
}

/** What is noted of these broadcasts: read whole (`tour:`), and when last read (`breadth:`). */
export const breadthNoted = internalQuery({
  args: { ids: v.array(v.string()) },
  returns: v.record(v.string(), v.string()),
  handler: async (ctx, { ids }) => {
    const out: Record<string, string> = {};
    for (const id of ids.slice(0, 200))
      for (const key of [`tour:${id}`, `breadth:${id}`]) {
        const row = await ctx.db
          .query("digests")
          .withIndex("by_key", (q) => q.eq("key", key))
          .first();
        if (row) out[key] = row.hash;
      }
    const page = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.eq("key", "breadth-page"))
      .first();
    if (page) out["breadth-page"] = page.hash;
    const written = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.eq("key", "historybytes"))
      .first();
    if (written) out.historybytes = written.hash;
    return out;
  },
});

/**
 * Every hour, and only while no round is being played: chess events the hourly look does not
 * follow, a few a run, one request at a time under the same turn as every chess job.
 *
 * - Broadcasts that are over, tier 3 and up, from the pages Lichess lists (about three weeks
 *   back; it answers "too old" past the fifth page). Each is read whole, once.
 * - Broadcasts under way that the hourly look leaves out, the rounds that are over, every half
 *   day. A round still being played is left for the next read: the lists would otherwise show
 *   it as under way and the minutely look follow it.
 *
 * Tier 3 is kept as tier C (`isMinor`): in the store and on its own pages, without the moves
 * of its games, which are most of a game's weight. The organiser's table comes with each.
 */
export const breadth = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const playing = await ctx.runQuery(internal.lichess.liveTours, {});
    if (playing.length) return null;
    await politely(
      ctx,
      async () => {
        const at: Record<string, string> = await ctx.runQuery(internal.lichess.breadthNoted, {
          ids: [],
        });
        // What the history of every source may write into the store, shared with PandaScore's
        // (`pandascore.history`): live data must always have room on the free plan.
        let written = Number(at.historybytes ?? 0);
        const cap = Number(process.env.KIMING_HISTORY_MB || 200) * 1_000_000;
        if (written >= cap) return;
        const page = Math.min(Math.max(Number(at["breadth-page"] ?? 1) || 1, 1), BREADTH_PAGES);
        const listing = await get<Listing>(`/top?page=${page}`);
        if (!listing) return;
        const listed = [...(listing.active ?? []), ...(listing.past?.currentPageResults ?? [])].map(
          (entry) => entry.tour.id,
        );
        const noted: Record<string, string> = await ctx.runQuery(internal.lichess.breadthNoted, {
          ids: listed,
        });
        const picks = breadthPicks(listing, noted, Date.now());
        for (const pick of picks.slice(0, BREADTH_EVENTS)) {
          await pause(BREADTH_BREATH);
          const broadcast = await fetchBroadcast(
            pick.id,
            true,
            undefined,
            undefined,
            [],
            !pick.lower,
          );
          if (!broadcast) continue;
          const finished = new Set(broadcast.rounds.filter((r) => r.finished).map((r) => r.id));
          const whole = broadcast.rounds.length > 0 && finished.size === broadcast.rounds.length;
          // Only rounds that are over: nothing read here is ever shown as being played.
          broadcast.games = Object.fromEntries(
            Object.entries(broadcast.games).filter(([round]) => finished.has(round)),
          );
          await hand(ctx, broadcast, false, pick.lower ? "C" : undefined);
          await ctx.runMutation(internal.ingest.put, {
            digest: whole
              ? { key: `tour:${pick.id}`, hash: "whole" }
              : { key: `breadth:${pick.id}`, hash: String(Date.now()) },
          });
          written += JSON.stringify(broadcast.games).length;
          await ctx.runMutation(internal.ingest.put, {
            digest: { key: "historybytes", hash: String(written) },
          });
          if (written >= cap) break;
        }
        // A page with nothing left after this run: the next run reads the next one.
        if (picks.length <= BREADTH_EVENTS)
          await ctx.runMutation(internal.ingest.put, {
            digest: { key: "breadth-page", hash: String((page % BREADTH_PAGES) + 1) },
          });
      },
      180_000,
    );
    return null;
  },
});

// ---------------------------------------------------------------------------------------------
// The lower tiers while they are played

/** Lower-tier events looked at in one run, and rounds read for each at most. */
const MINOR_EVENTS = 3;
const MINOR_ROUNDS = 4;
/** While a round is being played, its event is looked at again after this long. */
const MINOR_AGAIN = 40 * 60_000;
/** Lichess's list of what is under way is read at most this often for them. */
const MINOR_LIST = 60 * 60_000;
/** A round over for longer than this before it was seen over is the breadth's to read. */
const MINOR_LATE = 3 * 60 * 60_000;
/** Between two requests of this look: it is never urgent. */
const MINOR_BREATH = 1_000;

/**
 * The broadcasts under way of the lower tier (tier 3, kept as tier C), from the first page of
 * Lichess's list: none the hourly look follows, none that runs for more than a year.
 */
export function minorPicks(listing: Listing): string[] {
  return (listing.active ?? [])
    .map((entry) => entry.tour)
    .filter((tour) => {
      const tier = tour.tier ?? 0;
      const [start = 0, end = start] = tour.dates ?? [];
      return tier >= 3 && tier < 4 && end - start <= BREADTH_SPAN;
    })
    .map((tour) => tour.id);
}

/**
 * The rounds of a lower-tier event to read now: those begun and not over (their pairings, and
 * where each game stands), and those over since the last look that the store has not taken
 * down over (`round2:` notes), for their results. The moves are never read for them.
 */
export function minorRounds(
  rounds: LichessRound[],
  over: (id: string) => boolean,
  now: number,
): LichessRound[] {
  const begun = rounds.filter(
    (r) => !r.finished && (r.ongoing || (r.startsAt !== undefined && r.startsAt <= now)),
  );
  const ended = rounds.filter(
    (r) => r.finished && !over(r.id) && now - (r.finishedAt ?? r.startsAt ?? 0) < MINOR_LATE,
  );
  return [...ended.slice(-2), ...begun.slice(-2)].slice(0, MINOR_ROUNDS);
}

/**
 * When a lower-tier event is next looked at, or 0 for not again: a while later while a round
 * is being played (its results once it is over), when its next round begins otherwise.
 */
export function minorNext(rounds: LichessRound[], now: number): number {
  const next = nextLook(rounds, now);
  if (!next) return 0;
  if (next <= now) return now + MINOR_AGAIN;
  return Math.max(next, now + 5 * 60_000);
}

/**
 * Every ten minutes: the rounds of lower-tier chess events while they are played, which the
 * breadth reads only once they are over. A round's pairings when it begins, where its games
 * stand every forty minutes while it is played, its results once it is over; never the moves.
 * Their games are kept apart from what the minutely look follows (`liveTours`), so a game
 * under way here costs Lichess nothing more than this.
 *
 * Requests: Lichess's list once an hour, then for at most three events due a run, one for the
 * event and one for each round read (four at most), a second apart: at most fifteen a run,
 * under the turn every chess job shares (`politely`).
 */
export const minor = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    await politely(
      ctx,
      async () => {
        const now = Date.now();
        const notes: Record<string, string> = await readDigests(ctx, "minor");
        if (now - Number(notes["minor:listed"] ?? 0) > MINOR_LIST) {
          const listing = await get<Listing>("/top?page=1");
          if (listing) {
            for (const id of minorPicks(listing)) {
              // An event looked at before is due already, or waits for its next round; one
              // whose rounds were all over is looked at again while Lichess still lists it,
              // for the rounds an organiser adds day by day.
              const note = notes[`minor:${id}`];
              if (note !== undefined && note !== "0") continue;
              notes[`minor:${id}`] = String(now);
              await ctx.runMutation(internal.ingest.put, {
                digest: { key: `minor:${id}`, hash: String(now) },
              });
            }
            await ctx.runMutation(internal.ingest.put, {
              digest: { key: "minor:listed", hash: String(now) },
            });
          }
        }
        const due = Object.entries(notes)
          .filter(([key, at]) => key !== "minor:listed" && Number(at) > 0 && Number(at) <= now)
          .sort((a, b) => Number(a[1]) - Number(b[1]))
          .slice(0, MINOR_EVENTS)
          .map(([key]) => key.slice("minor:".length));
        for (const id of due) {
          await pause(MINOR_BREATH);
          const detail = await get<{
            tour: LichessTour;
            rounds: LichessRound[];
            group?: LichessBroadcast["group"];
          }>(`/${id}`);
          // Not answered: tried again in two hours; the breadth reads it once it is over anyway.
          if (!detail) {
            await ctx.runMutation(internal.ingest.put, {
              digest: { key: `minor:${id}`, hash: String(now + 2 * 60 * 60_000) },
            });
            continue;
          }
          const kept = await keptOf(ctx, detail.rounds);
          const wanted = minorRounds(detail.rounds, (r) => kept.has(r), now);
          const games: Record<string, LichessGame[]> = {};
          for (const round of wanted) {
            await pause(MINOR_BREATH);
            const answer = await get<{ games?: LichessGame[] }>(`/-/-/${round.id}`);
            if (answer?.games) games[round.id] = answer.games;
          }
          if (Object.keys(games).length)
            await hand(
              ctx,
              { tour: detail.tour, rounds: detail.rounds, games, group: detail.group },
              false,
              "C",
            );
          const over = wanted.filter((r) => r.finished && games[r.id]).map((r) => r.id);
          if (over.length) await ctx.runMutation(internal.lichess.noteRounds, { ids: over });
          await ctx.runMutation(internal.ingest.put, {
            digest: { key: `minor:${id}`, hash: String(minorNext(detail.rounds, Date.now())) },
          });
        }
      },
      60_000,
    );
    return null;
  },
});
