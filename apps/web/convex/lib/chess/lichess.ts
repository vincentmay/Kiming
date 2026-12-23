import {
  gamesOfPgn,
  type LichessBroadcast,
  type LichessGame,
  type LichessRound,
  type LichessStanding,
  type LichessTeamRow,
  type LichessTour,
  roundsInPlay,
  roundsToFetch,
} from "@bearing/domain/lichess";
import { internal } from "../../_generated/api";
import type { ActionCtx } from "../../_generated/server";
import { pause } from "../wait";

const BASE = "https://lichess.org/api/broadcast";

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
export async function inTurn(ctx: ActionCtx, job: () => Promise<unknown>) {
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

export async function get<T>(path: string): Promise<T | null> {
  const response = await fetch(path.startsWith("https://") ? path : `${BASE}${path}`, {
    headers: { Accept: "application/json", "User-Agent": "Bearing (esports schedule viewer)" },
  });
  if (response.status === 429) throw new Refused();
  if (!response.ok) return null;
  return (await response.json()) as T;
}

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

/** Which of an event's rounds are over and in the store (`noteRounds`): those are not read again. */
export async function keptOf(ctx: ActionCtx, rounds: LichessRound[]): Promise<Set<string>> {
  const keys = rounds.filter((r) => r.finished).map((r) => `round2:${r.id}`);
  if (!keys.length) return new Set();
  const notes: { key: string }[] = await ctx.runQuery(internal.ingest.digestsOf, { keys });
  return new Set(notes.map(({ key }) => key.slice("round2:".length)));
}

/** A broadcast with the rounds that matter now; `whole` asks for every round it has. */
export async function fetchBroadcast(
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
export async function standingsOf(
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

/** Earlier rounds of a running event read in one run. */
const EARLIER_PER_RUN = 3;
