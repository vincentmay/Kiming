import type {
  Competitor,
  Discipline,
  DisciplineId,
  Match,
  MatchStatus,
  Organization,
  Ranking,
  Stint,
  Tournament,
} from "./model.ts";

/**
 * How the world reaches a screen, and how old each part of it may be.
 *
 * What changes slowly and is the same for everyone (events, teams, players, and the matches
 * that are over or still to come) is read as a snapshot that Cloudflare keeps at its edge for a
 * few minutes, so that the store is asked once for everyone in that time, however many are
 * looking (`functions/data/world.json.ts`). The store puts it together whole once a day; in
 * between it says only what has changed (`WorldPart`), and the screen lays that over the whole
 * (`withChanges`). What changes by the second (the matches being
 * played, and those around them) is read from the store as it happens. The screen lays the
 * second over the first, match by match (`mergeMatches`).
 *
 * The rules are here, apart from the app, the edge and the store, so that all three agree and
 * the tests can hold them to it.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/**
 * How long one snapshot serves. Five minutes, because:
 * - the sources behind it are asked every hour (the live scores aside, which are not in it), so
 *   a snapshot younger than five minutes would not be newer in what it says;
 * - what does change by the minute (a match beginning or ending, a time moved just before the
 *   start) comes with the live part (`recentWindow`), which reaches well past five minutes;
 * - Cloudflare's free plan runs 100,000 requests a day: a screen in view all day asks 288 times,
 *   where two minutes would be 720.
 */
export const BUCKET = 5 * MINUTE;

/** Which snapshot is current at this instant: the same for everyone, whoever asks. */
export function bucketOf(now: number): number {
  return Math.floor(now / BUCKET);
}

/**
 * Where the one copy of the snapshot that every Cloudflare location shares is kept, in the bucket
 * behind `HISTORY_HOST`: by the store it is from, so that no copy of the app takes another's.
 */
export function snapshotKey(store: string): string {
  return `live/${new URL(store).host}/world.json`;
}

/** When the snapshot current at `now` gives way to the next. */
export function nextBucketAt(now: number): number {
  return (bucketOf(now) + 1) * BUCKET;
}

/**
 * Events read at once: those that ended within these weeks, or have not. Older ones are kept in
 * the store for good, and read by the page that shows one.
 */
export const EVENT_WEEKS = 60 * DAY;
/** How far back the matches read at once reach. */
export const MATCH_WEEKS = 45 * DAY;

/** The first day whose events are read at once: the same all day, so that everyone asks alike. */
export function eventsSince(now: number): string {
  return new Date(Math.floor(now / DAY) * DAY - EVENT_WEEKS).toISOString().slice(0, 10);
}

/** The first instant whose matches are read at once: the start of a day, some weeks back. */
export function matchesSince(now: number): number {
  return Math.floor(now / DAY) * DAY - MATCH_WEEKS;
}

/**
 * The parts the matches of a snapshot are read in, as spans of time.
 *
 * The store works a part out afresh only when something in it has changed, and then reads all of
 * it. Most changes fall around today (matches beginning, ending, being moved), so the days around
 * today are read one by one; the weeks before them, which hardly change, a week at a time, as
 * more than that can be more than one query may read; and what is further ahead in two parts. The
 * spans are counted from a fixed day, not from today, so that one stays the same from one day to
 * the next and the store's answer for it stays good.
 */
export function matchSpans(since: number, now: number): { from: number; to?: number }[] {
  const today = Math.floor(now / DAY) * DAY;
  const hot = today - DAY;
  const spans: { from: number; to?: number }[] = [];
  const BLOCK = 7 * DAY;
  for (let from = since; from < hot;) {
    const to = Math.min(hot, (Math.floor(from / BLOCK) + 1) * BLOCK);
    spans.push({ from, to });
    from = to;
  }
  for (let day = Math.max(hot, since); day < today + 2 * DAY; day += DAY)
    spans.push({ from: day, to: day + DAY });
  spans.push({ from: today + 2 * DAY, to: today + 9 * DAY });
  spans.push({ from: today + 9 * DAY });
  return spans;
}

/**
 * What changed in the world after a snapshot of it was put together: each event, team, player,
 * stint and match that says something else since, as it is now, and which of them the snapshot
 * has no more. The small tables come whole, where one of them changed.
 *
 * A snapshot is put together whole once a day and then only added to, a part every five minutes
 * (`functions/data/world.json.ts`, `convex/changes.ts`).
 */
export interface WorldPart {
  /** When it was read, by the store's clock: what the snapshot says is true as of then. */
  at: number;
  tournaments: Tournament[];
  /** Some of them may be in no event of the snapshot, which then goes without them. */
  competitors: Competitor[];
  stints: Stint[];
  matches: Match[];
  gone: { tournaments: string[]; stints: string[]; matches: string[] };
  base?: {
    disciplines: Discipline[];
    known: string[];
    organizations: Organization[];
    rankings: Ranking[];
  };
}

/** What a snapshot's changes are laid over. */
interface Whole {
  frame: {
    disciplines: Discipline[];
    known?: string[];
    organizations: Organization[];
    rankings: Ranking[];
    tournaments: Tournament[];
    competitors: Competitor[];
    stints: Stint[];
  };
  settled: Match[];
}

/**
 * The snapshot with the changes since laid over it, in the order they came: what one put together
 * whole at the time of the last would say.
 *
 * As there, the teams and players are those of the events, and the players on those teams now:
 * someone whose last event has gone goes with it.
 */
export function withChanges<S extends Whole>(whole: S, changes: readonly WorldPart[]): S {
  if (!changes.length) return whole;
  let { frame } = whole;
  const tournaments = byId(frame.tournaments);
  const competitors = byId(frame.competitors);
  const stints = byId(frame.stints);
  const matches = byId(whole.settled);
  for (const part of changes) {
    if (part.base) frame = { ...frame, ...part.base };
    lay(tournaments, part.tournaments, part.gone.tournaments);
    lay(competitors, part.competitors, []);
    lay(stints, part.stints, part.gone.stints);
    lay(matches, part.matches, part.gone.matches);
  }
  const wanted = new Set([...tournaments.values()].flatMap((t) => t.participantIds));
  const teams = new Set([...wanted].filter((id) => competitors.get(id)?.kind === "team"));
  const signed = [...stints.values()].filter((s) => teams.has(s.teamId));
  for (const stint of signed) wanted.add(stint.playerId);
  return {
    ...whole,
    frame: {
      ...frame,
      tournaments: [...tournaments.values()],
      competitors: [...competitors.values()].filter((c) => wanted.has(c.id)),
      stints: signed,
    },
    settled: [...matches.values()],
  };
}

function byId<T extends { id: string }>(items: readonly T[]): Map<string, T> {
  return new Map(items.map((item) => [item.id, item]));
}

function lay<T extends { id: string }>(
  held: Map<string, T>,
  changed: readonly T[],
  gone: readonly string[],
) {
  for (const id of gone) held.delete(id);
  for (const item of changed) held.set(item.id, item);
}

/** How often the live part's window of time moves on. */
export const SLOT = 30 * MINUTE;

/**
 * The matches read live besides those being played: the ones due to begin within half an hour,
 * and those that began within the last six hours and are over. A match that ends, or is moved
 * just before its start, is then shown as it is at once, and not when the next snapshot comes.
 *
 * Nothing in the store says when a match ended, only when it was due, so the window reaches back
 * as far as a long series or a long game of chess runs. It moves every half hour, so that the
 * store is asked the same question for half an hour: each new question is read afresh, once.
 */
export function recentWindow(now: number): { from: number; to: number } {
  const slot = Math.floor(now / SLOT) * SLOT;
  return { from: slot - 6 * HOUR, to: slot + SLOT + 30 * MINUTE };
}

/** A copy of a match, and when what it says was true (by this device's clock). */
export interface Seen<M> {
  match: M;
  asOf: number;
}

const ORDER: Record<MatchStatus, number> = { scheduled: 0, live: 1, finished: 2 };

/**
 * One copy of each match, from several readings of the world: the newest reading wins. Of two
 * taken at the same moment (both kept from the last visit, say), the one further along wins: a
 * match that is over is not shown as being played, nor one being played as still to come.
 *
 * In the order first met, so that the snapshot's order is kept.
 */
export function mergeMatches<M extends { id: string; status: MatchStatus }>(
  readings: readonly { matches: readonly M[]; asOf: number }[],
): M[] {
  const best = new Map<string, Seen<M>>();
  for (const { matches, asOf } of readings)
    for (const match of matches) {
      const had = best.get(match.id);
      if (!had || newer({ match, asOf }, had)) best.set(match.id, { match, asOf });
    }
  return [...best.values()].map((seen) => seen.match);
}

function newer<M extends { status: MatchStatus }>(a: Seen<M>, b: Seen<M>): boolean {
  if (a.asOf !== b.asOf) return a.asOf > b.asOf;
  return ORDER[a.match.status] > ORDER[b.match.status];
}

/** How long a match that has left the live part is kept as it was last seen, at most. */
export const LINGER = 30 * MINUTE;

/**
 * Matches that were being played at the last reading and are not now. Until a newer reading
 * says what became of one (the live window, or the next snapshot), it is shown as it was last
 * seen, so that it never drops out of the screens between the two.
 */
export function stillShown<M extends { id: string }>(
  kept: readonly (Seen<M> & { left: number })[],
  before: { matches: readonly M[]; asOf: number } | undefined,
  now: { matches: readonly M[]; asOf: number },
  at: number,
): (Seen<M> & { left: number })[] {
  const playing = new Set(now.matches.map((m) => m.id));
  const out = kept.filter((k) => !playing.has(k.match.id) && at - k.left < LINGER);
  const had = new Set(out.map((k) => k.match.id));
  for (const match of before?.matches ?? [])
    if (!playing.has(match.id) && !had.has(match.id))
      out.push({ match, asOf: before!.asOf, left: at });
  return out;
}

/**
 * The longest one game of each discipline runs, breaks and overtime included, and what is
 * allowed on top for a match that began late or was held up. Generous on purpose: a match is
 * only taken off "live" (`lapse`) once nothing that is really being played could still be.
 */
const PER_GAME: Record<DisciplineId, number> = {
  // Classical chess at 90 minutes for 40 moves, 30 more and 30 seconds a move runs past six hours.
  chess: 7 * HOUR,
  cs2: 2 * HOUR,
  lol: 75 * MINUTE,
  "rocket-league": 30 * MINUTE,
  // A Valorant or Siege map to 13 with overtime; a Dota 2 game can pass the hour and a half.
  valorant: 90 * MINUTE,
  r6siege: 90 * MINUTE,
  dota2: 2 * HOUR,
  // A cup or a field race is one "game" of a couple of hours.
  trackmania: 3 * HOUR,
};
const HELD_UP = 3 * HOUR;

/** The longest a match can be under way from its latest start, by game and length. */
export function longestRun(discipline: DisciplineId, bestOf: number): number {
  // Chess counts from the game being played: the games of a long match are days apart.
  const games = discipline === "chess" ? 1 : Math.max(1, bestOf);
  return games * PER_GAME[discipline] + HELD_UP;
}

/**
 * Whether a match its source calls under way is past the longest it can run. Its source then
 * stopped saying how it went (a lower-tier event read twice a day, a round set up anew under
 * other names), and "live" would be a guess. Counted from the latest start the match or one of
 * its games names: a chess match of several days is under way again on each.
 */
export function lapsed(
  match: Pick<Match, "status" | "scheduledAt" | "bestOf" | "games">,
  discipline: DisciplineId,
  now: number,
): boolean {
  if (match.status !== "live") return false;
  let latest = Date.parse(match.scheduledAt);
  for (const game of match.games) {
    const at = game.startedAt ? Date.parse(game.startedAt) : NaN;
    if (at > latest) latest = at;
  }
  if (Number.isNaN(latest)) return false;
  return now - latest > longestRun(discipline, match.bestOf);
}

/**
 * The matches with those past the longest they can run (`lapsed`) no longer under way: marked
 * `lapsed`, and neither live nor over, as nothing is known of how they ended. Their games still
 * said to be played are not either. The same array when none has lapsed.
 */
export function lapse<M extends Match>(
  matches: readonly M[],
  disciplineOf: (match: M) => DisciplineId | undefined,
  now: number,
): readonly M[] {
  let out: M[] | undefined;
  matches.forEach((match, index) => {
    const discipline = disciplineOf(match);
    if (!discipline || !lapsed(match, discipline, now)) return;
    out ??= [...matches];
    out[index] = {
      ...match,
      status: "scheduled",
      lapsed: true,
      games: match.games.map((g) => (g.status === "live" ? { ...g, status: "scheduled" } : g)),
    };
  });
  return out ?? matches;
}

/**
 * How old the time an event was last checked may be while its source is still being read: the
 * store writes it at most every six hours when nothing else changed (`CHECKED_EVERY` in
 * `convex/ingest.ts`, and the six-hour note in `convex/lichess.ts`), and the hourly look may
 * come up to an hour after that. A check older than this says the source has not been read.
 */
export const CONFIRMED_WITHIN = 7 * HOUR;
