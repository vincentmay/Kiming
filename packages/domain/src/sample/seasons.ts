import type { Match, Placement, Team, Tournament } from "../model.ts";
import { seasonById } from "../seasons/index.ts";
import type { Season } from "../seasons/types.ts";
import { SAMPLE_PROVENANCE, rng, scheduled, series } from "./kit.ts";
import { gameScore } from "./lol.ts";

/**
 * A season for the sample world: the LCK's 2026 season with its real rules and its real results
 * where it has them, moved along the calendar so that the sample's pinned day (15 November 2026)
 * falls late in Rounds 1–2. The table is then being played, with teams qualified, out and still
 * in the race, so that every state of the season's screens can be seen without a backend.
 *
 * The LCK Cup and First Stand keep the places they really ended in; Rounds 1–2 are invented, in
 * the sample's usual way: each team wins about as often as its strength says.
 */

const DAY = 86_400_000;
/** How far the sample's season is moved: twenty-six weeks, so that weekdays stay the same. */
export const SAMPLE_SHIFT = 182;

const later = (date: string) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + SAMPLE_SHIFT * DAY).toISOString().slice(0, 10);

/** A season moved along the calendar by the sample's shift. */
function shifted(season: Season): Season {
  return {
    ...season,
    steps: season.steps.map((step) => ({
      ...step,
      start: later(step.start),
      end: later(step.end),
    })),
  };
}

/** The sample's seasons: they stand in for the real ones of the same id on the sample world. */
export const SAMPLE_SEASONS: Season[] = ["lol-lck-2026", "lol-intl-2026"].map((id) =>
  shifted(seasonById(id)!),
);

const team = (
  id: string,
  name: string,
  short: string,
  primary: string,
  secondary: string,
): Team => ({
  kind: "team",
  id: `lol-${id}`,
  discipline: "lol",
  name,
  short,
  region: "LCK",
  country: "KR",
  colors: { primary, secondary },
});

/** The LCK's other seven teams; Gen.G, T1 and Hanwha Life are in the sample already. */
export const lckTeams: Team[] = [
  team("dk", "Dplus KIA", "DK", "#1cc8b3", "#0d1b1e"),
  team("kt", "KT Rolster", "KT", "#ff1a1a", "#1a0a0a"),
  team("bfx", "BNK FEARX", "BFX", "#f5c400", "#1a1606"),
  team("drx", "DRX", "DRX", "#5a8dee", "#0b1020"),
  team("ns", "Nongshim RedForce", "NS", "#e8352e", "#1c0c0b"),
  team("bro", "HANJIN BRION", "BRO", "#1f8a4c", "#0a1a10"),
  team("dns", "DN SOOPers", "DNS", "#7b5cff", "#120d24"),
];

/** The ten teams, the strongest first, by the sample's own reckoning. */
const ORDER = ["geng", "hle", "t1", "dk", "kt", "bfx", "bro", "ns", "drx", "dns"];
const STRENGTH = [0.8, 0.79, 0.77, 0.73, 0.7, 0.67, 0.64, 0.62, 0.6, 0.57];

const id = (key: string) => `lol-${key}`;

/** Places as bands: "3rd–4th" for several, one name each. */
function placed(list: [string, number, string[]][]): Placement[] {
  return list.map(([place, rank, keys]) => ({
    place,
    rank,
    competitorIds: keys.map(id),
  }));
}

function shell(
  key: string,
  name: string,
  start: string,
  end: string,
  mark: Tournament["season"],
  more: Partial<Tournament> = {},
): Tournament {
  return {
    id: `lol-sample-${key}`,
    discipline: "lol",
    name,
    short: name,
    tier: "S",
    organizer: "Riot Games",
    location: null,
    start,
    end,
    participantIds: [],
    stages: [],
    provenance: SAMPLE_PROVENANCE,
    season: mark,
    ...more,
  };
}

/** Every pairing of a double round robin, round by round: the circle method, twice. */
function doubleRoundRobin(ids: string[]): [string, string][][] {
  const n = ids.length;
  const rounds: [string, string][][] = [];
  const ring = [...ids];
  for (let r = 0; r < n - 1; r++) {
    const round: [string, string][] = [];
    for (let i = 0; i < n / 2; i++) round.push([ring[i]!, ring[n - 1 - i]!]);
    rounds.push(round);
    ring.splice(1, 0, ring.pop()!);
  }
  return [...rounds, ...rounds.map((round) => round.map(([a, b]): [string, string] => [b, a]))];
}

export function buildSeason(now: number): { tournaments: Tournament[]; matches: Match[] } {
  const r = rng(20260930);
  const strength = new Map(ORDER.map((key, i) => [id(key), STRENGTH[i]!]));
  const cup = shell(
    "lck-cup-2026",
    "LCK Cup 2026",
    later("2026-01-14"),
    later("2026-03-01"),
    {
      id: "lol-lck-2026",
      step: "cup",
    },
    {
      participantIds: ORDER.map(id),
      // As the Cup really ended (Leaguepedia, LCK/2026 Season/Cup).
      placements: placed([
        ["1st", 1, ["geng"]],
        ["2nd", 2, ["bfx"]],
        ["3rd", 3, ["dk"]],
        ["4th", 4, ["t1"]],
        ["5th", 5, ["dns"]],
        ["6th", 6, ["drx"]],
        ["7th", 7, ["ns"]],
        ["8th–9th", 8, ["bro", "kt"]],
        ["10th", 10, ["hle"]],
      ]),
    },
  );
  const firstStand = shell(
    "first-stand-2026",
    "First Stand 2026",
    later("2026-03-16"),
    later("2026-03-22"),
    { id: "lol-intl-2026", step: "first-stand" },
    {
      organizer: "Riot Games",
      location: { city: "São Paulo", country: "BR", venue: "Riot Games Arena" },
      participantIds: ["lol-geng", "lol-bfx", "lol-blg", "lol-g2"],
      // As First Stand really ended (Leaguepedia, 2026 First Stand), of the teams the sample has.
      placements: placed([
        ["1st", 1, ["blg"]],
        ["2nd", 2, ["g2"]],
        ["3rd–4th", 3, ["geng"]],
        ["5th–6th", 5, ["bfx"]],
      ]),
    },
  );

  // Rounds 1–2: eighteen rounds of five, one every three and a third days.
  const tid = "lol-sample-lck-rounds-1-2-2026";
  const start = Date.parse(`${later("2026-04-01")}T08:00:00Z`);
  const rounds = doubleRoundRobin(ORDER.map(id));
  const matches: Match[] = [];
  const stageRounds = rounds.map((pairs, round) => {
    const day = start + Math.floor((round * 60) / 18) * DAY;
    const ids = pairs.map(([a, b], i) => {
      const at = day + (i % 2) * 3 * 3_600_000 + Math.floor(i / 2) * DAY;
      const done = at + 3 * 3_600_000 < now;
      const mid = `${tid}-r${round + 1}-m${i + 1}`;
      const played = series(r, {
        bestOf: 3,
        strengths: [strength.get(a)!, strength.get(b)!],
        labels: () => ({ games: ["Game 1", "Game 2", "Game 3"] }),
        score: gameScore,
      });
      matches.push({
        id: mid,
        tournamentId: tid,
        stageId: "regular",
        roundId: `${tid}-r${round + 1}`,
        scheduledAt: new Date(at).toISOString().replace(".000", ""),
        bestOf: 3,
        status: done ? "finished" : "scheduled",
        sides: [{ competitorId: a }, { competitorId: b }],
        games: done ? played.games : scheduled(3, (n) => `Game ${n + 1}`),
        stream: { label: "LCK on YouTube", url: "#" },
      });
      return mid;
    });
    return {
      id: `${tid}-r${round + 1}`,
      name: `Week ${Math.floor(round / 2) + 1}, round ${round + 1}`,
      short: `R${round + 1}`,
      matchIds: ids,
    };
  });
  const rounds12 = shell(
    "lck-rounds-1-2-2026",
    "LCK Rounds 1-2 2026",
    later("2026-04-01"),
    later("2026-05-31"),
    { id: "lol-lck-2026", step: "rounds-1-2" },
    {
      location: { city: "Seoul", country: "KR", venue: "LoL Park" },
      participantIds: ORDER.map(id),
      stages: [
        {
          id: "regular",
          name: "Regular Season",
          format: "round-robin",
          start: later("2026-04-01"),
          end: later("2026-05-31"),
          explainer: "Ten teams meet each other twice, best of three.",
          rounds: stageRounds,
        },
      ],
    },
  );
  rounds12.id = tid;
  return { tournaments: [cup, firstStand, rounds12, ...worldCup()], matches };
}

/**
 * Two games of the Esports World Cup 2026 as they really ended (Wikipedia, the organiser's
 * pages), of the teams the sample has: for the World Cup's page and its clubs' table.
 */
function worldCup(): Tournament[] {
  const event = (
    discipline: Tournament["discipline"],
    key: string,
    name: string,
    start: string,
    end: string,
    places: [string, number, string[]][],
  ): Tournament => ({
    id: `${discipline === "cs2" ? "cs2" : "rl"}-sample-ewc-${key}`,
    discipline,
    name,
    short: "EWC",
    tier: "S",
    organizer: "Esports World Cup Foundation",
    location: { city: "Paris", country: "FR", venue: "Paris Expo Porte de Versailles" },
    start,
    end,
    participantIds: places.flatMap(([, , ids]) => ids),
    stages: [],
    provenance: SAMPLE_PROVENANCE,
    season: { id: "ewc-2026", step: key },
    placements: places.map(([place, rank, ids]) => ({ place, rank, competitorIds: ids })),
  });
  return [
    event(
      "rocket-league",
      "rocket-league",
      "Esports World Cup 2026: Rocket League",
      "2026-08-12",
      "2026-08-16",
      [
        ["1st", 1, ["rl-falcons"]],
        ["2nd", 2, ["rl-ssg"]],
        ["3rd", 3, ["rl-nip"]],
        ["4th", 4, ["rl-kc"]],
        ["5th–8th", 5, ["rl-gm", "rl-vitality", "rl-tm"]],
      ],
    ),
    {
      ...event("chess", "chess", "Esports World Cup 2026: Chess", "2026-08-11", "2026-08-15", [
        ["1st", 1, ["chess-carlsen"]],
        ["3rd", 3, ["chess-nakamura"]],
        ["4th", 4, ["chess-firouzja"]],
        ["5th–8th", 5, ["chess-abdusattorov"]],
      ]),
      id: "chess-sample-ewc-chess",
    },
    event("cs2", "cs2", "Esports World Cup 2026: Counter-Strike 2", "2026-08-12", "2026-08-23", [
      ["1st", 1, ["cs2-spirit"]],
      ["4th", 4, ["cs2-furia"]],
      ["5th–8th", 5, ["cs2-vitality", "cs2-falcons", "cs2-mouz", "cs2-g2"]],
    ]),
  ];
}
