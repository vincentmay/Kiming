import type {
  Champion,
  DisciplineId,
  GameResult,
  Match,
  PlayerLine,
  Stint,
  Team,
  Tournament,
} from "../model.ts";
import { SAMPLE_PROVENANCE, cet, rng, shuffle, type Rand } from "./kit.ts";

/**
 * Valorant, Dota 2 and Rainbow Six Siege in the sample (added 2026-11-30): an eight-team playoff
 * each, with matches over, one under way or about to begin, and some still to come. As on real
 * data, PandaScore's free plan gives who won each map and nothing of what happened in it; the
 * Dota 2 games that are over also carry what OpenDota gives (`opendota.ts`): the draft, every
 * player's line, the kills and the length.
 */

const team = (
  game: DisciplineId,
  prefix: string,
  id: string,
  name: string,
  short: string,
  region: string,
  country: string,
  primary: string,
  secondary: string,
  orgId?: string,
): Team => ({
  kind: "team",
  id: `${prefix}-${id}`,
  discipline: game,
  orgId,
  name,
  short,
  region,
  country,
  colors: { primary, secondary },
});

const val = (...a: [string, string, string, string, string, string, string, string?]) =>
  team("valorant", "val", ...a);
const dota = (...a: [string, string, string, string, string, string, string, string?]) =>
  team("dota2", "dota2", ...a);
const r6 = (...a: [string, string, string, string, string, string, string, string?]) =>
  team("r6siege", "r6", ...a);

export const valTeams: Team[] = [
  val("fnatic", "Fnatic", "FNC", "EMEA", "GB", "#ff5900", "#111111"),
  val("heretics", "Team Heretics", "TH", "EMEA", "ES", "#f2c230", "#121212"),
  val("prx", "Paper Rex", "PRX", "Pacific", "SG", "#d6336c", "#140a10"),
  val("sen", "Sentinels", "SEN", "Americas", "US", "#e4002b", "#0f0f0f"),
  val("g2", "G2 Esports", "G2", "Americas", "US", "#f03e3e", "#111111", "g2"),
  val("edg", "EDward Gaming", "EDG", "China", "CN", "#d9d9d9", "#141414"),
  val("liquid", "Team Liquid", "TL", "EMEA", "NL", "#3fa7ff", "#0a1526"),
  val("nrg", "NRG", "NRG", "Americas", "US", "#ff5c00", "#121212"),
];

export const dotaTeams: Team[] = [
  dota("spirit", "Team Spirit", "TS", "Eastern Europe", "RU", "#e8e8e8", "#101010"),
  dota("falcons", "Team Falcons", "FLC", "MENA", "SA", "#00c26e", "#0b1a12", "falcons"),
  dota("tundra", "Tundra Esports", "TUN", "Western Europe", "GB", "#59d8a1", "#0b1612"),
  dota("gg", "Gaimin Gladiators", "GG", "Western Europe", "DK", "#ffb000", "#141008"),
  dota("liquid", "Team Liquid", "TL", "Western Europe", "NL", "#3fa7ff", "#0a1526"),
  dota("betboom", "BetBoom Team", "BB", "Eastern Europe", "RU", "#ff3b3b", "#140808"),
  dota("xg", "Xtreme Gaming", "XG", "China", "CN", "#c084fc", "#120a1a"),
  dota("parivision", "PARIVISION", "PARI", "Eastern Europe", "RU", "#b3ff2e", "#0e1406"),
];

export const r6Teams: Team[] = [
  r6("bds", "Team BDS", "BDS", "Europe", "CH", "#ff3c7d", "#140a0f"),
  r6("faze", "FaZe Clan", "FAZE", "South America", "BR", "#e43d30", "#101010"),
  r6("w7m", "w7m esports", "W7M", "South America", "BR", "#ff7a1a", "#140c06"),
  r6("secret", "Team Secret", "SCRT", "Europe", "GB", "#d9d9d9", "#101010"),
  r6("g2", "G2 Esports", "G2", "Europe", "DE", "#f03e3e", "#111111", "g2"),
  r6("furia", "FURIA", "FUR", "South America", "BR", "#e9e3d3", "#101010", "furia"),
  r6("ssg", "Spacestation", "SSG", "North America", "US", "#ffd23f", "#141414"),
  r6("wildcard", "Wildcard", "WC", "North America", "US", "#7cf06a", "#101410"),
];

/** Heroes as OpenDota names them, and the name each picture is filed under on Valve's servers. */
const HEROES: Champion[] = [
  ["Anti-Mage", "antimage"],
  ["Axe", "axe"],
  ["Crystal Maiden", "crystal_maiden"],
  ["Earthshaker", "earthshaker"],
  ["Juggernaut", "juggernaut"],
  ["Mirana", "mirana"],
  ["Morphling", "morphling"],
  ["Shadow Fiend", "nevermore"],
  ["Puck", "puck"],
  ["Pudge", "pudge"],
  ["Razor", "razor"],
  ["Sand King", "sand_king"],
  ["Storm Spirit", "storm_spirit"],
  ["Sven", "sven"],
  ["Tiny", "tiny"],
  ["Vengeful Spirit", "vengefulspirit"],
  ["Windranger", "windrunner"],
  ["Zeus", "zuus"],
  ["Kunkka", "kunkka"],
  ["Lina", "lina"],
  ["Lion", "lion"],
  ["Shadow Shaman", "shadow_shaman"],
  ["Tidehunter", "tidehunter"],
  ["Witch Doctor", "witch_doctor"],
  ["Luna", "luna"],
  ["Dark Seer", "dark_seer"],
  ["Faceless Void", "faceless_void"],
  ["Ember Spirit", "ember_spirit"],
  ["Mars", "mars"],
  ["Primal Beast", "primal_beast"],
  ["Marci", "marci"],
  ["Hoodwink", "hoodwink"],
  ["Snapfire", "snapfire"],
  ["Void Spirit", "void_spirit"],
  ["Monkey King", "monkey_king"],
  ["Pangolier", "pangolier"],
].map(([name, key]) => ({ name: name!, key }));

/** A finished Dota 2 game as OpenDota gives it: draft, lines, kills and length. */
function dotaGame(
  r: Rand,
  label: string,
  winner: number,
  rosters: { id: string; handle: string }[][],
): GameResult {
  const heroes = shuffle(r, HEROES);
  const picks = [heroes.slice(0, 5), heroes.slice(5, 10)];
  const bans = [heroes.slice(10, 17), heroes.slice(17, 24)];
  const clock = 1500 + Math.floor(r() * 2400);
  const lines: PlayerLine[] = [0, 1].flatMap((side) =>
    picks[side]!.map((hero, i): PlayerLine => {
      const who = rosters[side]?.[i];
      const won = side === winner;
      const core = i < 3;
      const kills = Math.floor(r() * (core ? 12 : 5)) + (won ? 2 : 0);
      return {
        playerId: who?.id ?? "",
        handle: who?.handle,
        side,
        kills,
        deaths: Math.floor(r() * 8) + (won ? 0 : 3),
        assists: Math.floor(r() * 18) + (won ? 4 : 0),
        champion: hero.name,
        gold: Math.round(
          (core ? 14_000 : 6_000) + r() * (core ? 22_000 : 9_000) + (won ? 4_000 : 0),
        ),
        cs: Math.floor((core ? 220 : 40) + r() * (core ? 500 : 90)),
        damage: Math.floor((core ? 18_000 : 7_000) + r() * 30_000),
      };
    }),
  );
  const scores = [0, 1].map((side) =>
    lines.filter((l) => l.side === side).reduce((sum, l) => sum + l.kills, 0),
  );
  const firstSide = r() < 0.5 ? 0 : 1;
  return {
    label,
    status: "finished",
    winner,
    firstSide,
    scores,
    clock,
    draft: { picks, bans },
    lines,
    ref: String(9_100_000_000 + Math.floor(r() * 9_000_000)),
  };
}

interface Plan {
  game: DisciplineId;
  id: string;
  name: string;
  short: string;
  unit: string;
  teams: Team[];
  /** The quarterfinals' pairs by team index, and each one's maps by winner (0 or 1). */
  quarters: [number, number, number[], string][];
  semis: { maps: number[] | "live" | "scheduled"; at: string }[];
  final: string;
  prize: number;
  location: Tournament["location"];
  stages: { start: string; end: string };
  blurb: string;
  /** Detail for the games that are over (Dota 2 only). */
  detail?: (r: Rand, label: string, winner: number, sides: [string, string]) => GameResult;
}

function build(plan: Plan): { tournament: Tournament; matches: Match[] } {
  const r = rng(plan.id.split("").reduce((sum, ch) => sum + ch.charCodeAt(0), 20261130));
  const tid = plan.id;
  const id = (round: string, n: number) => `${tid}-${round}${n}`;
  const games = (
    maps: number[],
    bestOf: number,
    sides: [string, string],
    live = false,
  ): GameResult[] => {
    const out: GameResult[] = maps.map((w, i) => {
      const label = `${plan.unit} ${i + 1}`;
      return plan.detail
        ? plan.detail(r, label, w, sides)
        : { label, status: "finished", winner: w };
    });
    if (live) out.push({ label: `${plan.unit} ${out.length + 1}`, status: "live" });
    while (out.length < bestOf && (live || !maps.length))
      out.push({ label: `${plan.unit} ${out.length + 1}`, status: "scheduled" });
    return out;
  };
  const winnerOf = (maps: number[]) =>
    maps.filter((w) => w === 0).length > maps.length / 2 ? 0 : 1;
  const matches: Match[] = [];
  const through: (string | null)[] = [];
  plan.quarters.forEach(([a, b, maps, at], i) => {
    const sides: [string, string] = [plan.teams[a]!.id, plan.teams[b]!.id];
    matches.push({
      id: id("qf", i + 1),
      tournamentId: tid,
      stageId: "playoffs",
      roundId: "po-qf",
      scheduledAt: at,
      bestOf: 3,
      status: "finished",
      sides: sides.map((competitorId) => ({ competitorId })),
      games: games(maps, 3, sides),
      next: { winner: id("sf", Math.floor(i / 2) + 1) },
      stream: { label: "Stream", url: "#" },
    });
    through.push(sides[winnerOf(maps)]!);
  });
  plan.semis.forEach((semi, i) => {
    const sides: [string, string] = [through[2 * i]!, through[2 * i + 1]!];
    const over = Array.isArray(semi.maps);
    const maps = over ? (semi.maps as number[]) : semi.maps === "live" ? [0] : [];
    matches.push({
      id: id("sf", i + 1),
      tournamentId: tid,
      stageId: "playoffs",
      roundId: "po-sf",
      scheduledAt: semi.at,
      bestOf: 3,
      status: over ? "finished" : semi.maps === "live" ? "live" : "scheduled",
      sides: sides.map((competitorId) => ({ competitorId })),
      games:
        semi.maps === "live"
          ? [
              // A map under way says nothing of itself on the free plan: only that it is on.
              plan.detail
                ? plan.detail(r, `${plan.unit} 1`, 0, sides)
                : { label: `${plan.unit} 1`, status: "finished", winner: 0 },
              { label: `${plan.unit} 2`, status: "live" },
              { label: `${plan.unit} 3`, status: "scheduled" },
            ]
          : games(maps, 3, sides),
      next: { winner: id("f", 1) },
      stream: { label: "Stream", url: "#" },
    });
  });
  const finalists = plan.semis.map((s, i) => {
    if (!Array.isArray(s.maps)) return null;
    const m = matches.find((x) => x.id === id("sf", i + 1))!;
    return m.sides[winnerOf(s.maps)]!.competitorId;
  });
  matches.push({
    id: id("f", 1),
    tournamentId: tid,
    stageId: "playoffs",
    roundId: "po-final",
    scheduledAt: plan.final,
    bestOf: 5,
    status: "scheduled",
    sides: finalists.map((competitorId, i) =>
      competitorId
        ? { competitorId }
        : { competitorId: null, placeholder: `Winner of Semifinal ${i + 1}` },
    ),
    games: Array.from({ length: 5 }, (_, i) => ({
      label: `${plan.unit} ${i + 1}`,
      status: "scheduled" as const,
    })),
    stream: { label: "Stream", url: "#" },
  });
  // A match whose games carry OpenDota's record names it, as the backend does (`opendota.ts`).
  for (const m of matches) if (m.games.some((g) => g.lines)) m.also = ["OpenDota"];
  const tournament: Tournament = {
    id: tid,
    discipline: plan.game,
    name: plan.name,
    short: plan.short,
    tier: "S",
    organizer: "Sample Esports",
    location: plan.location,
    start: plan.stages.start,
    end: plan.stages.end,
    prize: { amount: plan.prize, currency: "USD" },
    participantIds: plan.teams.map((t) => t.id),
    provenance: SAMPLE_PROVENANCE,
    blurb: plan.blurb,
    placements: [
      { place: "1st", rank: 1, prize: plan.prize / 2, competitorIds: [] },
      { place: "2nd", rank: 2, prize: plan.prize / 4, competitorIds: [] },
      { place: "3rd–4th", rank: 3, prize: plan.prize / 16, competitorIds: [] },
      {
        place: "5th–8th",
        rank: 5,
        prize: plan.prize / 32,
        competitorIds: plan.quarters.map(([a, b, maps]) => plan.teams[winnerOf(maps) ? a : b]!.id),
      },
    ],
    stages: [
      {
        id: "playoffs",
        name: "Playoffs",
        format: "single-elim",
        start: plan.stages.start,
        end: plan.stages.end,
        explainer:
          "Eight teams, single elimination: lose once and you are out. Best-of-three, the final best-of-five.",
        rounds: [
          {
            id: "po-qf",
            name: "Quarterfinals",
            short: "QF",
            matchIds: [1, 2, 3, 4].map((n) => id("qf", n)),
          },
          {
            id: "po-sf",
            name: "Semifinals",
            short: "SF",
            matchIds: [1, 2].map((n) => id("sf", n)),
          },
          { id: "po-final", name: "Grand final", short: "GF", matchIds: [id("f", 1)] },
        ],
      },
    ],
  };
  return { tournament, matches };
}

export function buildValorant() {
  return build({
    game: "valorant",
    id: "val-masters-berlin-2026",
    name: "Masters Berlin 2026",
    short: "Masters Berlin",
    unit: "Map",
    teams: valTeams,
    quarters: [
      [0, 7, [0, 1, 0], cet("2026-11-13", "15:00")],
      [1, 6, [1, 0, 0], cet("2026-11-13", "18:00")],
      [2, 5, [0, 0], cet("2026-11-14", "15:00")],
      [3, 4, [1, 1], cet("2026-11-14", "18:00")],
    ],
    semis: [
      { maps: [0, 1, 1], at: cet("2026-11-15", "15:00") },
      { maps: "live", at: cet("2026-11-15", "18:30") },
    ],
    final: cet("2026-11-16", "17:00"),
    prize: 500_000,
    location: { city: "Berlin", country: "DE", venue: "Uber Arena" },
    stages: { start: "2026-11-13", end: "2026-11-16" },
    blurb: "Eight teams from the four leagues, a single-elimination playoff in Berlin.",
  });
}

export function buildDota(rosters: Stint[], handles: Map<string, string>) {
  const of = (teamId: string) =>
    rosters
      .filter((s) => s.teamId === teamId)
      .map((s) => ({ id: s.playerId, handle: handles.get(s.playerId) ?? "" }));
  return build({
    game: "dota2",
    id: "dota2-slam-sample-2026",
    name: "Winter Slam 2026",
    short: "Winter Slam",
    unit: "Game",
    teams: dotaTeams,
    quarters: [
      [0, 7, [0, 0], cet("2026-11-12", "14:00")],
      [1, 6, [1, 0, 1], cet("2026-11-12", "18:00")],
      [2, 5, [0, 1, 0], cet("2026-11-13", "14:00")],
      [3, 4, [1, 1], cet("2026-11-13", "18:00")],
    ],
    semis: [
      { maps: [0, 1, 0], at: cet("2026-11-15", "14:00") },
      { maps: "live", at: cet("2026-11-15", "18:00") },
    ],
    final: cet("2026-11-16", "18:00"),
    prize: 1_000_000,
    location: { city: "Copenhagen", country: "DK", venue: "Royal Arena" },
    stages: { start: "2026-11-12", end: "2026-11-16" },
    blurb: "Eight invited teams, single elimination, a best-of-five grand final.",
    detail: (r, label, winner, [a, b]) => dotaGame(r, label, winner, [of(a), of(b)]),
  });
}

export function buildSiege() {
  return build({
    game: "r6siege",
    id: "r6-major-sample-2026",
    name: "Siege Major 2026",
    short: "Siege Major",
    unit: "Map",
    teams: r6Teams,
    quarters: [
      [0, 7, [0, 0], cet("2026-11-14", "13:00")],
      [1, 6, [0, 1, 0], cet("2026-11-14", "15:30")],
      [2, 5, [1, 0, 0], cet("2026-11-14", "18:00")],
      [3, 4, [1, 0, 1], cet("2026-11-14", "20:30")],
    ],
    semis: [
      { maps: "live", at: cet("2026-11-15", "19:00") },
      { maps: "scheduled", at: cet("2026-11-15", "21:30") },
    ],
    final: cet("2026-11-16", "19:00"),
    prize: 750_000,
    location: { city: "Montréal", country: "CA", venue: "Place Bell" },
    stages: { start: "2026-11-14", end: "2026-11-16" },
    blurb: "Eight teams from the four regions, single elimination to the title.",
  });
}
