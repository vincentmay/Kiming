import { ordinal } from "../format.ts";
import { countryOfFederation } from "./lichess.ts";
import type { Match, MatchStatus, Placement, Player, Stage, Tournament } from "../model.ts";
import { HOUR } from "../days.ts";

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
  /** The event's own mark, on Nadeo's public file host. */
  logoUrl?: string | null;
  /** "PLAYER" or "TEAM". */
  participantType?: string | null;
  description?: string | null;
  clubId?: number | null;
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

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11-28" as people write it: "28 Nov 2026". */
const spoken = (iso: string) =>
  iso.replace(
    /\b(\d{4})-(\d{2})-(\d{2})\b/,
    (_, y: string, m: string, d: string) => `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`,
  );

/**
 * "COTD 2026-11-28 #1" is "Cup of the Day, 28 Nov 2026": the evening's main cup needs no number;
 * the night and morning reruns keep theirs ("Cup of the Day, 28 Nov 2026 #2").
 */
function nameOf(type: CupType, cup: NadeoCup): string {
  const name = cup.competition.name.trim();
  const long = type === "cotd" ? "Cup of the Day" : "Cup of the Week";
  const expanded = name.replace(/^(COTD|COTW|Cup of the Day|Cup of the Week)\b\s*/i, `${long}, `);
  const named =
    expanded === name && !name.startsWith(long) ? `${long}, ${day(cup.startDate)}` : expanded;
  return spoken(named).replace(/\s+#1$/, "");
}

function shortOf(type: CupType, cup: NadeoCup): string {
  if (type === "cotw") return elite(cup) ? "Elite Cup" : "Cup of the Week";
  return cup.edition === 1 ? "Cup of the Day" : `Cup of the Day #${cup.edition}`;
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
        // Codes no longer in use answer to today's names too: "DD" is "Germany", before "DE".
        if (RETIRED.has(code)) continue;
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

/** Two-letter codes retired from ISO 3166-1, which the runtime still names. */
const RETIRED = new Set([
  "AN",
  "BU",
  "CS",
  "DD",
  "DY",
  "FX",
  "HV",
  "NH",
  "NT",
  "RH",
  "SU",
  "TP",
  "UK",
  "VD",
  "YD",
  "YU",
  "ZR",
]);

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
 * The country of a zone, by its code: "World|Europe|France|Île-de-France" is FR. The country
 * is the first part of the path, from the world down, that names one, so a region with a
 * country's name ("Georgia" in the United States) is not taken for it, and a path written
 * without "World" first still finds it. A zone that stops at a continent says none.
 */
export function zoneCountry(zone: string | null | undefined): string | undefined {
  for (const part of zone?.split("|") ?? []) {
    const code = countryNames().get(part.trim().toLowerCase());
    if (code) return code;
  }
  return undefined;
}

/** An address worth keeping as a picture: a web address, nothing else a field may hold. */
export function webAddress(text: string | null | undefined): string | undefined {
  const t = text?.trim();
  return t && /^https:\/\/\S+$/.test(t) ? t : undefined;
}

/**
 * How long a race is taken as still being raced past the end Nadeo planned for it, while its
 * results do not yet place everyone. A knockout of 64 runs over its planned end whenever a
 * round is replayed; a field called over by the clock alone kept a Cup of the Day of
 * 2026-11-29 with 59 of 64 placed. Past this, it is over with only the places known
 * (`fieldPlaces` in derive.ts says the rest are not confirmed).
 */
export const OVERRUN = 2 * HOUR;

/**
 * A match's state from the clock and what is known of it. A race (`placing`) is over when its
 * results place everyone, or once it is past its planned end by more than `OVERRUN`; a time
 * attack, whose times stand when its clock stops, is over at its end.
 */
export function stateAt(
  now: number,
  start: number,
  end: number,
  over: boolean,
  placing = false,
): MatchStatus {
  if (over) return "finished";
  if (now < start * 1000) return "scheduled";
  return now < end * 1000 + (placing ? OVERRUN : 0) ? "live" : "finished";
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
  const status = stateAt(now, Date.parse(stored.scheduledAt) / 1000, end, over, true);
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
    const status = stateAt(now, competition.startDate, competition.endDate, ko.over, true);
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
    ...(webAddress(competition.logoUrl) && { image: webAddress(competition.logoUrl) }),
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

// ---------------------------------------------------------------------------------------------
// The professional online events

/**
 * The online events the professionals race, which are competitions on Nadeo's Meet API like the
 * cups: the OverDrive League and its Major, TM Summit, the qualifiers of the Esports World Cup
 * and of the Esports Nations Cup. They are found by name in trackmania.io's list of the notable
 * competitions (`trackmania.io/api/competitions/0`), and read from Nadeo's own services.
 *
 * Kiming's tier for each: the main events A, their weekly league days and open qualifiers B,
 * the league's lower division C.
 */
export const PRO_EVENTS: { pattern: RegExp; tier: Tournament["tier"]; organizer: string }[] = [
  { pattern: /^overdrive\b.*\b(major|playoffs?)\b/i, tier: "A", organizer: "OverDrive" },
  { pattern: /^odl\b.*\b(div(ision)? ?2|promos?)\b/i, tier: "C", organizer: "OverDrive" },
  { pattern: /^(overdrive|odl)\b/i, tier: "B", organizer: "OverDrive" },
  { pattern: /^tm summit\b/i, tier: "A", organizer: "TM Summit" },
  { pattern: /^\[q\] ewc\b|\broad to ewc\b/i, tier: "B", organizer: "Esports World Cup" },
  { pattern: /^\[q\] enc\b/i, tier: "B", organizer: "Esports Nations Cup" },
  { pattern: /\b(tmwt|trackmania world tour)\b/i, tier: "A", organizer: "Nadeo" },
];

/** The professional event a competition's name is one of, if any. */
export function proEvent(name: string): (typeof PRO_EVENTS)[number] | undefined {
  const plain = plainName(name);
  return PRO_EVENTS.find((e) => e.pattern.test(plain));
}

/** One entry of trackmania.io's list of competitions: `competitionid` is the Meet API's id. */
export interface TmioCompetition {
  id: number;
  competitionid: number;
  clubid?: number;
  name: string;
  timestamp?: number;
}

/** One driver as trackmania.io gives them, with their zone from the town up to the world. */
export interface TmioPlayer {
  accountid?: string;
  displayname?: string;
  clubtag?: string;
  trophies?: { zone?: TmioZone };
  zone?: TmioZone;
}

export interface TmioZone {
  name: string;
  flag?: string;
  parent?: TmioZone;
}

/** A trackmania.io zone as Nadeo writes zones: "World|Europe|Germany|Berlin". */
export function tmioZonePath(zone: TmioZone | undefined): string | undefined {
  const names: string[] = [];
  for (let z = zone; z && names.length < 8; z = z.parent) names.unshift(z.name);
  return names.length ? names.join("|") : undefined;
}

/**
 * A driver's country from trackmania.io's zone: by its name where the runtime knows country
 * names, else by the three letters trackmania.io gives a country's zone ("GER"), which are
 * mostly the codes FIDE gives its federations.
 */
export function tmioCountry(zone: TmioZone | undefined): string | undefined {
  const named = zoneCountry(tmioZonePath(zone));
  if (named) return named;
  for (let z = zone; z; z = z.parent) {
    if (!z.flag || !/^[A-Z]{3}$/.test(z.flag) || z.flag === "WOR") continue;
    const code = countryOfFederation(z.flag);
    if (/^[A-Z]{2}$/.test(code)) return code;
  }
  return undefined;
}

/** What is read of one professional event. */
export interface ProRead {
  competition: NadeoCompetition;
  /** Its rounds, in any order. */
  rounds: NadeoRound[];
  /** Each round's matches, by round id. */
  matches: Record<string, NadeoRoundMatch[]>;
  /** The results of the matches read, by match id. */
  results: Record<string, NadeoMatchResults>;
  /** Drivers met in earlier reads, whose matches were not read again. */
  drivers?: string[];
  /** Display names by account id, where known. */
  names?: Record<string, string>;
  /** Countries by account id, where known from elsewhere (trackmania.io). */
  countries?: Record<string, string>;
}

/** The id Kiming gives a match of a professional event. */
export const proMatchId = (competitionId: number, matchId: number) =>
  `${cupId(competitionId)}-m${matchId}`;

const ACCOUNT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The first paragraph of a description, without Trackmania's styling codes. */
function firstParagraph(text: string | null | undefined): string {
  return plainName((text ?? "").split(/\n\s*\n/)[0] ?? "").slice(0, 280);
}

/**
 * One professional event in Kiming's model: a stage for each of its rounds, and a match for
 * each of a round's matches, its drivers in the order they finished. Nadeo does not say how a
 * round is raced, so no stage claims a race format; the description the organiser wrote is the
 * explainer. A team event's results name drivers too; who raced for which team is not kept.
 */
export function mapCompetition(read: ProRead, now: number): CupMapped {
  const { competition } = read;
  const id = cupId(competition.id);
  const pro = proEvent(competition.name);
  const checkedAt = new Date(now).toISOString().replace(/\.\d{3}Z$/, "Z");
  const zones = new Map<string, string>();
  const drivers = new Set<string>(read.drivers ?? []);
  const matches: Match[] = [];
  const rounds = [...read.rounds].sort((a, b) => a.position - b.position);
  const about = firstParagraph(competition.description);

  const stages: Stage[] = rounds.map((round) => {
    const listed = [...(read.matches[String(round.id)] ?? [])]
      .filter((m) => !m.deletedOn)
      .sort((a, b) => a.position - b.position);
    const ids: string[] = [];
    for (const m of listed) {
      const results = (read.results[String(m.id)]?.results ?? []).filter((r) =>
        ACCOUNT.test(r.participant),
      );
      for (const r of results) {
        drivers.add(r.participant);
        if (r.zone) zones.set(r.participant, r.zone);
      }
      const matchId = proMatchId(competition.id, m.id);
      ids.push(matchId);
      // A match not read on this look is left as the store has it.
      if (!read.results[String(m.id)]) continue;
      const order = [...results].sort(
        (a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.participant.localeCompare(b.participant),
      );
      if (!order.length) continue;
      const over = m.isCompleted && order.every((r) => typeof r.rank === "number");
      const status = stateAt(now, round.startDate, round.endDate, over, true);
      const ranked = order.filter((r) => typeof r.rank === "number");
      matches.push({
        id: matchId,
        tournamentId: id,
        stageId: `round-${round.id}`,
        roundId: `round-${round.id}`,
        scheduledAt: iso(round.startDate),
        bestOf: 1,
        status,
        sides: order.map((r) => ({ competitorId: driverId(r.participant) })),
        games: [{ label: plainName(m.name) || round.name, status }],
        ...(ranked.length && { ranking: ranked.map((_, i) => i) }),
      });
    }
    return {
      id: `round-${round.id}`,
      name: plainName(round.name) || `Round ${round.position + 1}`,
      format: "rounds",
      start: day(round.startDate),
      end: day(round.endDate),
      explainer: about,
      rounds: [
        {
          id: `round-${round.id}`,
          name: plainName(round.name) || `Round ${round.position + 1}`,
          short: `R${round.position + 1}`,
          matchIds: ids,
        },
      ],
    };
  });

  const players: Player[] = [...drivers].map((a) => ({
    kind: "player",
    id: driverId(a),
    discipline: "trackmania",
    handle: read.names?.[a]?.trim() || unnamed(a),
    country: zoneCountry(zones.get(a)) ?? read.countries?.[a] ?? "",
  }));

  const name = plainName(competition.name);
  const tournament: Tournament = {
    id,
    discipline: "trackmania",
    name,
    short: name.length > 24 ? name.slice(0, 24).trim() : name,
    tier: pro?.tier ?? "C",
    organizer: pro?.organizer ?? "",
    location: null,
    start: day(competition.startDate),
    end: day(Math.max(competition.startDate, competition.endDate)),
    participantIds: [...drivers].map(driverId),
    stages,
    provenance: {
      source: SOURCE,
      checkedAt,
      note: `Meet API, competition ${competition.id}; found through trackmania.io`,
    },
    ...(about && { blurb: about }),
    ...(webAddress(competition.logoUrl) && { image: webAddress(competition.logoUrl) }),
  };
  return { tournament, matches, players };
}

/**
 * One cup as Trackmania's rating reads it (RATINGS-V2.md §10.1): the qualifier's fastest with
 * their times, and where each finished in Division 1. Kept for every cup since 2020, a small
 * row each (`races` in the store), where the cup's own pages keep only the latest cups whole.
 */
export interface Race {
  /** The cup's id in Kiming (`cupId`). */
  key: string;
  type: CupType;
  edition: number;
  /** When Division 1 began, in milliseconds since 1970. */
  at: number;
  /** How many set a time in the qualifier. */
  entrants: number;
  /** The qualifier's fastest first, then any driver of Division 1 not among them. */
  field: RaceEntry[];
}

export interface RaceEntry {
  /** Nadeo's account id. */
  driver: string;
  /** The qualifier's time in milliseconds; -1 for none among the fastest kept. */
  time: number;
  /** The place in Division 1 (1 won); 0 raced but not placed; null not in Division 1. */
  place: number | null;
}

/** The record of a cup over, from its qualifier and its Division 1. */
export function raceOf(
  type: CupType,
  cup: NadeoCup,
  qualifier: NadeoLeaderboard | null | undefined,
  division: NadeoMatchResults | null | undefined,
): Race {
  const field: RaceEntry[] = [];
  const at = new Map<string, RaceEntry>();
  for (const r of [...(qualifier?.results ?? [])].sort((a, b) => a.rank - b.rank)) {
    if (at.has(r.player)) continue;
    const entry: RaceEntry = { driver: r.player, time: r.score > 0 ? r.score : -1, place: null };
    at.set(r.player, entry);
    field.push(entry);
  }
  for (const r of division?.results ?? []) {
    let entry = at.get(r.participant);
    if (!entry) {
      entry = { driver: r.participant, time: -1, place: null };
      at.set(r.participant, entry);
      field.push(entry);
    }
    entry.place = r.rank && r.rank > 0 ? r.rank : 0;
  }
  return {
    key: cupId(cup.competition.id),
    type,
    edition: cup.edition,
    at: cup.competition.startDate * 1000,
    entrants: Math.max(qualifier?.cardinal ?? 0, field.length),
    field,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** An account id in 22 characters (its 16 bytes in base64url); any other id as it is, after "!". */
function packDriver(id: string): string {
  if (!UUID.test(id)) return `!${id}`;
  const hex = id.replace(/-/g, "");
  let bytes = "";
  for (let i = 0; i < 32; i += 2) bytes += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
  return btoa(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unpackDriver(text: string): string {
  if (text.startsWith("!")) return text.slice(1);
  const bytes = atob(text.replace(/-/g, "+").replace(/_/g, "/").padEnd(24, "="));
  const hex = [...bytes].map((c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * A race's field as one short text, about 2 KB a cup: "driver:time:place" for each, comma
 * between, numbers in base 36; an empty place is not in Division 1.
 */
export function packField(field: RaceEntry[]): string {
  return field
    .map(
      (e) =>
        `${packDriver(e.driver)}:${e.time < 0 ? "" : e.time.toString(36)}:${e.place === null ? "" : e.place.toString(36)}`,
    )
    .join(",");
}

export function unpackField(text: string): RaceEntry[] {
  if (!text) return [];
  return text.split(",").map((part) => {
    const [driver = "", time = "", place = ""] = part.split(":");
    return {
      driver: unpackDriver(driver),
      time: time ? parseInt(time, 36) : -1,
      place: place ? parseInt(place, 36) : null,
    };
  });
}
