import {
  type NowMonth,
  type ThenPoint,
  monthEnds,
  mondayOf,
  nowMonths,
  strengthOptionsFor,
  teamModelOf,
  walkDays,
} from "../predict/index.ts";
import { buildRatingFiles, quickHash } from "../ratings-history.ts";
import { SAMPLE_NOW } from "./kit.ts";
import { sampleSeries } from "./ratings.ts";

/**
 * The sample's rating history (RATINGS-V2.md §9.3–9.4), worked out in the browser by the same
 * code as the real files (`buildRatingFiles` over `walkDays` and `nowMonths`), from the sample's
 * eight invented years (`sampleSeries`): the files R2 would serve, by name, and each team's last
 * ten series and season against what its rating said, as the store keeps them.
 */

const DAY = 24 * 60 * 60 * 1000;

/** One series of a team against what its rating said (as `ratings.recent` gives it). */
export interface SampleRecent {
  at: number;
  opponent: string;
  won: number;
  p: number;
}

/** A team's season against its rating (as `ratings.season` gives it). */
export interface SampleSeason {
  season: string;
  through: number;
  played: number;
  won: number;
  expected: number;
  noise: number;
  schedule: number;
  peak?: { at: number; rating: number };
}

export interface SampleRatingHistory {
  /** The files by name, as JSON. */
  files: Map<string, string>;
  /** The weeks the store would keep: each team's points after the files' last Monday. */
  recent: Map<string, SampleRecent[]>;
  seasons: Map<string, SampleSeason>;
  /** The store's points since the files end, by team: what a team's chart adds to them. */
  weeks: Map<string, ThenPoint[]>;
  /** The store's half year of points, by team (`ratings.history`): what a table's change needs. */
  half: Map<string, ThenPoint[]>;
}

const cache = new Map<string, SampleRatingHistory>();

/** One game's sample history, worked out once. */
export function sampleRatingHistory(game: string): SampleRatingHistory {
  const kept = cache.get(game);
  if (kept) return kept;
  const now = Date.parse(SAMPLE_NOW);
  const series = sampleSeries(game);
  const options = strengthOptionsFor(game);
  const points: ThenPoint[] = [];
  const recent = new Map<string, SampleRecent[]>();
  const tally = new Map<
    string,
    { played: number; won: number; expected: number; v: number; o: number }
  >();
  const year = Date.UTC(new Date(now).getUTCFullYear(), 0, 1);
  const first = series[0]?.at ?? now;
  // The files run to the Monday four weeks back, the store's weeks from there to this Monday:
  // a chart reads both, as on the real site.
  const filesTo = mondayOf(now) - 28 * DAY;
  const through = walkDays(
    series,
    options,
    { from: mondayOf(first) + 7 * DAY, to: mondayOf(now) },
    {
      point: (p) => points.push(p),
      series(r, f, [ra, rb]) {
        const sides = [
          {
            team: r.teams[0],
            opponent: r.teams[1],
            p: f.win + f.draw / 2,
            won: r.winner === 0,
            o: rb,
          },
          {
            team: r.teams[1],
            opponent: r.teams[0],
            p: f.loss + f.draw / 2,
            won: r.winner === 1,
            o: ra,
          },
        ];
        for (const s of sides) {
          const won = r.winner === undefined ? 0.5 : s.won ? 1 : 0;
          const list = recent.get(s.team) ?? [];
          list.push({ at: r.at, opponent: s.opponent, won, p: Math.round(s.p * 1000) / 1000 });
          if (list.length > 10) list.shift();
          recent.set(s.team, list);
          if (r.at < year) continue;
          const t = tally.get(s.team) ?? { played: 0, won: 0, expected: 0, v: 0, o: 0 };
          t.played++;
          t.won += won;
          t.expected += s.p;
          t.v += s.p * (1 - s.p);
          t.o += s.o;
          tally.set(s.team, t);
        }
      },
    },
  );
  const months: NowMonth[] = nowMonths(
    series,
    options,
    () => null,
    monthEnds(first + 180 * DAY, now - DAY),
  );
  const teams = new Map<string, { name: string; first: number; last: number }>();
  for (const s of series)
    s.teams.forEach((team, i) => {
      const t = teams.get(team);
      if (!t) teams.set(team, { name: s.names[i]!, first: s.at, last: s.at });
      else t.last = s.at;
    });
  const built = buildRatingFiles({
    game,
    model: teamModelOf(true, options),
    built: now,
    through: filesTo,
    teams,
    series: series.length,
    asThen: points.filter((p) => p.at <= filesTo),
    asNow: months,
    hash: quickHash,
  });
  const since = (from: number) => {
    const out = new Map<string, ThenPoint[]>();
    for (const p of points) {
      if (p.at <= from || p.at > through) continue;
      const list = out.get(p.team) ?? [];
      list.push(p);
      out.set(p.team, list);
    }
    return out;
  };
  const seasons = new Map<string, SampleSeason>();
  for (const [team, t] of tally) {
    const own = points.filter((p) => p.team === team && p.at >= year);
    const peak = own.reduce<ThenPoint | undefined>(
      (b, p) => (!b || p.rating > b.rating ? p : b),
      undefined,
    );
    seasons.set(team, {
      season: String(new Date(now).getUTCFullYear()),
      through,
      played: t.played,
      won: t.won,
      expected: t.expected,
      noise: Math.sqrt(t.v),
      schedule: t.o / t.played,
      ...(peak && { peak: { at: peak.at, rating: peak.rating } }),
    });
  }
  const out: SampleRatingHistory = {
    files: new Map(built.files.map((f) => [f.key, f.body])),
    recent,
    seasons,
    weeks: since(filesTo),
    half: since(mondayOf(now) - 27 * 7 * DAY),
  };
  cache.set(game, out);
  return out;
}
