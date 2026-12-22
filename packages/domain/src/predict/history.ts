/**
 * Kiming's rating history (RATINGS-V2.md §9.3–9.4, §7.3–7.5): the two honest histories of a
 * smoother, both pure functions of the results and the model's settings, rebuilt whenever the
 * model's version changes.
 *
 * - **As known then** (`walkDays`): the rating a team was shown on a day, fitted from the results
 *   before it, which never moves once drawn. A point per team per match day (the fit at the end
 *   of the day it played) and a point each Monday while it is idle, each with the blended rating,
 *   the strengths' deviation and both parts: the strengths' own rating and the player Elo's.
 *   This is what charts and "what Kiming said" read.
 * - **As known now** (`nowMonths`): at every month's end, a two-sided fit (results before and
 *   after the date, each weighted by its distance), each team read with the line-up it fielded
 *   then (§9.4: never its latest). This is what peaks (`peakOf`) and eras (`erasOf`) read.
 *
 * Nothing here reads or writes anything.
 */

import { PlayerElo, eloMap } from "./elo.ts";
import { RECENT, SCALE } from "./forecast.ts";
import { type Outcome, bestOfScore, seriesOutcome } from "./series.ts";
import { blendOutcome, blendedRating } from "./shown.ts";
import { SETTLED, type SeriesPlayed, type StrengthOptions, Strengths } from "./strength.ts";

const DAY = 24 * 60 * 60 * 1000;
export const WEEK = 7 * DAY;
/**
 * How far back the strengths' daily fit reads: two years, the window the study tuned the model
 * on (RATINGS.md §3.1). The player Elo reads every year (RATINGS-V2.md §11.1).
 */
export const REACH = 730 * DAY;

/** Monday 00:00 UTC of the week `t` falls in. */
export function mondayOf(t: number): number {
  const day = Math.floor(t / DAY);
  // Day 0 (1970-01-01) was a Thursday, three days after a Monday.
  return (day - ((day + 3) % 7)) * DAY;
}

/** One point of a team's history as it was known then. */
export interface ThenPoint {
  team: string;
  /** The fit's moment: 00:00 UTC after the day played, or a Monday's 00:00 while idle. */
  at: number;
  /** The shown rating: the strengths' and the player Elo's blended (`blendedRating`). */
  rating: number;
  /** The strengths' deviation. */
  deviation: number;
  /** The strengths' own rating. */
  smoother: number;
  /** The player Elo's rating of the team's last side; absent for a team it never saw. */
  elo?: number;
  /** When the team last played, as of the point. */
  lastPlayed: number;
}

/** What a walk tells as it goes. */
export interface WalkVisitor {
  /**
   * Each series of the walk's span, before it is added: the blended chance the fit before its
   * day gave it, and the two sides' shown ratings then.
   */
  series?(r: SeriesPlayed, outcome: Outcome, shown: readonly [number, number]): void;
  /** Each point, oldest first. */
  point?(p: ThenPoint): void;
  /** After each fit, with the model as fitted; `monday` on a week's last step. */
  fitted?(at: number, model: Strengths, monday: boolean): void;
}

/**
 * Walk through the days from `from` to `to` (both Mondays): at the end of every day with a
 * result, a fit from the results before that moment, and a point for each team that played
 * that day; on each Monday a fit, and a point for each team idle for a week or more (and on the
 * first Monday, one for every team). Teams unseen for longer than `RECENT` get none. A week is
 * walked whole or not at all: with `until` (a time on the clock) the walk stops at the first
 * Monday past it, after at least one week. Returns the last Monday walked.
 *
 * `results` must be sorted by time. The strengths read the last `reach` (the daily fit's two
 * years); the player Elo reads every result before each moment.
 */
export function walkDays(
  results: readonly SeriesPlayed[],
  options: Partial<StrengthOptions>,
  { from, to, until, reach = REACH }: { from: number; to: number; until?: number; reach?: number },
  visit: WalkVisitor,
): number {
  const model = new Strengths(options);
  const elo = new PlayerElo();
  const add = (r: SeriesPlayed) => {
    model.add(r);
    elo.add(r);
  };
  /** A team's shown rating as it stands: the strengths' blended with its Elo; 1500 if unseen. */
  const shown = (team: string) => {
    const s = model.strength(team);
    return s ? blendedRating(s.rating, elo.teamRating(team)) : 1500;
  };
  let i = 0;
  while (i < results.length && results[i]!.at < from) add(results[i++]!);
  const played = new Set<string>();

  const step = (t: number, first: boolean, monday: boolean) => {
    played.clear();
    while (!first && i < results.length && results[i]!.at < t) {
      const r = results[i++]!;
      const [a, b] = r.teams;
      if (visit.series) {
        // The chance it was given: the fit before its day, blended with the player Elo as it
        // stood just before the series (RATINGS-V2.md §11.1), both with the line-ups that played.
        const bestOf = bestOfScore(r.score ?? []);
        const eloChance = eloMap(
          elo.seriesSide(a, r.lineups?.[0]) - elo.seriesSide(b, r.lineups?.[1]),
        );
        const f = blendOutcome(
          model.forecast(a, b, { bestOf, now: r.at, tier: r.tier, lineups: r.lineups }),
          seriesOutcome(eloChance, bestOf),
        );
        visit.series(r, f, [shown(a), shown(b)]);
      }
      add(r);
      played.add(a);
      played.add(b);
    }
    if (!first && !monday && !played.size) return;
    model.forget(t - reach);
    model.fit(t);
    if (visit.point)
      for (const s of model.strengths()) {
        if (t - s.lastPlayed > RECENT) continue;
        if (!first && !played.has(s.team) && !(monday && t - s.lastPlayed >= WEEK)) continue;
        const e = elo.teamRating(s.team);
        visit.point({
          team: s.team,
          at: t,
          rating: Math.round(blendedRating(s.rating, e)),
          deviation: Math.round(s.deviation),
          smoother: Math.round(s.rating),
          ...(e !== undefined && { elo: Math.round(e) }),
          lastPlayed: s.lastPlayed,
        });
      }
    visit.fitted?.(t, model, monday);
  };

  let through = from;
  for (let at = from; at <= to; at += WEEK) {
    // At least one week on, so that a walk carried on in runs always gets further.
    if (at > from + WEEK && until !== undefined && Date.now() > until) break;
    if (at === from) step(at, true, true);
    else for (let d = at - WEEK + DAY; d <= at; d += DAY) step(d, false, d === at);
    through = at;
  }
  return through;
}

// ---------------------------------------------------------------------------------------------
// As known now

/** RATINGS-V2.md §7.5: a team is placed in a month's table only with a series this recent (days). */
export const ERA_ACTIVE = 90;
/** A team gets a monthly point only with a series this near the month's end, either way (days). */
const NEAR = 180;

/** One team in one month's two-sided fit. */
export interface NowPoint {
  team: string;
  rating: number;
  deviation: number;
  /** Placed that month: sure enough (`SETTLED`) and a series in the 90 days before. */
  placed: boolean;
}

/** One month's end, as known now. */
export interface NowMonth {
  /** 00:00 UTC of the month's last day, as the study fitted it (`eras.ts`). */
  at: number;
  /** "2018-03". */
  month: string;
  /** Every team with a series within half a year of the date, either way; the strongest first. */
  teams: NowPoint[];
}

/** 00:00 UTC of the last day of each month from `first`'s to `last`'s, both included. */
export function monthEnds(first: number, last: number): number[] {
  const out: number[] = [];
  const d = new Date(first);
  for (let y = d.getUTCFullYear(), m = d.getUTCMonth(); ; m++) {
    const at = Date.UTC(y, m + 1, 1) - DAY;
    if (at > last) break;
    if (at >= first) out.push(at);
  }
  return out;
}

const monthName = (at: number) => new Date(at).toISOString().slice(0, 7);

/**
 * The as-known-now history (RATINGS-V2.md §9.4, §7.5): at each month's end in `months`, one
 * two-sided fit over every result within the daily fit's reach either way, each weighted by its
 * distance, and each team read with `lineupAsOf` (the line-up it fielded last by then; null for
 * its own part alone). `results` in any order; `months` ascending.
 */
export function nowMonths(
  results: readonly SeriesPlayed[],
  options: Partial<StrengthOptions>,
  lineupAsOf: (team: string, at: number) => readonly string[] | null,
  months: readonly number[],
): NowMonth[] {
  const model = new Strengths({ ...options, twoSided: true });
  // Each team's days played, counted in whole days as the study did (`eras.ts`).
  const played = new Map<string, number[]>();
  for (const r of [...results].sort((x, y) => x.at - y.at)) {
    model.add(r);
    for (const t of r.teams) {
      const list = played.get(t) ?? [];
      list.push(Math.floor(r.at / DAY));
      played.set(t, list);
    }
  }
  /** The latest day played on or before `at` (a day), and the first after it. */
  const around = (team: string, at: number): [number, number] => {
    const list = played.get(team) ?? [];
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid]! <= at) lo = mid + 1;
      else hi = mid;
    }
    return [list[lo - 1] ?? -Infinity, list[lo] ?? Infinity];
  };
  const out: NowMonth[] = [];
  for (const at of months) {
    model.fit(at);
    const day = Math.floor(at / DAY);
    const teams: NowPoint[] = [];
    for (const s of model.strengths((t) => lineupAsOf(t, at))) {
      const [before, after] = around(s.team, day);
      if (day - before > NEAR && after - day > NEAR) continue;
      teams.push({
        team: s.team,
        rating: s.rating,
        deviation: s.deviation,
        placed: s.deviation < SETTLED && day - before < ERA_ACTIVE,
      });
    }
    teams.sort((x, y) => y.rating - x.rating || x.team.localeCompare(y.team));
    out.push({ at, month: monthName(at), teams });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Peaks and eras

/** A team's best year as known now: the span, and its mean rating over the months placed. */
export interface Peak {
  /** The first and last month-ends of the span. */
  from: number;
  to: number;
  rating: number;
}

/** Months of a year's span, and how many of them a team must be placed in. */
const SPAN = 12;
const SPAN_MIN = 9;

/**
 * RATINGS-V2.md §7.3: a team's peak, the best one-year average of its as-known-now rating
 * (Chessmetrics's 1-year peak, Sonas 2005): over every 12 consecutive month-ends, the mean of
 * its ratings in the months it was placed, where that is at least 9 of the 12. Undefined for a
 * team never placed so long. `points`: the team's months, ascending, `null` for none.
 */
export function peakOf(
  points: readonly { at: number; rating: number; placed: boolean }[],
  months: readonly number[],
): Peak | undefined {
  const byAt = new Map(points.filter((p) => p.placed).map((p) => [p.at, p.rating]));
  let best: Peak | undefined;
  for (let i = 0; i + SPAN <= months.length; i++) {
    let sum = 0;
    let n = 0;
    for (let k = i; k < i + SPAN; k++) {
      const r = byAt.get(months[k]!);
      if (r === undefined) continue;
      sum += r;
      n++;
    }
    if (n < SPAN_MIN) continue;
    const rating = sum / n;
    if (!best || rating > best.rating)
      best = { from: months[i]!, to: months[i + SPAN - 1]!, rating };
  }
  return best;
}

const sig = (x: number) => 1 / (1 + Math.exp(-x));

/** One of a game's most dominant 12-month spans (RATINGS-V2.md §7.5). */
export interface EraSpan {
  team: string;
  /** The first and last month-ends the team was in the top 10 within the span. */
  from: number;
  to: number;
  /** Its mean chance to win a map against the rest of each month's top 10 (a month out: 0.5). */
  dominance: number;
  /** Months of the 12 in the top 10. */
  months: number;
}

/** A team's longest unbroken run at #1, month-end to month-end. */
export interface EraRun {
  team: string;
  from: number;
  to: number;
  months: number;
}

/** A team's largest lead over #2 at a month's end. */
export interface EraLead {
  team: string;
  over: string;
  at: number;
  /** Points ahead. */
  lead: number;
  /** The chance to win a map against #2 at that lead. */
  chance: number;
}

/** The team at the top of a calendar year: #1 at the most of its month-ends. */
export interface EraYear {
  year: number;
  team: string;
  /** Month-ends it was #1 at, and how many of the year were read. */
  months: number;
  of: number;
  /** Teams #1 at just as many. */
  level?: string[];
}

export interface Eras {
  /** Who was #1 longest in each calendar year, the latest year first. */
  years: EraYear[];
  /** Each team's best span, the most dominant first. */
  spans: EraSpan[];
  /** Each team's longest run at #1, the longest first. */
  runs: EraRun[];
  /** Each team's largest lead over #2, the largest first. */
  leads: EraLead[];
}

/**
 * A game's eras from its as-known-now months (RATINGS-V2.md §7.5, the study's `eras.ts`): per
 * team-month in the top 10 of placed teams, dominance = the mean chance to win a map against the
 * other nine; per team, the best 12-month mean of it (in the top 10 in at least 9 of the 12, a
 * month outside counting 0.5); the longest unbroken run at #1; the largest lead over #2. Each
 * list holds a team once. Chances, not points: comparable across months, never across games.
 */
export function erasOf(months: readonly NowMonth[]): Eras {
  const top = months.map((m) => m.teams.filter((t) => t.placed));
  const dom = new Map<string, { at: number; d: number }[]>();
  months.forEach((m, k) => {
    const t10 = top[k]!.slice(0, 10);
    if (t10.length < 10) return;
    for (const a of t10) {
      let d = 0;
      for (const b of t10) if (b !== a) d += sig((a.rating - b.rating) / SCALE);
      const list = dom.get(a.team) ?? [];
      list.push({ at: m.at, d: d / 9 });
      dom.set(a.team, list);
    }
  });
  const spans: EraSpan[] = [];
  for (const [team, list] of dom) {
    let best: EraSpan | undefined;
    for (let i = 0; i < list.length; i++) {
      const start = list[i]!.at;
      // Twelve month-ends from this one: within 365 days, as the study counted them.
      const win = list.filter((x) => x.at >= start && x.at < start + 365 * DAY);
      if (win.length < SPAN_MIN) continue;
      const d = (win.reduce((s, x) => s + x.d, 0) + (SPAN - win.length) * 0.5) / SPAN;
      if (!best || d > best.dominance)
        best = { team, from: win[0]!.at, to: win.at(-1)!.at, dominance: d, months: win.length };
    }
    if (best) spans.push(best);
  }
  spans.sort((x, y) => y.dominance - x.dominance || x.team.localeCompare(y.team));

  // The team #1 at the most month-ends of each year; of two level, the one that ended it there.
  const firsts = new Map<number, { team: string; at: number }[]>();
  months.forEach((m, k) => {
    const first = top[k]![0];
    if (!first) return;
    const year = new Date(m.at).getUTCFullYear();
    firsts.set(year, [...(firsts.get(year) ?? []), { team: first.team, at: m.at }]);
  });
  const years = [...firsts]
    .map(([year, list]): EraYear => {
      const count = new Map<string, number>();
      for (const x of list) count.set(x.team, (count.get(x.team) ?? 0) + 1);
      const last = (team: string) => list.findLast((x) => x.team === team)!.at;
      const [team, n] = [...count].sort((a, b) => b[1] - a[1] || last(b[0]) - last(a[0]))[0]!;
      const level = [...count].filter(([id, m]) => m === n && id !== team).map(([id]) => id);
      return { year, team, months: n, of: list.length, ...(level.length && { level }) };
    })
    .sort((a, b) => b.year - a.year);

  const runs = new Map<string, EraRun>();
  const leads = new Map<string, EraLead>();
  let run: EraRun | undefined;
  months.forEach((m, k) => {
    const [first, second] = top[k]!;
    if (!first) {
      run = undefined;
      return;
    }
    run =
      run?.team === first.team
        ? { ...run, to: m.at, months: run.months + 1 }
        : { team: first.team, from: m.at, to: m.at, months: 1 };
    const was = runs.get(first.team);
    if (!was || run.months > was.months) runs.set(first.team, run);
    if (second) {
      const lead = first.rating - second.rating;
      const held = leads.get(first.team);
      if (!held || lead > held.lead)
        leads.set(first.team, {
          team: first.team,
          over: second.team,
          at: m.at,
          lead,
          chance: sig(lead / SCALE),
        });
    }
  });
  return {
    years,
    spans,
    runs: [...runs.values()].sort((x, y) => y.months - x.months || x.from - y.from),
    leads: [...leads.values()].sort((x, y) => y.lead - x.lead),
  };
}
