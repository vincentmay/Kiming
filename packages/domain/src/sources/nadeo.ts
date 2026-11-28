import { ordinal } from "../format.ts";
import type { Match, MatchStatus, Placement, Player, Stage, Tournament } from "../model.ts";

/**
 * Trackmania's official in-game cups, from Nadeo's own web services (the Meet API, documented by
 * the community at webservices.openplanet.dev).
 *
 * A cup of this kind is one class of event, whatever it is called: Cup of the Day three times a
 * day, Cup of the Week, and the Elite Cup, which is the Cup of the Week on its hardest tracks.
 * Everyone who takes part sets a time on one track in a short window (the qualifier, a
 * "challenge" in Nadeo's words); the fastest 64 race Division 1, the next 64 Division 2, and so
 * on. A division is a knockout: rounds on the same track, the slowest knocked out after each,
 * until one is left.
 *
 * Kiming keeps the qualifier's 64 fastest and Division 1, which is where the best drivers race.
 * The other divisions are left out: dozens a cup, three cups a day.
 *
 * Nadeo names nobody: a driver is an account id and a zone ("World|Europe|France|…"). Display
 * names come only from Trackmania's separate OAuth API; where none is at hand a driver is
 * called by the start of their account id.
 */

export type CupType = "cotd" | "cotw";

export interface NadeoCompetition {
  id: number;
  liveId: string;
  name: string;
  /** Seconds since 1970, as everywhere in the Meet API. */
  startDate: number;
  endDate: number;
  nbPlayers?: number | null;
  /** "crossplay" for the cup everyone plays; platform-only copies have their own. */
  partition?: string | null;
  deletedOn?: number | null;
}

export interface NadeoChallenge {
  id: number;
  name: string;
  startDate: number;
  endDate: number;
}

/** One cup of `/api/cups-of-the-day?type=…`, or `/api/cup-of-the-day/current`. */
export interface NadeoCup {
  id: number;
  edition: number;
  competition: NadeoCompetition;
  challenge: NadeoChallenge;
  startDate: number;
  endDate: number;
  deletedOn?: number | null;
}

/** One of `/api/competitions/{id}/rounds`. */
export interface NadeoRound {
  id: number;
  position: number;
  name: string;
  startDate: number;
  endDate: number;
  status?: string | null;
  nbMatches?: number;
  qualifierChallengeId?: number | null;
}

/** One of `/api/rounds/{id}/matches`: a division, by its position (0 is Division 1). */
export interface NadeoRoundMatch {
  id: number;
  name: string;
  clubMatchLiveId: string;
  position: number;
  isCompleted: boolean;
  deletedOn?: number | null;
}

/** `/api/matches/{id}/results`. A rank is null while the driver has not finished. */
export interface NadeoMatchResults {
  matchLiveId: string;
  roundPosition?: number;
  results: {
    participant: string;
    rank: number | null;
    score: number | null;
    zone?: string | null;
  }[];
  scoreUnit?: string;
}

/** `/api/challenges/{id}/leaderboard`: the qualifier, fastest first; `score` in milliseconds. */
export interface NadeoLeaderboard {
  challengeId: number;
  /** How many set a time. */
  cardinal: number;
  scoreUnit?: string;
  results: { player: string; rank: number; score: number; points?: number; zone?: string | null }[];
}

/** What is known of one cup, read from the Meet API. */
export interface CupRead {
  type: CupType;
  cup: NadeoCup;
  /** The qualifier's fastest, as many as Division 1 takes. */
  qualifier?: NadeoLeaderboard;
  /** Division 1's results. */
  division?: NadeoMatchResults;
  /** The name of the track, where known. */
  track?: string;
  /** Display names by account id, where known. */
  names?: Record<string, string>;
}

export interface CupMapped {
  tournament: Tournament;
  matches: Match[];
  players: Player[];
}

/** How many race in a division. */
export const DIVISION = 64;

export const SOURCE = "Nadeo";

const iso = (seconds: number) => new Date(seconds * 1000).toISOString().replace(".000", "");
const day = (seconds: number) => iso(seconds).slice(0, 10);

/** The id Kiming gives a cup, and its two matches. */
export const cupId = (competitionId: number) => `nadeo-${competitionId}`;
export const qualifierId = (competitionId: number) => `${cupId(competitionId)}-q`;
export const divisionId = (competitionId: number) => `${cupId(competitionId)}-d1`;

/** The competition a match id of this source belongs to. */
export function competitionOf(matchId: string): number | undefined {
  const m = /^nadeo-(\d+)-(?:q|d1)$/.exec(matchId);
  return m ? Number(m[1]) : undefined;
}

/** A driver's id in Kiming. */
export const driverId = (accountId: string) => `nadeo-${accountId}`;

/** What a driver is called where no name is known: the start of their account id. */
export function unnamed(accountId: string): string {
  return `Driver ${accountId.replace(/-/g, "").slice(0, 6)}`;
}

/** Whether a handle is only the stand-in for a name not known. */
export const isUnnamed = (handle: string) => /^Driver [0-9a-f]{6}$/.test(handle);

/** The cups everyone plays: platform-only copies and deleted cups are left out. */
export function crossplay(cups: NadeoCup[]): NadeoCup[] {
  return cups.filter(
    (c) =>
      !c.deletedOn &&
      !c.competition.deletedOn &&
      (!c.competition.partition || c.competition.partition === "crossplay"),
  );
}

/** Whether a Cup of the Week counts for the Elite Cup, as its name says. */
export function elite(cup: NadeoCup): boolean {
  return /\b(elite|black)\b/i.test(cup.competition.name);
}

/**
 * How high a cup stands. The Elite Cup (qualifying for the year's big events) is A; the weekly
 * cup and the evening Cup of the Day, where the best race, are B. The other two Cups of the Day
 * are the same track again at night and in the morning in Europe: tier C, kept in the store
 * and read by the pages that show them.
 */
export function tierOf(type: CupType, cup: NadeoCup): Tournament["tier"] {
  if (type === "cotw") return elite(cup) ? "A" : "B";
  return cup.edition === 1 ? "B" : "C";
}

/** "COTD 2026-11-28 #1" is "Cup of the Day 2026-11-28 #1". */
function nameOf(type: CupType, cup: NadeoCup): string {
  const name = cup.competition.name.trim();
  const long = type === "cotd" ? "Cup of the Day" : "Cup of the Week";
  const expanded = name.replace(/^(COTD|COTW|Cup of the Day|Cup of the Week)\b/i, long);
  return expanded === name && !name.startsWith(long) ? `${long} ${day(cup.startDate)}` : expanded;
}

function shortOf(type: CupType, cup: NadeoCup): string {
  if (type === "cotw") return elite(cup) ? "Elite Cup" : "COTW";
  return `COTD #${cup.edition}`;
}

let names: Map<string, string> | undefined;

/** English country names by ISO 3166-1 alpha-2 code, turned round. */
function countryNames(): Map<string, string> {
  if (names) return names;
  names = new Map();
  try {
    const display = new Intl.DisplayNames(["en"], { type: "region" });
    for (let a = 65; a <= 90; a++)
      for (let b = 65; b <= 90; b++) {
        const code = String.fromCharCode(a, b);
        const name = display.of(code);
        if (name && name !== code && !names.has(name.toLowerCase()))
          names.set(name.toLowerCase(), code);
      }
  } catch {
    // A runtime without the names: the few written out below still work.
  }
  for (const [name, code] of Object.entries(ALIASES)) names.set(name, code);
  return names;
}

/** Zone names Nadeo writes otherwise than the standard English names. */
const ALIASES: Record<string, string> = {
  "united kingdom": "GB",
  "great britain": "GB",
  england: "GB",
  scotland: "GB",
  wales: "GB",
  "northern ireland": "GB",
  "united states": "US",
  usa: "US",
  russia: "RU",
  "south korea": "KR",
  korea: "KR",
  czechia: "CZ",
  "czech republic": "CZ",
  turkey: "TR",
  türkiye: "TR",
  taiwan: "TW",
  "hong kong": "HK",
  "ivory coast": "CI",
  kosovo: "XK",
  netherlands: "NL",
  "the netherlands": "NL",
  macedonia: "MK",
  "north macedonia": "MK",
  vietnam: "VN",
  iran: "IR",
  syria: "SY",
  moldova: "MD",
  bolivia: "BO",
  venezuela: "VE",
  laos: "LA",
  palestine: "PS",
};

/**
 * The country of a zone, by its code: "World|Europe|France|Île-de-France" is FR. The third
 * part of a zone is its country; a zone that stops at a continent says none.
 */
export function zoneCountry(zone: string | null | undefined): string | undefined {
  const part = zone?.split("|")[2]?.trim().toLowerCase();
  return part ? countryNames().get(part) : undefined;
}

/** A match's state from the clock and what is known of it. */
function stateAt(now: number, start: number, end: number, over: boolean): MatchStatus {
  if (over) return "finished";
  if (now < start * 1000) return "scheduled";
  return now < end * 1000 ? "live" : "finished";
}

/**
 * Division 1 as Kiming draws it: the drivers in the order they qualified, and the order they
 * finished in. While the knockout is raced only those out are in that order, the best of them
 * first; who is not in it is still racing.
 */
function knockout(
  seeds: string[],
  results: NadeoMatchResults["results"],
): { order: string[]; ranking: number[]; over: boolean } {
  const known = new Set(seeds);
  // Drivers the qualifier read does not have (it is read once): after the others, by place.
  const rest = results
    .filter((r) => !known.has(r.participant))
    .sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.participant.localeCompare(b.participant))
    .map((r) => r.participant);
  const inResults = new Set(results.map((r) => r.participant));
  const order = [...seeds.filter((id) => !results.length || inResults.has(id)), ...rest];
  const rank = new Map(results.map((r) => [r.participant, r.rank]));
  const ranked = order
    .map((id, index) => ({ index, rank: rank.get(id) }))
    .filter((x): x is { index: number; rank: number } => typeof x.rank === "number")
    .sort((a, b) => a.rank - b.rank)
    .map((x) => x.index);
  const over = order.length > 0 && ranked.length === order.length;
  return { order, ranking: ranked, over };
}

/** The ranking of Division 1 kept in the store brought up to date with fresh results. */
export function updateKnockout(
  stored: Match,
  division: NadeoMatchResults,
  now: number,
  end: number,
): Match {
  const accounts = stored.sides.map((s) => s.competitorId?.replace(/^nadeo-/, "") ?? "");
  const { order, ranking, over } = knockout(accounts, division.results);
  // A driver who was not there when the match was first written waits for the next full read.
  if (order.length !== accounts.length || order.some((id, i) => id !== accounts[i])) return stored;
  const status = stateAt(now, Date.parse(stored.scheduledAt) / 1000, end, over);
  return {
    ...stored,
    status,
    ranking: ranking.length ? ranking : undefined,
    games: stored.games.map((g) => ({ ...g, status })),
  };
}

const count = new Intl.NumberFormat("en");

/** One cup in Kiming's model: the event, its two matches and its drivers. */
export function mapCup(read: CupRead, now: number): CupMapped {
  const { type, cup } = read;
  const competition = cup.competition;
  const id = cupId(competition.id);
  const track = read.track?.trim() || (type === "cotd" ? "Track of the day" : "Track of the week");
  const checkedAt = new Date(now).toISOString().replace(/\.\d{3}Z$/, "Z");

  const zones = new Map<string, string>();
  for (const r of read.division?.results ?? []) if (r.zone) zones.set(r.participant, r.zone);
  // The qualifier's zones go as deep as the region; a division's often only say "World".
  for (const r of read.qualifier?.results ?? []) if (r.zone) zones.set(r.player, r.zone);

  const fastest = [...(read.qualifier?.results ?? [])]
    .sort((a, b) => a.rank - b.rank)
    .slice(0, DIVISION);
  const seeds = fastest.map((r) => r.player);
  const ko = knockout(seeds, read.division?.results ?? []);

  const matches: Match[] = [];
  const stages: Stage[] = [];
  const minutes = Math.round((cup.challenge.endDate - cup.challenge.startDate) / 60);
  const entrants = read.qualifier?.cardinal ?? competition.nbPlayers ?? 0;

  if (fastest.length) {
    const status = stateAt(now, cup.challenge.startDate, cup.challenge.endDate, false);
    matches.push({
      id: qualifierId(competition.id),
      tournamentId: id,
      stageId: "qualifier",
      roundId: "qualifier",
      scheduledAt: iso(cup.challenge.startDate),
      bestOf: 1,
      status,
      sides: seeds.map((a) => ({ competitorId: driverId(a) })),
      games: [{ label: track, status, times: fastest.map((r) => (r.score > 0 ? r.score : -1)) }],
      ranking: seeds.map((_, i) => i),
    });
    stages.push({
      id: "qualifier",
      name: "Qualifier",
      format: "cup",
      start: day(cup.challenge.startDate),
      end: day(cup.challenge.endDate),
      explainer: `${entrants ? `${count.format(entrants)} drivers` : "Every driver"} set their best time on the track${minutes > 0 ? ` in ${minutes} minutes` : ""}. The ${DIVISION} fastest race Division 1, the next ${DIVISION} Division 2, and so on.`,
      rules: { advancePerMatch: DIVISION, race: "time-attack" },
      rounds: [
        {
          id: "qualifier",
          name: "Qualifier",
          short: "Q",
          matchIds: [qualifierId(competition.id)],
        },
      ],
    });
  }

  if (ko.order.length) {
    const status = stateAt(now, competition.startDate, competition.endDate, ko.over);
    matches.push({
      id: divisionId(competition.id),
      tournamentId: id,
      stageId: "division-1",
      roundId: "division-1",
      scheduledAt: iso(competition.startDate),
      bestOf: 1,
      status,
      sides: ko.order.map((a) => ({ competitorId: driverId(a) })),
      games: [{ label: track, status }],
      ...(ko.ranking.length && { ranking: ko.ranking }),
    });
    stages.push({
      id: "division-1",
      name: "Division 1",
      format: "cup",
      start: day(competition.startDate),
      end: day(competition.endDate),
      explainer: `The ${ko.order.length} fastest of the qualifier race rounds on the same track. After each round the slowest are knocked out, until one is left.`,
      rules: { advancePerMatch: 1, race: "knockout" },
      rounds: [
        {
          id: "division-1",
          name: "Division 1",
          short: "D1",
          matchIds: [divisionId(competition.id)],
        },
      ],
    });
  }

  const accounts = [...new Set([...seeds, ...ko.order])];
  const players: Player[] = accounts.map((a) => ({
    kind: "player",
    id: driverId(a),
    discipline: "trackmania",
    handle: read.names?.[a]?.trim() || unnamed(a),
    country: zoneCountry(zones.get(a)) ?? "",
  }));

  const placements: Placement[] | undefined = ko.over
    ? ko.ranking.slice(0, 3).map((index, place) => ({
        place: ordinal(place + 1),
        rank: place + 1,
        competitorIds: [driverId(ko.order[index]!)],
      }))
    : undefined;

  const tournament: Tournament = {
    id,
    discipline: "trackmania",
    name: nameOf(type, cup),
    short: shortOf(type, cup),
    tier: tierOf(type, cup),
    organizer: "Nadeo",
    location: null,
    start: day(cup.challenge.startDate),
    end: day(Math.max(cup.endDate, competition.endDate)),
    participantIds: accounts.map(driverId),
    stages,
    provenance: {
      source: SOURCE,
      checkedAt,
      note: `Meet API, competition ${competition.id}; Division 1 only`,
    },
    blurb:
      type === "cotd"
        ? "The daily in-game cup: a qualifier, then Division 1, the 64 fastest in a knockout."
        : elite(cup)
          ? "The weekly in-game cup on a hard track, counted for the Elite Cup."
          : "The weekly in-game cup: a qualifier, then Division 1 in a knockout.",
    ...(placements && { placements }),
  };
  return { tournament, matches, players };
}

/**
 * A name without the codes Trackmania writes colours and styles with: "$o$f80Lunar" is
 * "Lunar", and "$$" is a dollar sign.
 */
export function plainName(name: string): string {
  return name
    .split("$$")
    .map((part) =>
      part.replace(/\$([0-9a-f]{1,3}|[lhp](\[[^\]]*\])?|[ionmwsztg<>])/gi, "").replace(/\$/g, ""),
    )
    .join("$")
    .replace(/\s+/g, " ")
    .trim();
}
