import { broadcastOf, platformOf, videoStartOf } from "../broadcasts.ts";
import type { Broadcast, GameResult, Match, Recording, Stage, Team, Tournament } from "../model.ts";
import { winnerOf } from "../derive.ts";
import { teamColors } from "./colors.ts";
import { isTeam } from "./leaguepedia.ts";
import { HOUR } from "../days.ts";

/**
 * Rocket League brackets from start.gg, mapped into the canonical model. Nothing here fetches
 * anything, so it can be tested against answers shaped like the documented ones.
 *
 * API: https://developer.start.gg/docs/intro. One GraphQL address, a token per product, about
 * eighty requests a minute and at most a thousand objects in one answer. Its terms ask that
 * start.gg is named and its links kept wherever its data is shown, and that the data is not
 * sold or handed on; every event made from it links back to its page there.
 *
 * Two uses:
 * - An event Kiming already has from PandaScore keeps PandaScore's matches; start.gg adds the
 *   goals of each game, where the teams reported them (`pairSets`, `scoresOf`).
 * - An event Kiming does not have (an RLCS open qualifier, a large community cup) is made from
 *   start.gg whole: its phases as stages, its sets as matches (`mapEvent`).
 */

export const API = "https://api.start.gg/gql/alpha";
/** Rocket League's id among start.gg's videogames. */
export const ROCKET_LEAGUE = 14;
/** Sets asked for in one request: each brings its two slots and up to seven games. */
export const SETS_PER_PAGE = 30;

/** The Rocket League tournaments of a stretch of days, with their Rocket League events. */
export const TOURNAMENTS_QUERY = `query RocketLeague($page: Int!, $after: Timestamp!, $before: Timestamp!, $name: String) {
  tournaments(query: {page: $page, perPage: 40, sortBy: "startAt asc", filter: {videogameIds: [${ROCKET_LEAGUE}], afterDate: $after, beforeDate: $before, name: $name}}) {
    pageInfo { totalPages }
    nodes {
      id name slug startAt endAt isOnline countryCode city venueName
      events(filter: {videogameId: [${ROCKET_LEAGUE}]}) { id name slug startAt state numEntrants teamRosterSize { minPlayers maxPlayers } }
    }
  }
}`;

/** One page of an event's sets; with `updatedAfter` in the filters, only those changed since. */
export const SETS_QUERY = `query Sets($id: ID!, $page: Int!, $filters: SetFilters) {
  event(id: $id) {
    id name slug startAt state numEntrants teamRosterSize { minPlayers maxPlayers }
    tournament { id name slug startAt endAt isOnline countryCode city venueName }
    phases { id name phaseOrder bracketType }
    sets(page: $page, perPage: ${SETS_PER_PAGE}, sortType: STANDARD, filters: $filters) {
      pageInfo { total totalPages }
      nodes {
        id state round fullRoundText identifier startAt startedAt completedAt winnerId totalGames vodUrl
        stream { streamName streamSource }
        phaseGroup { id phase { id } }
        slots { entrant { id name } standing { stats { score { value } } } prereqId prereqType prereqPlacement }
        games { orderNum winnerId entrant1Score entrant2Score }
      }
    }
  }
}`;

export interface SggEventRef {
  id: number;
  name: string;
  slug: string;
  startAt?: number | null;
  /** CREATED, ACTIVE or COMPLETED. */
  state?: string | null;
  numEntrants?: number | null;
  /** How many players a team of the event has: 3 for Rocket League's usual game. */
  teamRosterSize?: { minPlayers?: number | null; maxPlayers?: number | null } | null;
}

export interface SggTournament {
  id: number;
  name: string;
  slug: string;
  /** Seconds since 1970, as everywhere in start.gg. */
  startAt?: number | null;
  endAt?: number | null;
  isOnline?: boolean | null;
  countryCode?: string | null;
  city?: string | null;
  venueName?: string | null;
  events?: SggEventRef[] | null;
}

export interface SggPhase {
  id: number;
  name: string;
  phaseOrder?: number | null;
  /** SINGLE_ELIMINATION, DOUBLE_ELIMINATION, ROUND_ROBIN, SWISS, … */
  bracketType?: string | null;
}

export interface SggSlot {
  entrant?: { id: number; name: string } | null;
  /** The games the entrant won in the set; -1 where it was disqualified. */
  standing?: { stats?: { score?: { value?: number | null } | null } | null } | null;
  /** Where the entrant comes from while it is not yet known: another set, by id. */
  prereqId?: string | null;
  prereqType?: string | null;
  /** 1 for the winner of that set, 2 for its loser. */
  prereqPlacement?: number | null;
}

export interface SggGame {
  orderNum: number;
  winnerId?: number | null;
  /** Goals, where the teams reported them, of the set's first and second slot. */
  entrant1Score?: number | null;
  entrant2Score?: number | null;
}

export interface SggSet {
  /** A number, or a text starting "preview" for a bracket not yet begun. */
  id: string | number;
  /** 1 not begun, 2 under way, 3 over, 6 called to play. */
  state?: number | null;
  /** Positive in the winners' side of a bracket, negative in the losers'. */
  round?: number | null;
  fullRoundText?: string | null;
  identifier?: string | null;
  startAt?: number | null;
  startedAt?: number | null;
  completedAt?: number | null;
  winnerId?: number | null;
  /** Games in the series: 5 for a best-of-five. */
  totalGames?: number | null;
  phaseGroup?: { id: number; phase?: { id: number } | null } | null;
  slots?: SggSlot[] | null;
  games?: SggGame[] | null;
  /** A recording of the whole set, where the organiser entered one. */
  vodUrl?: string | null;
  /** The organiser's stream the set was put on: TWITCH, YOUTUBE, HITBOX or STREAMME. */
  stream?: { streamName?: string | null; streamSource?: string | null } | null;
}

/**
 * The organiser's stream a set was put on. Only Twitch is turned into an address: start.gg
 * gives a YouTube stream by a name that is not always the channel's address.
 */
export function streamOfSet(set: SggSet): Broadcast | undefined {
  const name = set.stream?.streamName?.trim();
  if (!name || set.stream?.streamSource !== "TWITCH" || !/^\w{2,25}$/.test(name)) return undefined;
  return broadcastOf(`https://www.twitch.tv/${name}`, { official: true, main: true });
}

/**
 * The set's recording, where it is a video on a platform Kiming knows; it starts with the set,
 * so it belongs to the first game. A link to a channel or to anything else is left out.
 */
export function recordingOfSet(set: SggSet): Recording | undefined {
  const url = set.vodUrl?.trim();
  if (!url || !/^https?:\/\//i.test(url)) return undefined;
  const made = broadcastOf(url);
  if (!made.replay) return undefined;
  const start = videoStartOf(url);
  return { url, platform: platformOf(url), ...(start !== undefined && { startSeconds: start }) };
}

export interface SggEvent extends SggEventRef {
  tournament?: SggTournament | null;
  phases?: SggPhase[] | null;
  sets?: { pageInfo?: { total?: number; totalPages?: number } | null; nodes?: SggSet[] | null };
}

/** The data of an answer, or null where start.gg answered with errors only. */
export function dataOf<T>(body: unknown): T | null {
  const answer = body as { data?: T | null; errors?: unknown[] } | null;
  return answer?.data ?? null;
}

const RLCS = /\bRLCS\b|Rocket League Championship|Club Champ/i;
/** Formats Kiming does not follow: Rocket League is played three against three. */
const SMALL = /\b(1v1|2v2|1s|2s|duos?|solos?)\b/i;
/**
 * Rocket League's other modes: the same game with other rules, which neither PandaScore's
 * results nor Kiming's ratings are about.
 */
const OTHER_MODE =
  /\b(heat ?seeker|hoops|drop ?shot|rumble|snow ?day|spike ?rush|knockout|gridiron)\b/i;

/**
 * Whether an event is played three against three in the usual mode: neither its names nor its
 * team size (where start.gg gives it) say otherwise. The first event made from start.gg, a cup
 * of 2026-11-28, was Heatseeker played one against one: its name says the first, and only its
 * team size the second.
 */
export function threeAside(
  tournament: Pick<SggTournament, "name">,
  event: Pick<SggEventRef, "name" | "teamRosterSize">,
): boolean {
  const name = `${tournament.name} ${event.name}`;
  if (SMALL.test(name) || OTHER_MODE.test(name)) return false;
  const most = event.teamRosterSize?.maxPlayers;
  return typeof most !== "number" || most >= 3;
}

/** Community events followed at once, the largest first. */
const COMMUNITY = 4;
/** A community event smaller than this is not followed. */
const COMMUNITY_SIZE = 32;

export interface Picked {
  tournament: SggTournament;
  event: SggEventRef;
  rlcs: boolean;
}

/**
 * Which events to follow of those listed: every RLCS event (the opens, their qualifiers, the
 * club championship's qualifiers), and the largest few community events of three against three.
 */
export function pickEvents(tournaments: SggTournament[]): Picked[] {
  const all = tournaments.flatMap((tournament) =>
    (tournament.events ?? []).map((event) => ({
      tournament,
      event,
      rlcs: RLCS.test(tournament.name) || RLCS.test(event.name),
    })),
  );
  const fit = all.filter(({ tournament, event }) => threeAside(tournament, event));
  const rlcs = fit.filter((p) => p.rlcs);
  const community = fit
    .filter((p) => !p.rlcs && (p.event.numEntrants ?? 0) >= COMMUNITY_SIZE)
    .sort((a, b) => (b.event.numEntrants ?? 0) - (a.event.numEntrants ?? 0))
    .slice(0, COMMUNITY);
  const seen = new Set<number>();
  return [...rlcs, ...community].filter((p) => !seen.has(p.event.id) && seen.add(p.event.id));
}

/**
 * How high an event Kiming makes from start.gg stands. An RLCS event of a few teams (a closed
 * qualifier, the last day of an open) is tier B; a large open bracket of the RLCS and every
 * community event is kept as tier C or D, which the screens that read the last weeks at once
 * leave out.
 */
export function tierOf(picked: Pick<Picked, "event" | "rlcs">): Tournament["tier"] {
  const size = picked.event.numEntrants ?? 0;
  if (picked.rlcs) return size > 0 && size <= 32 ? "B" : "C";
  return size >= 64 ? "C" : "D";
}

/** The event's id as the store names it. */
export const eventId = (id: number) => `sgg-event-${id}`;
const setId = (id: string | number) => `sgg-set-${id}`;
const seconds = (at: number) => new Date(at * 1000).toISOString().replace(/\.\d+Z$/, "Z");
const day = (at: number) => seconds(at).slice(0, 10);

/** Letters as they are typed without their marks, lower case, nothing but letters and digits. */
function plain(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\b(team|esports?|gaming|club)\b/g, "")
    .replace(/[^a-z0-9]/g, "");
}

export interface KnownTeam {
  id: string;
  name: string;
  short: string;
}

/**
 * The team Kiming already has under an entrant's name: the same name, give or take marks and
 * words like "Team", or its short name. Stricter than `isTeam`, since an entrant matched here is
 * written as that team without a second look: "G2 Stride" is not G2.
 */
export function knownTeam(name: string, teams: KnownTeam[]): KnownTeam | undefined {
  const key = plain(name);
  if (key.length < 2) return undefined;
  return (
    teams.find((t) => plain(t.name) === key) ??
    teams.find((t) => plain(t.short) === key && key.length <= 5)
  );
}

/** A team only start.gg knows, by its name, so that the same name is one team across events. */
export function teamIdOf(name: string): string {
  return `sgg-team-${plain(name) || "unknown"}`;
}

function newTeam(name: string): Team {
  const words = name.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const short = words.length > 1 ? words.map((w) => w[0]).join("") : (words[0] ?? name).slice(0, 4);
  return {
    kind: "team",
    id: teamIdOf(name),
    discipline: "rocket-league",
    name,
    short: short.slice(0, 5).toUpperCase(),
    region: "",
    colors: teamColors(name),
  };
}

const FORMAT: Record<string, Stage["format"]> = {
  SINGLE_ELIMINATION: "single-elim",
  DOUBLE_ELIMINATION: "double-elim",
  ROUND_ROBIN: "round-robin",
  SWISS: "swiss",
};

/** A set that is a bracket's preview, before the event begins: it has no lasting id. */
const preview = (set: SggSet) => String(set.id).startsWith("preview");

/** When a set is played, or was to be. */
function whenOf(set: SggSet): number | undefined {
  return set.startedAt ?? set.startAt ?? set.completedAt ?? undefined;
}

function statusOf(set: SggSet): Match["status"] {
  if (set.state === 3 || set.completedAt) return "finished";
  if (set.state === 2) return "live";
  return "scheduled";
}

/** The games a set's slots won, as start.gg gives them: -1 for a team disqualified. */
const won = (slot: SggSlot | undefined) => slot?.standing?.stats?.score?.value ?? undefined;

/**
 * A set's games in the order of the match's sides. `flip` is true where the match names the
 * set's second slot first. Goals are kept only where both are given, and turned round where
 * they contradict the winner start.gg names.
 */
export function gamesOf(set: SggSet, flip = false): GameResult[] {
  const ids = (set.slots ?? []).map((s) => s.entrant?.id);
  const side = (id: number | null | undefined) => {
    const at = id == null ? -1 : ids.indexOf(id);
    return at < 0 ? undefined : flip ? 1 - at : at;
  };
  return [...(set.games ?? [])]
    .sort((a, b) => a.orderNum - b.orderNum)
    .map((g): GameResult => {
      const winner = side(g.winnerId);
      let scores: number[] | undefined;
      const [one, two] = [g.entrant1Score, g.entrant2Score];
      if (typeof one === "number" && typeof two === "number" && one >= 0 && two >= 0) {
        scores = flip ? [two, one] : [one, two];
        // Goals that say the other team won are the other way round.
        if (winner !== undefined && scores[winner]! < scores[1 - winner]!) scores.reverse();
        if (scores[0] === scores[1]) scores = undefined;
      }
      return {
        label: `Game ${g.orderNum}`,
        status: "finished",
        ...(winner !== undefined && { winner }),
        ...(scores && { scores }),
      };
    });
}

// ---- Events Kiming already has ----

/** A Rocket League match of Kiming's, with what is needed to find it among start.gg's sets. */
export interface KnownMatch {
  key: string;
  tournamentId: string;
  scheduledAt: string;
  sides: { name: string; short: string }[];
  games: { status: string; winner?: number; scores?: number[] }[];
}

const HOURS = HOUR;

/**
 * The sets that are matches Kiming already has: the same two teams, played within twelve hours
 * of when the match was to begin. Each match is taken once, by the set nearest in time.
 * `flip` is true where the match names the set's second team first.
 */
export function pairSets(
  sets: SggSet[],
  matches: KnownMatch[],
): { set: SggSet; match: KnownMatch; flip: boolean }[] {
  const out: { set: SggSet; match: KnownMatch; flip: boolean; off: number }[] = [];
  for (const set of sets) {
    const [a, b] = (set.slots ?? []).map((s) => s.entrant?.name ?? "");
    const at = whenOf(set);
    if (!a || !b || at === undefined) continue;
    let best: { match: KnownMatch; flip: boolean; off: number } | undefined;
    for (const match of matches) {
      const [x, y] = match.sides;
      if (!x || !y) continue;
      const off = Math.abs(at * 1000 - Date.parse(match.scheduledAt));
      if (off > 12 * HOURS || (best && best.off <= off)) continue;
      if (isTeam(a, x) && isTeam(b, y)) best = { match, flip: false, off };
      else if (isTeam(a, y) && isTeam(b, x)) best = { match, flip: true, off };
    }
    if (best) out.push({ set, ...best });
  }
  // A match two sets claim goes to the nearer.
  const taken = new Map<string, (typeof out)[number]>();
  for (const pair of out) {
    const had = taken.get(pair.match.key);
    if (!had || pair.off < had.off) taken.set(pair.match.key, pair);
  }
  return [...taken.values()].map(({ set, match, flip }) => ({ set, match, flip }));
}

export interface ScoreFill {
  key: string;
  games: { index: number; winner: number; scores: number[] }[];
  /** The set's recording, for the match's first game. */
  vod?: Recording;
}

/**
 * The goals of each game of a set, for the match Kiming has: only where start.gg reported them,
 * and only where start.gg and Kiming agree on who won every game both know. A set that
 * disagrees is some other series, and gives nothing.
 */
export function scoresOf(set: SggSet, match: KnownMatch, flip: boolean): ScoreFill | null {
  const games = gamesOf(set, flip);
  const fills: ScoreFill["games"] = [];
  for (const [index, game] of games.entries()) {
    const ours = match.games[index];
    if (typeof game.winner !== "number") continue;
    if (
      ours &&
      ours.status === "finished" &&
      ours.winner !== undefined &&
      ours.winner !== game.winner
    )
      return null;
    if (!ours || ours.status !== "finished" || !game.scores) continue;
    fills.push({ index, winner: game.winner, scores: game.scores });
  }
  const vod = recordingOfSet(set);
  if (!fills.length && !vod) return null;
  return { key: match.key, games: fills, ...(vod && { vod }) };
}

const WORDS = new Set(["the", "of", "and", "rocket", "league", "rl", "series", "event"]);

function words(name: string): Set<string> {
  return new Set(
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w && !WORDS.has(w) && !/^20\d\d$/.test(w)),
  );
}

/**
 * Whether an event of Kiming's is this start.gg event under another name: days that overlap,
 * the same numbers, and names that share most of their words, years and filler left aside.
 */
export function sameEvent(
  theirs: { name: string; start: string; end: string },
  ours: { name: string; start: string; end: string },
): boolean {
  if (theirs.start > ours.end || ours.start > theirs.end) return false;
  const a = words(theirs.name);
  const b = words(ours.name);
  if (!a.size || !b.size) return false;
  // "Open 1" is not "Open 2".
  const numbers = (set: Set<string>) =>
    [...set]
      .filter((w) => /^\d+$/.test(w))
      .sort()
      .join();
  if (numbers(a) !== numbers(b)) return false;
  const shared = [...a].filter((w) => b.has(w)).length;
  return shared / Math.max(a.size, b.size) >= 0.75;
}

// ---- Events made from start.gg ----

export interface MappedEvent {
  tournament: Tournament;
  /** Teams only start.gg knows; those Kiming has keep their own record. */
  competitors: Team[];
  matches: Match[];
}

/** The name of an event as Kiming shows it: the tournament's, and the event's where it adds to it. */
function nameOf(tournament: SggTournament, event: SggEventRef): string {
  const generic = /^(rocket league|rl|3v3|3s|main( event)?|bracket|tournament|event)$/i;
  return generic.test(event.name.trim()) ? tournament.name : `${tournament.name}: ${event.name}`;
}

function roundOrder(set: SggSet): number {
  const round = set.round ?? 0;
  if (/grand final/i.test(set.fullRoundText ?? "")) return 1000 + round;
  return round >= 0 ? round : 100 - round;
}

const WORD: Record<number, string> = { 1: "one", 3: "three", 5: "five", 7: "seven" };

/**
 * An event Kiming does not have, made whole from start.gg: its phases as stages, its sets as
 * matches with their games, and what leads where. `teams` are Kiming's Rocket League teams: an
 * entrant who is one of them plays as that team, and anyone else is a team of start.gg's own.
 */
export function mapEvent(
  event: SggEvent,
  sets: SggSet[],
  picked: Pick<Picked, "rlcs">,
  teams: KnownTeam[],
  now: number,
): MappedEvent | null {
  const tournament = event.tournament;
  if (!tournament) return null;
  const id = eventId(event.id);
  const real = sets.filter((s) => !preview(s));
  const byId = new Map(real.map((s) => [String(s.id), s]));

  const competitors = new Map<string, Team>();
  const sideOf = (name: string): string => {
    const known = knownTeam(name, teams);
    if (known) return known.id;
    const team = newTeam(name);
    if (!competitors.has(team.id)) competitors.set(team.id, team);
    return team.id;
  };

  const phases = [...(event.phases ?? [])].sort(
    (a, b) => (a.phaseOrder ?? 0) - (b.phaseOrder ?? 0),
  );
  const phaseOf = (set: SggSet) => set.phaseGroup?.phase?.id ?? phases[0]?.id;
  const start = tournament.startAt ?? event.startAt ?? Math.floor(now / 1000);
  const end = Math.max(tournament.endAt ?? start, start);

  const matches: Match[] = [];
  for (const set of real) {
    const slots = set.slots ?? [];
    // A set with nobody in it yet is kept only where the bracket says who will play it.
    if (!slots.some((s) => s.entrant || s.prereqType === "set")) continue;
    const status = statusOf(set);
    const sides: Match["sides"] = [0, 1].map((i) => {
      const slot = slots[i];
      if (slot?.entrant) return { competitorId: sideOf(slot.entrant.name) };
      const from = slot?.prereqType === "set" ? byId.get(String(slot.prereqId)) : undefined;
      return {
        competitorId: null,
        placeholder: from?.fullRoundText
          ? `${slot?.prereqPlacement === 2 ? "Loser" : "Winner"} of ${from.fullRoundText}`
          : "To be decided",
      };
    });
    let games = gamesOf(set);
    const scores = [won(slots[0]), won(slots[1])];
    const winner = set.winnerId
      ? slots.findIndex((s) => s.entrant?.id === set.winnerId)
      : undefined;
    if (status === "finished" && scores.some((s) => s !== undefined && s < 0)) {
      // A team disqualified or absent: the set is over, but no game was played.
      games =
        winner !== undefined && winner >= 0
          ? [{ label: "Game 1", status: "finished", winner, detail: "Forfeit" }]
          : [];
    } else if (status === "finished" && !games.length && winner !== undefined && winner >= 0) {
      // Only the set's score was reported: as many games to each team, in an order not known.
      const counts = scores.map((s) => Math.max(0, s ?? 0));
      games = [winner, 1 - winner].flatMap((side) =>
        Array.from({ length: counts[side]! }, (): GameResult => ({
          label: "",
          status: "finished",
          winner: side,
          detail: "Order not reported",
        })),
      );
      games.forEach((g, i) => (g.label = `Game ${i + 1}`));
    }
    const tally = [0, 0];
    for (const g of games) if (typeof g.winner === "number") tally[g.winner]!++;
    const wins = Math.max(...tally);
    const bestOf = set.totalGames ?? (wins ? 2 * wins - 1 : 1);
    if (status !== "finished")
      for (let n = games.length + 1; n <= bestOf; n++)
        games.push({ label: `Game ${n}`, status: "scheduled" });
    if (status === "live") {
      const next = games.find((g) => g.status === "scheduled");
      if (next) next.status = "live";
    }
    const at = whenOf(set) ?? start;
    const vod = recordingOfSet(set);
    if (vod && games[0]) games[0] = { ...games[0], vods: [vod] };
    const stream = streamOfSet(set);
    matches.push({
      id: setId(set.id),
      tournamentId: id,
      stageId: `sgg-phase-${phaseOf(set)}`,
      roundId: "",
      scheduledAt: seconds(at),
      bestOf,
      status,
      sides,
      games,
      ...(stream && {
        stream: { label: "Twitch", url: stream.url },
        streams: [stream],
      }),
    });
  }

  // Where the winner and the loser of each set go next.
  const byKey = new Map(matches.map((m) => [m.id, m]));
  for (const set of real) {
    for (const slot of set.slots ?? []) {
      if (slot.prereqType !== "set" || !slot.prereqId) continue;
      const from = byKey.get(setId(slot.prereqId));
      const to = byKey.get(setId(set.id));
      if (!from || !to) continue;
      from.next = { ...from.next, [slot.prereqPlacement === 2 ? "loser" : "winner"]: to.id };
    }
  }

  const stages: Stage[] = phases.map((phase) => {
    const mine = real.filter((s) => phaseOf(s) === phase.id && byKey.has(setId(s.id)));
    const groups = new Map<string, { name: string; order: number; ids: string[] }>();
    for (const set of mine) {
      const round = set.round ?? 0;
      const key = round >= 0 ? `w${round}` : `l${-round}`;
      const group = groups.get(key) ?? {
        name: set.fullRoundText || `Round ${Math.abs(round)}`,
        order: roundOrder(set),
        ids: [],
      };
      group.ids.push(setId(set.id));
      groups.set(key, group);
    }
    const rounds = [...groups.entries()]
      .sort((a, b) => a[1].order - b[1].order)
      .map(([key, g]) => {
        const roundId = `sgg-phase-${phase.id}-${key}`;
        for (const mid of g.ids) byKey.get(mid)!.roundId = roundId;
        const short = g.name
          .split(/\s+/)
          .map((w) => w[0]?.toUpperCase() ?? "")
          .join("")
          .slice(0, 3);
        return { id: roundId, name: g.name, short, matchIds: g.ids };
      });
    const times = mine.flatMap((s) => whenOf(s) ?? []);
    const format = FORMAT[phase.bracketType ?? ""] ?? "rounds";
    const lengths = [...new Set(mine.flatMap((s) => (s.totalGames ? [s.totalGames] : [])))].sort(
      (a, b) => a - b,
    );
    const entrants = new Set(
      mine.flatMap((s) => (s.slots ?? []).flatMap((x) => x.entrant?.id ?? [])),
    );
    const explainer = [
      format === "double-elim"
        ? `${entrants.size} teams. Losing an early match does not end it here: the losers play on in elimination matches.`
        : format === "single-elim"
          ? `${entrants.size} teams, single elimination: lose once and you are out.`
          : "",
      lengths.length === 1
        ? `Every series is best-of-${WORD[lengths[0]!] ?? lengths[0]}.`
        : lengths.length > 1
          ? `Series are ${lengths.map((n) => `best-of-${WORD[n] ?? n}`).join(" and ")}.`
          : "",
    ]
      .filter(Boolean)
      .join(" ");
    return {
      id: `sgg-phase-${phase.id}`,
      name: phase.name,
      format,
      start: day(times.length ? Math.min(...times) : start),
      end: day(times.length ? Math.max(...times) : end),
      explainer,
      rounds,
    };
  });
  // A set of a phase not listed has nowhere to sit.
  const kept = matches.filter((m) => m.roundId);

  const participants = new Set(kept.flatMap((m) => m.sides.flatMap((s) => s.competitorId ?? [])));
  const last = stages.at(-1);
  // The final is the last stage's last round that is not its match for third place.
  const third = (name: string) => /\b(3rd|third)\b/i.test(name);
  const finalRound = last?.rounds.findLast((r) => !third(r.name));
  const thirdRound = last?.rounds.find((r) => third(r.name));
  const placements: Tournament["placements"] = [];
  const decided = (ids: string[] | undefined) => {
    const ms = ids?.map((mid) => byKey.get(mid)!);
    const m = ms?.length === 1 && ms[0]!.status === "finished" ? ms[0] : undefined;
    const won = m ? winnerOf(m) : undefined;
    return m && typeof won === "number"
      ? [m.sides[won]?.competitorId, m.sides[1 - won]?.competitorId]
      : undefined;
  };
  const top = decided(finalRound?.matchIds);
  if (top && event.state === "COMPLETED") {
    const [a, b] = top;
    if (a) placements.push({ place: "1st", rank: 1, competitorIds: [a] });
    if (b) placements.push({ place: "2nd", rank: 2, competitorIds: [b] });
    const [c, d] = decided(thirdRound?.matchIds) ?? [];
    if (c) placements.push({ place: "3rd", rank: 3, competitorIds: [c] });
    if (d) placements.push({ place: "4th", rank: 4, competitorIds: [d] });
  }

  return {
    tournament: {
      id,
      discipline: "rocket-league",
      name: nameOf(tournament, event),
      short: tournament.name,
      ...(picked.rlcs && { series: "RLCS" }),
      tier: tierOf({ event, rlcs: picked.rlcs }),
      organizer: "",
      location:
        tournament.isOnline || !tournament.countryCode
          ? null
          : {
              city: tournament.city ?? "",
              country: tournament.countryCode,
              ...(tournament.venueName && { venue: tournament.venueName }),
            },
      start: day(start),
      end: day(end),
      participantIds: [...participants],
      stages,
      ...(placements.length && { placements }),
      // start.gg's terms: its data is shown with its name and a link to the event there.
      provenance: {
        source: "start.gg",
        checkedAt: new Date(now).toISOString().replace(/\.\d+Z$/, "Z"),
        note: `https://www.start.gg/${event.slug}`,
      },
    },
    competitors: [...competitors.values()].filter((t) => participants.has(t.id)),
    matches: kept,
  };
}

// ---- Results for Kiming's ratings (docs/research/RATINGS.md §15) ----

/** Entrants asked for in one request: each brings its players, four or five at most. */
export const ENTRANTS_PER_PAGE = 50;

/** One page of an event's entrants with their players, read once an event is over. */
export const ENTRANTS_QUERY = `query Entrants($id: ID!, $page: Int!) {
  event(id: $id) {
    id
    entrants(query: {page: $page, perPage: ${ENTRANTS_PER_PAGE}}) {
      pageInfo { totalPages }
      nodes { id name participants { gamerTag player { id } } }
    }
  }
}`;

export interface SggEntrant {
  id: number;
  name: string;
  participants?: { gamerTag?: string | null; player?: { id: number | string } | null }[] | null;
}

/**
 * A Rocket League team Kiming has from PandaScore, with the handles of the players it fielded
 * around the event's days (`tenures`): what an entrant is matched against.
 */
export interface RosterTeam {
  id: string;
  name: string;
  short: string;
  handles: string[];
}

/** A handle as typed without marks, case or anything but letters and digits: "Rw9." is "rw9". */
export function plainTag(tag: string): string {
  return tag
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/** Players of a team who must be among an entrant's for the two to be one team. */
export const SHARED_PLAYERS = 2;

/**
 * The PandaScore team an entrant is, where the evidence is strong: the same name (as
 * `knownTeam` reads names) and at least two of the team's players among the entrant's. A name
 * alone is not enough (an academy or a namesake), nor are two players alone (a roster that
 * changed organisation is another team). Where more than one team would do, none is taken.
 */
export function teamOfEntrant(entrant: SggEntrant, teams: RosterTeam[]): RosterTeam | undefined {
  const tags = new Set(
    (entrant.participants ?? []).flatMap((p) => (p.gamerTag ? [plainTag(p.gamerTag)] : [])),
  );
  tags.delete("");
  const named = teams.filter((t) => knownTeam(entrant.name, [t]));
  const found = named.filter(
    (t) => new Set(t.handles.map(plainTag).filter((h) => tags.has(h))).size >= SHARED_PLAYERS,
  );
  return new Set(found.map((t) => t.id)).size === 1 ? found[0] : undefined;
}

/**
 * The key an entrant is rated under: the PandaScore team it was matched to, or else its three
 * or more players by their start.gg ids (`sgg-roster-…`), the same players being the same side
 * in every event. An entrant with fewer than three known players is no Rocket League team (a
 * solo or duo event) and is not rated.
 */
export function sideKeyOf(entrant: SggEntrant, teams: RosterTeam[]): string | undefined {
  const players = [
    ...new Set(
      (entrant.participants ?? []).flatMap((p) => (p.player?.id ? [String(p.player.id)] : [])),
    ),
  ].sort();
  if (players.length < 3) return undefined;
  return teamOfEntrant(entrant, teams)?.id ?? `sgg-roster-${players.join("-")}`;
}

/** A finished set as Kiming's `results` keeps it, credited to start.gg. */
export interface SggResult {
  key: string;
  game: "rocket-league";
  at: number;
  teams: string[];
  names: string[];
  winner: number;
  score: number[];
  tier: string;
  event: string;
  stage: string;
  lan: boolean;
  source: "start.gg";
}

/**
 * The sets of an event that count for the ratings: over, between two sides with keys (`sides`,
 * by entrant id), with a winner and a game score that agrees with it. A set either side forfeited
 * or was disqualified from, or with only a winner and no games, says nothing about play and is
 * left out. `phases`, where given, are the only phases taken: those PandaScore does not have.
 */
export function resultsOf(
  event: SggEvent,
  sets: SggSet[],
  picked: Pick<Picked, "rlcs">,
  sides: ReadonlyMap<number, string>,
  phases?: ReadonlySet<number>,
): SggResult[] {
  if (!event.tournament || !threeAside(event.tournament, event)) return [];
  const tier = tierOf({ event, rlcs: picked.rlcs }).toLowerCase();
  const out: SggResult[] = [];
  for (const set of sets) {
    if (preview(set) || statusOf(set) !== "finished" || !set.winnerId) continue;
    const slots = set.slots ?? [];
    const entrants = slots.map((s) => s.entrant);
    if (entrants.length !== 2 || !entrants[0] || !entrants[1]) continue;
    const teams = entrants.map((e) => sides.get(e!.id));
    if (!teams[0] || !teams[1] || teams[0] === teams[1]) continue;
    const phase = set.phaseGroup?.phase?.id;
    if (phases && (phase === undefined || !phases.has(phase))) continue;
    const winner = entrants.findIndex((e) => e!.id === set.winnerId);
    if (winner < 0) continue;
    // Games won: the set's score as reported, else counted from its games where every game
    // has its winner.
    const stated = slots.map(won);
    if (stated.some((x) => x !== undefined && x < 0)) continue;
    const games = gamesOf(set);
    const counted = [0, 1].map((i) => games.filter((g) => g.winner === i).length);
    const score = stated.every((x) => typeof x === "number")
      ? (stated as number[])
      : games.length && counted[0]! + counted[1]! === games.length
        ? counted
        : undefined;
    if (!score) continue;
    const [a, b] = score;
    if (a! + b! === 0 || score[winner]! <= score[1 - winner]!) continue;
    const when = set.completedAt ?? whenOf(set);
    if (when === undefined) continue;
    const at = when * 1000;
    out.push({
      key: setId(set.id),
      game: "rocket-league",
      at,
      teams: teams as string[],
      names: entrants.map((e) => e!.name),
      winner,
      score: [a!, b!],
      tier,
      event: eventId(event.id),
      stage: `sgg-phase-${phase ?? event.phases?.[0]?.id ?? 0}`,
      lan: event.tournament.isOnline === false,
      source: "start.gg",
    });
  }
  return out;
}

/**
 * The phases of an event PandaScore has none of: those in which no set was found among
 * PandaScore's matches (`pairSets`). Where PandaScore has some of an event (the last days of an
 * open, say), only the other phases (its early bracket) can add to the ratings without counting a
 * series twice.
 */
export function phasesWithout(event: SggEvent, paired: SggSet[]): Set<number> {
  const covered = new Set(paired.map((s) => s.phaseGroup?.phase?.id));
  return new Set((event.phases ?? []).map((p) => p.id).filter((id) => !covered.has(id)));
}

/** Whether an event is under way or over, and so has sets worth reading. */
export function begun(event: { state?: string | null; startAt?: number | null }, now: number) {
  return (
    event.state === "ACTIVE" ||
    event.state === "COMPLETED" ||
    (event.startAt ?? Infinity) * 1000 <= now
  );
}

/** What is followed of one event, kept by the backend under `sgg-watch:<event id>`. */
export interface Watch {
  /** The event's id at start.gg. */
  id: number;
  /** Between these moments, in milliseconds, the event is looked at between the daily runs. */
  from: number;
  until: number;
  /** "wait": not begun; "fill": Kiming has it from PandaScore; "make": Kiming has it from here. */
  mode: "wait" | "fill" | "make";
  rlcs: boolean;
  /** Kiming's events its sets were found in, in "fill". */
  keys?: string[];
  /** Entrants that are teams Kiming already has, by name: they play as those teams. */
  links?: Record<string, string>;
  done?: boolean;
}

export function readWatch(hash: string | undefined): Watch | undefined {
  try {
    const watch = JSON.parse(hash ?? "") as Watch;
    return typeof watch.id === "number" ? watch : undefined;
  } catch {
    return undefined;
  }
}
