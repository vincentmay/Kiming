import type { DisciplineId, Team } from "../model.ts";
import { playerEloOf, ratedOf, strengthOptionsFor, strengthsOf } from "../predict/index.ts";
import type { SeriesPlayed } from "../predict/strength.ts";
import { rosterMarksOf, teamSizeOf } from "../predict/table.ts";
import type { Rated } from "../rating.ts";
import { cs2Teams } from "./cs2.ts";
import { SAMPLE_NOW, rng, shuffle } from "./kit.ts";
import { lolTeams } from "./lol.ts";
import { dotaTeams, r6Teams, valTeams } from "./more-games.ts";
import { rlTeams } from "./rocket-league.ts";
import { lckTeams } from "./seasons.ts";
import { DAY, HOUR } from "../days.ts";

/**
 * Kiming's ratings for the sample's teams, so that the screens that show them have something to
 * show. They are worked out by the real ratings (Kiming Rating v2: the strengths of the last two
 * years blended with a player Elo of every year) from eight years of invented series, in which
 * each team wins about as often as its strength then says; so they are as plausible as the
 * sample's own results, and as invented. The same series give the sample's rating history and
 * eras (`rating-history.ts`).
 */

/** Each game's teams, the strongest first: the same order as the sample's own rankings. */
export const FIELDS: { game: DisciplineId; prefix: string; teams: Team[]; order: string[] }[] = [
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
      "faze",
      "g2",
      "furia",
      "astralis",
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

const YEAR = 365 * DAY;
/** The first invented series: eight years of history before the sample's day. */
const FIRST = Date.UTC(2019, 0, 5);
/** How strongly a gap in strength tells on a map. */
const MAP = 4;

/** An invented series as the ratings read it, with the names the teams played under. */
export type SampleSeries = SeriesPlayed & { names: [string, string] };

/**
 * What the sample's CS2 table shows of Kiming Rating v2's table rules (RATINGS-V2.md §11.3), so
 * that every state can be looked at: a team that has not played for 100 days (listed, greyed); a
 * team that stopped 40 days ago and whose core then joined another (not placed, "roster left");
 * and that other team, which kept two of its five (marked "rebuilt roster"). Invented, as the
 * rest of the sample.
 */
const STORY: Partial<
  Record<string, { idle: string; left: string; to: string; since: number; joined: number }>
> = {
  cs2: { idle: "cs2-astralis", left: "cs2-3dmax", to: "cs2-pain", since: 40, joined: 30 },
};

const cache = new Map<string, SampleSeries[]>();

/**
 * Eight years of one game's invented series, oldest first: an event day a week (Sunday), each
 * team in two best of threes. Each team's strength wanders month by month
 * towards where the sample's rankings have it today, and a few teams have a run of a year or so
 * well above it, so that the sample's eras have something to show.
 */
export function sampleSeries(game: string): SampleSeries[] {
  const kept = cache.get(game);
  if (kept) return kept;
  const g = FIELDS.findIndex((f) => f.game === game);
  const field = FIELDS[g];
  if (!field) return [];
  const { prefix, teams, order } = field;
  const ids = order.map((id) => `${prefix}-${id}`).filter((id) => teams.some((t) => t.id === id));
  const name = (id: string) => teams.find((t) => t.id === id)?.name ?? id;
  const now = Date.parse(SAMPLE_NOW);
  const r = rng(4049 + g);
  const months = Math.ceil((now - FIRST) / (30 * DAY)) + 1;
  // Each team's wander, month by month, back from today's level (where it ends at 0).
  const wander = ids.map(() => {
    const w = new Float64Array(months);
    for (let m = months - 2; m >= 0; m--) w[m] = 0.9 * w[m + 1]! + (r() - 0.5) * 0.2;
    return w;
  });
  // Three dynasties: a team from the middle of today's order, a year and a half on top.
  const runs = [0, 1, 2].map((k) => ({
    team: 3 + ((k * 3 + g) % Math.max(1, ids.length - 3)),
    centre: FIRST + (0.6 + k * 1.9 + r() * 0.6) * YEAR,
  }));
  const strength = (i: number, at: number) => {
    const m = Math.max(0, Math.min(months - 1, Math.floor((at - FIRST) / (30 * DAY))));
    let s = 0.95 - (0.5 * i) / ids.length + wander[i]![m]!;
    for (const run of runs)
      if (run.team === i) s += 0.75 * Math.exp(-(((at - run.centre) / (0.55 * YEAR)) ** 2));
    return s;
  };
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
  const out: SampleSeries[] = [];
  // Sundays only: the fit at the end of an event day is then the Monday's, one fit a week.
  for (let day = FIRST; day < now - DAY; day += DAY) {
    if (new Date(day).getUTCDay() !== 0) continue;
    const order = [
      ...shuffle(
        r,
        ids.map((_, i) => i),
      ),
      ...shuffle(
        r,
        ids.map((_, i) => i),
      ),
    ];
    for (let k = 0; k + 1 < order.length; k += 2) {
      if (order[k] === order[k + 1]) continue;
      const a = order[k]!;
      const b = order[k + 1]!;
      const p = 1 / (1 + Math.exp(-(strength(a, day) - strength(b, day)) * MAP));
      const score: [number, number] = [0, 0];
      while (score[0] < 2 && score[1] < 2) score[r() < p ? 0 : 1]++;
      const at = day + (10 + ((k >> 1) % 12)) * HOUR;
      if (!plays(ids[a]!, at) || !plays(ids[b]!, at)) continue;
      out.push({
        at,
        teams: [ids[a]!, ids[b]!],
        names: [name(ids[a]!), name(ids[b]!)],
        lineups: [lineupOf(ids[a]!, at), lineupOf(ids[b]!, at)],
        score,
        winner: score[0] > score[1] ? 0 : 1,
        tier: "s",
      });
    }
  }
  cache.set(game, out);
  return out;
}

/** How far back the strengths read (as `REACH` in the daily job). */
const REACH = 730 * DAY;

export function sampleRatings(): Rated[] {
  const now = Date.parse(SAMPLE_NOW);
  return FIELDS.flatMap(({ game }) => {
    const all = sampleSeries(game);
    const names = new Map<string, string>();
    for (const s of all) s.teams.forEach((t, i) => names.set(t, s.names[i]!));
    // As the daily job rates a game: the strengths of the last two years, the Elo of all.
    const model = strengthsOf(
      all.filter((s) => s.at >= now - REACH),
      now,
      strengthOptionsFor(game),
    );
    return ratedOf(game, model, names, now, {
      elo: playerEloOf(all),
      marks: rosterMarksOf(game, all, now),
    });
  });
}
