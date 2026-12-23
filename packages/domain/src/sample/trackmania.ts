import type { Match, Player, Tournament } from "../model.ts";
import {
  DIVISION,
  type NadeoCup,
  type NadeoLeaderboard,
  type NadeoMatchResults,
  driverId,
  mapCup,
} from "../sources/nadeo.ts";
import { SAMPLE_NOW, SAMPLE_PROVENANCE, addMinutes, cet, pick, rng, shuffle } from "./kit.ts";
import type { Rand } from "./kit.ts";

const p = (handle: string, country: string): Player => ({
  kind: "player",
  id: `tm-${handle.toLowerCase()}`,
  discipline: "trackmania",
  handle,
  country,
});

export const tmPlayers: Player[] = [
  p("Bren", "FR"),
  p("Gwen", "FR"),
  p("Massa", "DE"),
  p("Affi", "DE"),
  p("CarlJr", "CA"),
  p("Otaaaq", "FR"),
  p("Scrapie", "DE"),
  p("Mudda", "NL"),
  p("Pac", "FR"),
  p("Elconn", "FR"),
  p("Aurel", "FR"),
  p("Kappa", "PL"),
  p("Hylis", "FR"),
  p("Link", "BE"),
  p("Spam", "FR"),
  p("Wosile", "BE"),
];

const TRACKS = ["Glacier Run", "Copper Loop", "Paddock 7", "Sunken Pier", "Ridge Drift"];

/** Points for finishing a round first, second, third and fourth. */
export const CUP_POINTS = [10, 6, 4, 3];
export const CUP_LIMIT = 60;

/** Quarterfinal A so far: the finishing order of each round, by side index. */
const QF_A_ROUNDS = [
  [1, 0, 2, 3],
  [0, 1, 3, 2],
  [1, 2, 0, 3],
  [1, 0, 2, 3],
  [2, 1, 0, 3],
  [0, 1, 2, 3],
  [1, 0, 3, 2],
  [1, 2, 0, 3],
];

function cupScores(rounds: number[][], sides: number): number[] {
  const scores = Array.from({ length: sides }, () => 0);
  for (const order of rounds) order.forEach((side, place) => (scores[side]! += CUP_POINTS[place]!));
  return scores;
}

export function buildTrackmania() {
  const tid = "tm-cup-finals-2026";
  const ids = tmPlayers.map((x) => x.id);
  const matches: Match[] = [];
  const groups = [
    [0, 7, 8, 15],
    [3, 4, 11, 12],
    [1, 6, 9, 14],
    [2, 5, 10, 13],
  ];
  const qfStart = cet("2026-11-15", "19:30");
  const letters = ["A", "B", "C", "D"];
  groups.forEach((g, i) => {
    matches.push({
      id: `${tid}-qf-${letters[i]}`,
      tournamentId: tid,
      stageId: "cup",
      roundId: "cup-qf",
      scheduledAt: addMinutes(qfStart, i * 30),
      bestOf: 1,
      // Quarterfinal A is being raced right now; Mudda has reached the point limit.
      status: i === 0 ? "live" : "scheduled",
      sides: g.map((n) => ({ competitorId: ids[n]! })),
      games: [
        i === 0
          ? {
              label: TRACKS[i]!,
              status: "live",
              scores: cupScores(QF_A_ROUNDS, g.length),
              detail: `Round ${QF_A_ROUNDS.length + 1}`,
              cup: {
                limit: CUP_LIMIT,
                round: QF_A_ROUNDS.length + 1,
                finalists: [1],
                rounds: QF_A_ROUNDS,
              },
            }
          : { label: TRACKS[i]!, status: "scheduled" },
      ],
      next: { winner: `${tid}-sf-${i < 2 ? "A" : "B"}` },
      stream: { label: "Main stream", url: "#" },
    });
  });
  (["A", "B"] as const).forEach((l, i) => {
    const feeders = i === 0 ? ["A", "B"] : ["C", "D"];
    matches.push({
      id: `${tid}-sf-${l}`,
      tournamentId: tid,
      stageId: "cup",
      roundId: "cup-sf",
      scheduledAt: cet("2026-11-16", i === 0 ? "20:00" : "20:45"),
      bestOf: 1,
      status: "scheduled",
      sides: feeders.flatMap((f) => [
        { competitorId: null, placeholder: `Quarterfinal ${f} · 1st` },
        { competitorId: null, placeholder: `Quarterfinal ${f} · 2nd` },
      ]),
      games: [{ label: TRACKS[4 - i]!, status: "scheduled" }],
      next: { winner: `${tid}-final` },
      stream: { label: "Main stream", url: "#" },
    });
  });
  matches.push({
    id: `${tid}-final`,
    tournamentId: tid,
    stageId: "cup",
    roundId: "cup-final",
    scheduledAt: cet("2026-11-16", "21:30"),
    bestOf: 1,
    status: "scheduled",
    sides: ["A", "B"].flatMap((f) => [
      { competitorId: null, placeholder: `Semifinal ${f} · 1st` },
      { competitorId: null, placeholder: `Semifinal ${f} · 2nd` },
    ]),
    games: [{ label: "Final track", status: "scheduled" }],
    stream: { label: "Main stream", url: "#" },
  });

  const tournament: Tournament = {
    id: tid,
    discipline: "trackmania",
    name: "Trackmania Cup Finals 2026",
    short: "Cup Finals",
    tier: "S",
    organizer: "Sample Esports",
    location: { city: "Lyon", country: "FR", venue: "LDLC Arena" },
    start: "2026-11-15",
    end: "2026-11-16",
    prize: { amount: 100_000, currency: "EUR" },
    colors: { primary: "#2ef5a8", secondary: "#05110f" },
    participantIds: ids,
    provenance: SAMPLE_PROVENANCE,
    stages: [
      {
        id: "cup",
        name: "Cup knockout",
        format: "cup",
        start: "2026-11-15",
        end: "2026-11-16",
        explainer:
          "Four players race each match on the same track. Every round awards points by finishing position: 10, 6, 4 and 3. The first to win a round while holding 60 points or more wins the match; the top two of each match go through.",
        rules: { advancePerMatch: 2 },
        rounds: [
          {
            id: "cup-qf",
            name: "Quarterfinals",
            short: "QF",
            matchIds: letters.map((l) => `${tid}-qf-${l}`),
          },
          {
            id: "cup-sf",
            name: "Semifinals",
            short: "SF",
            matchIds: [`${tid}-sf-A`, `${tid}-sf-B`],
          },
          { id: "cup-final", name: "Final", short: "F", matchIds: [`${tid}-final`] },
        ],
      },
    ],
  };
  return { tournament, matches };
}

// ---------------------------------------------------------------------------------------------
// Cups of the Day, shaped the way Nadeo's Meet API answers and read by the real mapper
// (`sources/nadeo.ts`): one raced right now, one from the evening before. Sixteen of the drivers
// are the sample's own; the other forty-eight have no name, as on real data without Trackmania's
// OAuth API, and are called by the start of their account id.

const ZONES = [
  "World|Europe|France|Bretagne",
  "World|Europe|Germany|Bayern",
  "World|Europe|Netherlands",
  "World|Europe|Poland|Mazowieckie",
  "World|Europe|Finland",
  "World|Europe|Spain|Cataluña",
  "World|North America|Canada|Québec",
  "World|North America|United States|Texas",
  "World|Europe|Czechia",
  "World|Europe|Belgium|Liège",
  "World|Europe|United Kingdom|England",
  "World|Oceania|Australia",
  "World|South America|Brazil",
  "World|Europe|Norway",
  "World|Asia|Japan",
  "World|Europe|Sweden",
];

/** Where the sample's own drivers come from, as a zone. */
const HOME: Record<string, string> = {
  FR: "World|Europe|France|Île-de-France",
  DE: "World|Europe|Germany|Nordrhein-Westfalen",
  CA: "World|North America|Canada|Ontario",
  NL: "World|Europe|Netherlands",
  PL: "World|Europe|Poland",
  BE: "World|Europe|Belgium|Bruxelles",
};

/** Where in the qualifier the sample's own sixteen finish. */
const OWN_SLOTS = [0, 1, 2, 4, 5, 7, 9, 12, 15, 19, 24, 29, 35, 42, 50, 59];

function accountOf(r: Rand): string {
  const hex = Array.from({ length: 32 }, () => Math.floor(r() * 16).toString(16)).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20)}`;
}

/**
 * One Cup of the Day as the Meet API would hand it over, mapped. `out` drivers are already out of
 * Division 1, the slowest qualifiers likelier first; all of them once it is over.
 */
function cotd(opts: {
  seed: number;
  competition: number;
  date: string;
  out: number;
  track: string;
  entrants: number;
}) {
  const r = rng(opts.seed);
  const start = Date.parse(`${opts.date}T18:01:00Z`) / 1000;
  const cup: NadeoCup = {
    id: opts.competition - 9000,
    edition: 1,
    competition: {
      id: opts.competition,
      liveId: `LID-COMP-sample${opts.competition}`,
      name: `COTD ${opts.date} #1`,
      startDate: start + 930,
      endDate: start + 930 + 7200,
      nbPlayers: opts.entrants,
      partition: "crossplay",
    },
    challenge: {
      id: opts.competition + 100,
      name: `COTD ${opts.date} #1 - Challenge`,
      startDate: start,
      endDate: start + 900,
    },
    startDate: start,
    endDate: start + 930 + 7200,
  };
  // The sample's own drivers spread through the field, the best of them near the top.
  const own = shuffle(r, tmPlayers);
  const slots = new Map<number, Player>(own.map((p, i) => [OWN_SLOTS[i]!, p]));
  const accounts = Array.from({ length: DIVISION }, () => accountOf(r));
  const names: Record<string, string> = {};
  const kept = new Map<string, string>();
  let time = 41_200 + Math.floor(r() * 600);
  const qualifier: NadeoLeaderboard = {
    challengeId: cup.challenge.id,
    cardinal: opts.entrants,
    scoreUnit: "time",
    results: accounts.map((player, i) => {
      time += Math.floor(r() * 40) + (i < 8 ? 15 : 3);
      const mine = slots.get(i);
      if (mine) {
        names[player] = mine.handle;
        kept.set(player, mine.id);
      }
      return {
        player,
        rank: i + 1,
        score: time,
        points: time,
        zone: mine ? (HOME[mine.country] ?? "World") : pick(r, ZONES),
      };
    }),
  };
  // Knocked out from the slow end, with some luck either way.
  const order = accounts
    .map((a, i) => ({ a, roll: i + r() * 30 }))
    .sort((x, y) => y.roll - x.roll)
    .map((x) => x.a);
  const division: NadeoMatchResults = {
    matchLiveId: `LID-MTCH-sample${opts.competition}`,
    roundPosition: 0,
    scoreUnit: "point",
    results: order.map((participant, i) => ({
      participant,
      rank: i < opts.out ? DIVISION - i : null,
      score: null,
      zone: "World",
    })),
  };
  const mapped = mapCup(
    { type: "cotd", cup, qualifier, division, track: opts.track, names },
    Date.parse(SAMPLE_NOW),
  );
  // The sample's own drivers keep the ids they have in its other events.
  let text = JSON.stringify({ ...mapped, players: [] });
  for (const [account, id] of kept) text = text.split(driverId(account)).join(id);
  const out = JSON.parse(text) as { tournament: Tournament; matches: Match[] };
  out.tournament.provenance = SAMPLE_PROVENANCE;
  const players = mapped.players.filter((p) => !kept.has(p.id.replace(/^nadeo-/, "")));
  return { ...out, players };
}

/** Tonight's Cup of the Day, Division 1 under way; and last night's, over. */
export function buildCotd() {
  const now = cotd({
    seed: 1115,
    competition: 21_405,
    date: SAMPLE_NOW.slice(0, 10),
    out: 22,
    track: "Lunar Spillway",
    entrants: 3_412,
  });
  const before = cotd({
    seed: 1114,
    competition: 21_402,
    date: "2026-11-14",
    out: DIVISION,
    track: "Copper Switchback",
    entrants: 3_168,
  });
  return {
    tournaments: [now.tournament, before.tournament],
    matches: [...now.matches, ...before.matches],
    players: [...now.players, ...before.players],
  };
}
