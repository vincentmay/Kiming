import { RECENT, type SeriesPlayed, Strengths, bestOfScore } from "@bearing/domain/predict";

/**
 * The pure part of Kiming's ratings jobs (`ratingsNode.ts`, `ratings.ts`): weeks, line-ups in
 * days, and the walk week by week that gives the history and the seasons. No Convex functions
 * here, so that both the Node actions and the queries may import it.
 */

const DAY = 24 * 60 * 60 * 1000;
export const WEEK = 7 * DAY;
/** Weeks of history a chart shows, and the first run writes. */
export const HISTORY_WEEKS = 26;

/** Monday 00:00 UTC of the week `t` falls in: the moment each week's point is fitted as of. */
export function mondayOf(t: number): number {
  const day = Math.floor(t / DAY);
  // Day 0 (1970-01-01) was a Thursday, three days after a Monday.
  return (day - ((day + 3) % 7)) * DAY;
}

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

/** One weekly point of a team's or a group's history. */
export interface Point {
  key: string;
  at: number;
  rating: number;
  deviation: number;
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
 * Week by week from `from` to `to` (both Mondays): each team's and each tier's strength as
 * fitted that Monday from the results before it, and each series of those weeks with the chance
 * the fit of the Monday before gave it (RATINGS.md §9.1, §9.3). Points before `keep` are
 * worked out (a season's peak needs them) but not handed back. A season is counted only where
 * it began at `seasons` or later: the first walk counts only from a season's first day, so that
 * none is counted from its middle; a walk that carries on from the last counts every week.
 */
export function walkWeeks(
  game: string,
  results: readonly SeriesPlayed[],
  {
    from,
    to,
    keep = from,
    seasons: firstSeason = from,
  }: { from: number; to: number; keep?: number; seasons?: number },
): { points: Point[]; seasons: SeasonDelta[] } {
  const sorted = [...results].sort((x, y) => x.at - y.at);
  const model = new Strengths();
  const points: Point[] = [];
  const seasons = new Map<string, SeasonDelta>();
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
  let i = 0;
  while (i < sorted.length && sorted[i]!.at < from) model.add(sorted[i++]!);
  for (let at = from; at <= to; at += WEEK) {
    if (at > from) {
      // The week's series, each with the chance the fit of its Monday gave it.
      while (i < sorted.length && sorted[i]!.at < at) {
        const r = sorted[i++]!;
        model.add(r);
        if (!counted(r.at)) continue;
        const f = model.forecast(r.teams[0], r.teams[1], {
          bestOf: bestOfScore(r.score ?? []),
          now: r.at,
          tier: r.tier,
          lineups: r.lineups,
        });
        const ra = model.strength(r.teams[0])?.rating ?? 1500;
        const rb = model.strength(r.teams[1])?.rating ?? 1500;
        const sides = [
          { team: r.teams[0], p: f.win + f.draw / 2, opponent: rb, won: r.winner === 0 },
          { team: r.teams[1], p: f.loss + f.draw / 2, opponent: ra, won: r.winner === 1 },
        ];
        for (const side of sides) {
          const s = seasonOf(side.team, r.at);
          s.played++;
          s.won += r.winner === undefined ? 0.5 : side.won ? 1 : 0;
          s.expected += side.p;
          s.variance += side.p * (1 - side.p);
          s.schedule += side.opponent;
        }
      }
    }
    model.fit(at);
    for (const s of model.strengths()) {
      if (at - s.lastPlayed > RECENT) continue;
      const p = {
        key: s.team,
        at,
        rating: Math.round(s.rating),
        deviation: Math.round(s.deviation),
      };
      if (at >= keep) points.push(p);
      if (!counted(at) || s.lastPlayed < Date.UTC(new Date(at).getUTCFullYear(), 0, 1)) continue;
      const season = seasonOf(s.team, at);
      if (!season.peak || p.rating > season.peak.rating) season.peak = { at, rating: p.rating };
      season.start ??= { at, rating: p.rating };
    }
    if (at >= keep)
      for (const [tier, m] of Object.entries(model.middles()))
        points.push({
          key: groupKey(game, `tier:${tier}`),
          at,
          rating: Math.round(m.rating),
          deviation: Math.round(m.deviation),
        });
  }
  return { points, seasons: [...seasons.values()] };
}
