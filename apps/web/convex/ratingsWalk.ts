import {
  REACH,
  RECENT,
  type SeriesPlayed,
  type Strengths,
  mondayOf,
  strengthOptionsFor,
  walkDays,
} from "@bearing/domain/predict";
import { DAY, WEEK } from "@bearing/domain/days";

/**
 * The pure part of Kiming's ratings jobs (`ratingsNode.ts`, `ratings.ts`): weeks, line-ups in
 * days, and the walk day by day that gives the history and the seasons. No Convex functions
 * here, so that both the Node actions and the queries may import it.
 */

export { REACH, WEEK, mondayOf };
/** Weeks of history the store keeps and a chart reads from it; the years before are on R2. */
export const HISTORY_WEEKS = 26;

/** A game's event line-ups as the recompute keeps them: by line-up row, each team's spans in days. */
export type Spans = Record<string, { team: string; spans: [number, number, string[]][] }>;

const dayOfIso = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY);

/** A line-up row's spans in days, without the ones that cannot be read or name one player. */
export function spansOf(played: readonly { from: string; to: string; who: string[] }[]) {
  return played.flatMap((p): [number, number, string[]][] => {
    const from = dayOfIso(p.from);
    const to = dayOfIso(p.to);
    return Number.isFinite(from) && Number.isFinite(to) && p.who.length >= 2
      ? [[from, to, [...p.who].sort()]]
      : [];
  });
}

/**
 * Who played for a team on a day: the shortest event span that holds the day (RATINGS.md
 * §10.1.2), the one most likely to be that event's own.
 */
export function lineupsBy(spans: Spans): (team: string, at: number) => string[] | undefined {
  const byTeam = new Map<string, [number, number, string[]][]>();
  for (const row of Object.values(spans)) {
    const list = byTeam.get(row.team) ?? [];
    list.push(...row.spans);
    byTeam.set(row.team, list);
  }
  return (team, at) => {
    const day = Math.floor(at / DAY);
    let best: [number, number, string[]] | undefined;
    for (const s of byTeam.get(team) ?? [])
      if (s[0] <= day && day <= s[1] && (!best || s[1] - s[0] < best[1] - best[0])) best = s;
    return best?.[2];
  };
}

/**
 * RATINGS-V2.md §9.4: the line-up a team fielded last on or before a moment (its latest event
 * span that began by then), or null where none is known: for reading a fit of the past "as
 * known now" with the players of that time, never the latest (the study's `lineupAsOf`).
 */
export function lineupsAsOf(spans: Spans): (team: string, at: number) => string[] | null {
  const byTeam = new Map<string, [number, number, string[]][]>();
  for (const row of Object.values(spans)) {
    const list = byTeam.get(row.team) ?? [];
    list.push(...row.spans);
    byTeam.set(row.team, list);
  }
  return (team, at) => {
    const day = Math.floor(at / DAY);
    let best: [number, number, string[]] | undefined;
    for (const s of byTeam.get(team) ?? []) if (s[0] <= day && (!best || s[0] > best[0])) best = s;
    return best?.[2] ?? null;
  };
}

/**
 * A side known only from start.gg (`sgg-roster-…`, a team by its players there): its results
 * count in the fit, but it has no page, so it gets no row, place, history or season.
 */
export const startggOnly = (team: string) => team.startsWith("sgg-");

/**
 * The ratings' copy of a game's results with what changed laid over it (by key), without what
 * has grown older than `from`; the oldest first.
 */
export function mergeCopy<T extends { key: string; at: number }>(
  copy: readonly T[],
  delta: readonly T[],
  from: number,
): T[] {
  const byKey = new Map(copy.map((r) => [r.key, r]));
  for (const r of delta) byKey.set(r.key, r);
  return [...byKey.values()].filter((r) => r.at >= from).sort((x, y) => x.at - y.at);
}

/** A result as `ratings.window` and `ratings.changed` give it. */
export interface KeptResult {
  at: number;
  teams: string[];
  names: string[];
  winner?: number;
  score: number[];
  tier?: string;
  league?: string;
  region?: string;
  source?: "start.gg";
}

/**
 * How long after its last series an id that carries on as another (`successorsOf`) still gets a
 * row of its own saying so: long enough to take away any place it held when it was joined
 * (a place needs a series within 180 days), without writing a row a day for every rename ever.
 */
export const SUCCESSOR_ROW_DAYS = 365;

/** The joins whose old id played within `SUCCESSOR_ROW_DAYS` (of the series before joining). */
export function recentOnly(
  successors: ReadonlyMap<string, string>,
  played: readonly SeriesPlayed[],
  now: number,
): Map<string, string> {
  const last = new Map<string, number>();
  for (const r of played)
    for (const t of r.teams) if (successors.has(t)) last.set(t, Math.max(last.get(t) ?? 0, r.at));
  return new Map(
    [...successors].filter(([old]) => now - (last.get(old) ?? 0) <= SUCCESSOR_ROW_DAYS * DAY),
  );
}

/** A series as the fit reads it, with the names its sides played under (PandaScore's only). */
export type Series = SeriesPlayed & { names?: readonly string[] };

/**
 * The series one game's fit reads, from the results kept, with each side's line-up that day.
 * start.gg's sets (RATINGS.md §15) are read only with `startgg` on; a team goes by the name it
 * last played under at PandaScore, never by an entrant's name at start.gg.
 */
export function seriesOf(
  results: Iterable<KeptResult>,
  lineupAt: (team: string, at: number) => string[] | undefined,
  { startgg = false }: { startgg?: boolean } = {},
): { list: Series[]; names: Map<string, string> } {
  const list: Series[] = [];
  const names = new Map<string, string>();
  for (const r of results) {
    if (r.source === "start.gg" && !startgg) continue;
    const [a, b] = r.teams;
    if (!a || !b) continue;
    list.push({
      at: r.at,
      teams: [a, b],
      score: r.score,
      winner: r.winner,
      tier: r.tier,
      lineups: [lineupAt(a, r.at), lineupAt(b, r.at)],
      ...(r.league && { league: r.league }),
      ...(r.region && { region: r.region }),
      // The names played under, for joining a renamed team's ids (RATINGS-V2.md §5.5).
      ...(!r.source && { names: r.names }),
    });
    if (r.source) continue;
    if (r.names[0]) names.set(a, r.names[0]);
    if (r.names[1]) names.set(b, r.names[1]);
  }
  return { list, names };
}

/**
 * One point of a team's or a group's history (RATINGS-V2.md §9.3–9.4): a team's at the end of
 * each day it played and each Monday while idle, with the strengths' own rating and the player
 * Elo's beside the blended one; a group's each Monday.
 */
export interface Point {
  key: string;
  at: number;
  rating: number;
  deviation: number;
  smoother?: number;
  elo?: number;
}

/** One series of a team, as its last ten are kept (`ratings.putRecent`). */
export interface RecentSeries {
  at: number;
  opponent: string;
  /** 1 won, 0 lost, 0.5 drawn. */
  won: number;
  /** The chance it was given before the series (a draw counting half). */
  p: number;
}

/** The series a team played in the weeks walked, oldest first. */
export interface RecentDelta {
  team: string;
  series: RecentSeries[];
}

/** Weeks of a team's season, to be added to what is kept (`ratings.putSeasons`). */
export interface SeasonDelta {
  team: string;
  season: string;
  through: number;
  played: number;
  won: number;
  expected: number;
  variance: number;
  schedule: number;
  peak?: { at: number; rating: number };
  start?: { at: number; rating: number };
}

/** The history key of a group of a game. */
export const groupKey = (game: string, group: string) => `group:${game}:${group}`;

/**
 * Day by day from `from` to `to` (both Mondays, `walkDays`): each team's point at the end of
 * every day it played and each Monday while idle, each tier's and league's each Monday, and each
 * series of those weeks with the chance the fit before its day gave it (RATINGS.md §9.1, §9.3;
 * RATINGS-V2.md §9.4). Points before `keep` are worked out (a season's peak needs them) but not
 * handed back; a walk that carries on from the last keeps those after its first Monday. A season is counted only where it began at `seasons` or later: the first walk
 * counts only from a season's first day, so that none is counted from its middle; a walk that
 * carries on from the last counts every week. With `until` (a time on the clock) the walk stops
 * at the first Monday past it, which it hands back as `through`, so that another run can go on
 * from there; else `through` is `to`.
 */
export function walkWeeks(
  game: string,
  results: readonly SeriesPlayed[],
  {
    from,
    to,
    keep = from,
    seasons: firstSeason = from,
    until,
  }: { from: number; to: number; keep?: number; seasons?: number; until?: number },
): { points: Point[]; seasons: SeasonDelta[]; recent: RecentDelta[]; through: number } {
  const sorted = [...results].sort((x, y) => x.at - y.at);
  const points: Point[] = [];
  const seasons = new Map<string, SeasonDelta>();
  const recent = new Map<string, RecentSeries[]>();
  const yearOf = (t: number) => String(new Date(t).getUTCFullYear());
  const counted = (t: number) => Date.UTC(new Date(t).getUTCFullYear(), 0, 1) >= firstSeason;
  const seasonOf = (team: string, t: number) => {
    const season = yearOf(t);
    const key = `${team}|${season}`;
    let s = seasons.get(key);
    if (!s) {
      s = { team, season, through: to, played: 0, won: 0, expected: 0, variance: 0, schedule: 0 };
      seasons.set(key, s);
    }
    return s;
  };
  const groups = (at: number, model: Strengths) => {
    for (const [tier, m] of Object.entries(model.middles()))
      points.push({
        key: groupKey(game, `tier:${tier}`),
        at,
        rating: Math.round(m.rating),
        deviation: Math.round(m.deviation),
      });
    // A league's history starts at its first week under the gate (RATINGS.md §11.6).
    for (const l of shownLeagues(model, at))
      points.push({
        key: groupKey(game, l.key),
        at,
        rating: Math.round(l.rating),
        deviation: Math.round(l.deviation),
      });
  };
  const through = walkDays(
    sorted,
    strengthOptionsFor(game),
    { from, to, until },
    {
      series(r, f, [ra, rb]) {
        const won = (side: number) => (r.winner === undefined ? 0.5 : r.winner === side ? 1 : 0);
        const sides = [
          {
            team: r.teams[0],
            p: f.win + f.draw / 2,
            opponent: r.teams[1],
            rating: rb,
            won: won(0),
          },
          {
            team: r.teams[1],
            p: f.loss + f.draw / 2,
            opponent: r.teams[0],
            rating: ra,
            won: won(1),
          },
        ];
        for (const side of sides) {
          const list = recent.get(side.team) ?? [];
          list.push({
            at: r.at,
            opponent: side.opponent,
            won: side.won,
            p: Math.round(side.p * 1000) / 1000,
          });
          recent.set(side.team, list);
          if (!counted(r.at)) continue;
          const s = seasonOf(side.team, r.at);
          s.played++;
          s.won += side.won;
          s.expected += side.p;
          s.variance += side.p * (1 - side.p);
          s.schedule += side.rating;
        }
      },
      point(p) {
        const point: Point = {
          key: p.team,
          at: p.at,
          rating: p.rating,
          deviation: p.deviation,
          smoother: p.smoother,
          ...(p.elo !== undefined && { elo: p.elo }),
        };
        if (p.at >= keep) points.push(point);
        // A season's peak and start: from the points of a team that has played in its year.
        const year = Date.UTC(new Date(p.at).getUTCFullYear(), 0, 1);
        if (!counted(p.at) || p.lastPlayed < year) return;
        const season = seasonOf(p.team, p.at);
        if (!season.peak || p.rating > season.peak.rating)
          season.peak = { at: p.at, rating: p.rating };
        season.start ??= { at: p.at, rating: p.rating };
      },
      fitted(at, model, monday) {
        if (monday && at >= keep) groups(at, model);
      },
    },
  );
  for (const s of seasons.values()) s.through = through;
  return {
    points,
    seasons: [...seasons.values()],
    recent: [...recent].map(([team, series]) => ({ team, series })),
    through,
  };
}

/** §11.6: a league is shown only while its gap to the others is surer than this, in points. */
export const LEAGUE_SHOWN = 120;
/** §11.6: and only with at least this many usual teams that played within half a year. */
const LEAGUE_TEAMS = 4;

/** A league as the Leagues ranking shows it (RATINGS.md §11.6). */
export interface ShownLeague {
  key: string;
  rating: number;
  deviation: number;
  /** 1 for the strongest, among the shown only. */
  rank: number;
  /** The chance it stands above the next one down, from the deviation of the gap between them. */
  above?: number;
  tier: string;
  /** Its usual teams that played within half a year, strongest first. */
  teams: string[];
  /** Its maps against other leagues' teams, at their time weight. */
  cross: number;
}

/**
 * The leagues of a fit that the Leagues ranking shows (RATINGS.md §11.6): not open, four or more
 * usual teams that played within half a year, most of their play inside the league (maps
 * between its own teams at least half its maps against other leagues), and a gap to the others
 * known to better than 120 points. The strongest first, each with the chance it stands above
 * the next. Empty for a fit without leagues.
 */
export function shownLeagues(model: Strengths, at: number): ShownLeague[] {
  const rows = model.leagues();
  if (!rows.length) return [];
  const active = new Map<string, { team: string; rating: number }[]>();
  for (const s of model.strengths()) {
    if (at - s.lastPlayed > RECENT) continue;
    const league = model.homeLeagueOf(s.team);
    if (!league) continue;
    const list = active.get(league) ?? [];
    list.push({ team: s.team, rating: s.rating });
    active.set(league, list);
  }
  const shown = rows
    .filter(
      (l) =>
        !l.open &&
        (active.get(l.league)?.length ?? 0) >= LEAGUE_TEAMS &&
        l.inside >= l.cross / 2 &&
        l.deviation < LEAGUE_SHOWN,
    )
    .sort((x, y) => y.rating - x.rating);
  return shown.map((l, i) => {
    const next = shown[i + 1];
    const gap = next ? model.leagueGap(l.league, next.league) : NaN;
    return {
      key: l.league,
      rating: l.rating,
      deviation: l.deviation,
      rank: i + 1,
      ...(next && gap > 0 && { above: normal((l.rating - next.rating) / gap) }),
      tier: l.tier,
      teams: (active.get(l.league) ?? []).sort((x, y) => y.rating - x.rating).map((t) => t.team),
      cross: l.cross,
    };
  });
}

/** The standard normal's distribution function (Abramowitz & Stegun 7.1.26, to 1.5e-7). */
export function normal(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-x * x);
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}
