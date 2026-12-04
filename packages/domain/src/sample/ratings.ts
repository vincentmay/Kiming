import type { DisciplineId, Team } from "../model.ts";
import { rosterMarksOf, teamSizeOf, withTable } from "../predict/table.ts";
import { CONFIDENT, type Rated, type SeriesResult, WEEK, rateGame } from "../rating.ts";
import { cs2Teams } from "./cs2.ts";
import { SAMPLE_NOW, rng, winChance } from "./kit.ts";
import { lolTeams } from "./lol.ts";
import { dotaTeams, r6Teams, valTeams } from "./more-games.ts";
import { rlTeams } from "./rocket-league.ts";
import { lckTeams } from "./seasons.ts";

/**
 * Kiming's ratings for the sample's teams, so that the screens that show them have something to
 * show. They are worked out by the real ratings from a year and a half of invented series, in
 * which each team wins about as often as its strength says; so they are as plausible as the
 * sample's own results, and as invented.
 */

/** Each game's teams, the strongest first: the same order as the sample's own rankings. */
const FIELDS: { game: DisciplineId; prefix: string; teams: Team[]; order: string[] }[] = [
  {
    game: "cs2",
    prefix: "cs2",
    teams: cs2Teams,
    order: [
      "vitality",
      "spirit",
      "mongolz",
      "mouz",
      "falcons",
      "aurora",
      "navi",
      // Kiming's own order for the sample: Astralis among the best before its break (`STORY`).
      "astralis",
      "faze",
      "g2",
      "furia",
      "liquid",
      "3dmax",
      "pain",
      "vp",
      "heroic",
    ],
  },
  {
    game: "lol",
    prefix: "lol",
    teams: [...lolTeams, ...lckTeams],
    order: [
      "geng",
      "blg",
      "hle",
      "t1",
      "al",
      "tes",
      "dk",
      "g2",
      "kt",
      "bfx",
      "flyquest",
      "bro",
      "ns",
      "drx",
      "dns",
    ],
  },
  {
    game: "rocket-league",
    prefix: "rl",
    teams: rlTeams,
    order: [
      "kc",
      "falcons",
      "nrg",
      "vitality",
      "furia",
      "ssg",
      "gm",
      "g2",
      "tm",
      "geekay",
      "dignitas",
      "wc",
      "ultimates",
      "nip",
      "mibr",
      "pwr",
    ],
  },
  {
    game: "valorant",
    prefix: "val",
    teams: valTeams,
    order: ["fnatic", "heretics", "prx", "sen", "g2", "liquid", "edg", "nrg"],
  },
  {
    game: "dota2",
    prefix: "dota2",
    teams: dotaTeams,
    order: ["falcons", "spirit", "tundra", "xg", "liquid", "gg", "betboom", "parivision"],
  },
  {
    game: "r6siege",
    prefix: "r6",
    teams: r6Teams,
    order: ["faze", "bds", "w7m", "g2", "furia", "secret", "ssg", "wildcard"],
  },
];

/** Weeks of invented series behind the sample's ratings. */
const WEEKS = 78;
const DAY = 24 * 60 * 60 * 1000;

/**
 * What the sample's CS2 table shows of Kiming Rating v2's table rules (RATINGS-V2.md §11.3), so
 * that every state can be looked at: a team that has not played for 100 days (listed, greyed); a
 * team that stopped 40 days ago and whose core then joined another (not placed, "roster left");
 * and that other team, which kept two of its five (marked "rebuilt roster"). Invented, as the
 * rest of the sample.
 */
const STORY: Partial<
  Record<DisciplineId, { idle: string; left: string; to: string; since: number; joined: number }>
> = {
  cs2: { idle: "cs2-astralis", left: "cs2-3dmax", to: "cs2-pain", since: 40, joined: 30 },
};

export function sampleRatings(): Rated[] {
  const now = Date.parse(SAMPLE_NOW);
  return FIELDS.flatMap(({ game, prefix, teams, order }, g) => {
    const ids = order.map((id) => `${prefix}-${id}`).filter((id) => teams.some((t) => t.id === id));
    const strength = (i: number) => 0.95 - (0.5 * i) / ids.length;
    const r = rng(2026 + g);
    const story = STORY[game];
    // Five invented players a side (three in Rocket League), for the roster rule alone.
    const size = teamSizeOf(game);
    const lineupOf = (team: string, at: number) => {
      const own = Array.from({ length: size }, (_, n) => `${team}-p${n + 1}`);
      if (!story || team !== story.to || at < now - story.joined * DAY) return own;
      // The core of the team that stopped joins this one, which keeps two of its own.
      return [
        ...Array.from({ length: size - 2 }, (_, n) => `${story.left}-p${n + 1}`),
        ...own.slice(-2),
      ];
    };
    const plays = (team: string, at: number) =>
      !story ||
      !(
        (team === story.idle && at > now - 100 * DAY) ||
        (team === story.left && at > now - story.since * DAY)
      );
    const results: (SeriesResult & { names: string[]; lineups: [string[], string[]] })[] = [];
    for (let week = WEEKS; week > 0; week--) {
      // About two series a week for each team, as in a busy season.
      for (let k = 0; k < ids.length; k++) {
        const i = Math.floor(r() * ids.length);
        let j = Math.floor(r() * (ids.length - 1));
        if (j >= i) j++;
        const a = ids[i]!;
        const b = ids[j]!;
        const at = now - week * WEEK + k * 3_600_000;
        const winner = r() < winChance(strength(i), strength(j)) ? 0 : 1;
        if (!plays(a, at) || !plays(b, at)) continue;
        results.push({
          at,
          teams: [a, b],
          names: [a, b].map((id) => teams.find((t) => t.id === id)?.name ?? ""),
          lineups: [lineupOf(a, at), lineupOf(b, at)],
          winner,
        });
      }
    }
    const rows = rateGame(game, results, now);
    // Placed as Kiming Rating v2's table places (the sample's ratings are Glicko-2's, whose
    // settled line is `CONFIDENT`).
    return withTable(rows, now, {
      game,
      settled: CONFIDENT,
      marks: rosterMarksOf(game, results, now),
      names: new Map(rows.map((row) => [row.team, row.name])),
    });
  });
}
