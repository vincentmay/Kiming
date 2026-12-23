/**
 * The models the study compares (docs/research/RATINGS.md, §4), each behind one small interface,
 * and the walk-forward runner (§3.2).
 *
 * The runner goes day by day. Before a day's series are added, every one of them is forecast
 * from the results of the days before it: that is what the site can show, since the ratings are
 * worked out once a day. Nothing a model is asked about has been shown to it.
 */

import type { Glicko } from "../../../packages/domain/src/rating.ts";
import { winChance } from "./glicko.ts";
import { overStrength } from "../../../packages/domain/src/predict/forecast.ts";
import { type LadderOptions, MapLadder } from "./ladder.ts";
import { seriesOutcome } from "../../../packages/domain/src/predict/series.ts";
import { type StrengthOptions, Strengths } from "../../../packages/domain/src/predict/strength.ts";
import { DAY, type Res } from "./data.ts";

export interface Prediction {
  /** The first side's chance to win the series (a draw, in a best of two, counts as neither). */
  p: number;
  /** Whether the model would show it plainly. */
  firm: boolean;
  spread?: number;
  /** The first side's edge on one map, on the logistic scale (mean), and its variance. */
  d?: number;
  v?: number;
}

export interface Model {
  name: string;
  predict(r: Res): Prediction;
  /** One day's results, after they have all been forecast. */
  add(day: readonly Res[]): void;
}

export interface Row {
  key: string;
  a: string;
  b: string;
  game: string;
  day: number;
  week: number;
  tier: string;
  bestOf: number;
  y: number;
  p: number;
  firm: boolean;
  spread?: number;
  d?: number;
  v?: number;
  /** Series each side had played before, within the data. */
  seenA: number;
  seenB: number;
}

/** Forecast every decided series from `from` on, feeding the model everything from the start. */
export function walk(model: Model, results: readonly Res[], from: number): Row[] {
  const rows: Row[] = [];
  const seen = new Map<string, number>();
  let i = 0;
  while (i < results.length) {
    const day = results[i]!.day;
    let j = i;
    while (j < results.length && results[j]!.day === day) j++;
    const today = results.slice(i, j);
    if (day >= from)
      for (const r of today) {
        if (r.winner === undefined) continue;
        const f = model.predict(r);
        rows.push({
          key: r.key,
          a: r.a,
          b: r.b,
          game: r.game,
          day,
          week: Math.floor((day + 3) / 7),
          tier: r.tier,
          bestOf: r.bestOf,
          y: r.winner === 0 ? 1 : 0,
          p: f.p,
          firm: f.firm,
          spread: f.spread,
          ...(f.d === undefined ? {} : { d: f.d, v: f.v }),
          seenA: seen.get(r.a) ?? 0,
          seenB: seen.get(r.b) ?? 0,
        });
      }
    model.add(today);
    for (const r of today) {
      seen.set(r.a, (seen.get(r.a) ?? 0) + 1);
      seen.set(r.b, (seen.get(r.b) ?? 0) + 1);
    }
    i = j;
  }
  return rows;
}

const startOfDay = (r: Res) => r.day * DAY;

function feed(ladder: MapLadder, day: readonly Res[]) {
  for (const r of day)
    ladder.add({ at: r.at, teams: [r.a, r.b], winner: r.winner, score: r.score, tier: r.tier });
}

/**
 * M0, what the site did before Kiming's strengths: Glicko-2 on whole series in weekly periods, the
 * chance from `winChance`, shown only when both deviations are under 110 and both teams played
 * within 180 days. The ladder below with these options does the same sums as
 * the site's did.
 */
export function production(): Model {
  const ladder = new MapLadder({
    unit: "series",
    periodDays: 7,
    tau: 0.5,
    startDeviation: 350,
    prior: "flat",
    tierWeight: {},
  });
  const start: Glicko = { rating: 1500, deviation: 350, volatility: 0.06 };
  return {
    name: "M0 production",
    predict(r) {
      const now = startOfDay(r);
      const a = ladder.rating(r.a, now);
      const b = ladder.rating(r.b, now);
      const p = winChance(a ?? start, b ?? start);
      const sure = (x: typeof a) => !!x && x.deviation < 110 && now - x.lastPlayed <= 180 * DAY;
      return {
        p,
        firm: sure(a) && sure(b),
        spread: Math.hypot((a ?? start).deviation, (b ?? start).deviation),
      };
    },
    add: (day) => feed(ladder, day),
  };
}

/** A ladder of the new kind with any options (§4.2–4.6). */
export function ladderModel(
  name: string,
  options: Partial<LadderOptions>,
): Model & { ladder: MapLadder } {
  const ladder = new MapLadder(options);
  return {
    name,
    ladder,
    predict(r) {
      const f = ladder.forecast(r.a, r.b, { bestOf: r.bestOf, now: startOfDay(r), tier: r.tier });
      // A best of two can be drawn; a decided one is scored on win against loss.
      const p = f.draw ? f.win / (f.win + f.loss) : f.win;
      return { p, firm: f.firm, spread: f.spread };
    },
    add: (day) => feed(ladder, day),
  };
}

/**
 * Elo in the manner of FiveThirtyEight (§2.1, §4.2): one number per team, moved after each map
 * by K times the surprise, with K larger the more a series was won by when `mov` is on. The
 * chance of a series comes from the chance of a map as for the ladder. Elo keeps no
 * uncertainty, so "firm" here means each side has played at least `firmAfter` series.
 */
export function elo(opts: {
  name: string;
  k: number;
  unit: "map" | "series";
  mov?: boolean;
  tierWeight?: Partial<Record<string, number>>;
  firmAfter?: number;
}): Model {
  const rating = new Map<string, number>();
  const played = new Map<string, number>();
  const pOf = (d: number) => 1 / (1 + 10 ** (-d / 400));
  return {
    name: opts.name,
    predict(r) {
      const d = (rating.get(r.a) ?? 1500) - (rating.get(r.b) ?? 1500);
      const pm = pOf(d);
      const o = seriesOutcome(pm, opts.unit === "map" ? r.bestOf : 1);
      const p = o.draw ? o.win / (o.win + o.loss) : o.win;
      const firm =
        (played.get(r.a) ?? 0) >= (opts.firmAfter ?? 10) &&
        (played.get(r.b) ?? 0) >= (opts.firmAfter ?? 10);
      return { p, firm };
    },
    add(day) {
      const moves = new Map<string, number>();
      for (const r of day) {
        const ra = rating.get(r.a) ?? 1500;
        const rb = rating.get(r.b) ?? 1500;
        const e = pOf(ra - rb);
        const w = opts.tierWeight?.[r.tier] ?? 1;
        let delta: number;
        if (opts.unit === "map") {
          const [sa, sb] = r.score;
          delta = opts.k * w * (sa - (sa + sb) * e);
        } else {
          const s = r.winner === 0 ? 1 : r.winner === 1 ? 0 : 0.5;
          let k = opts.k * w;
          if (opts.mov && r.winner !== undefined) {
            const margin = Math.abs(r.score[0] - r.score[1]);
            const lead = r.winner === 0 ? ra - rb : rb - ra;
            k *= (Math.log(margin + 1) * 2.2) / (lead * 0.001 + 2.2);
          }
          delta = k * (s - e);
        }
        moves.set(r.a, (moves.get(r.a) ?? 0) + delta);
        moves.set(r.b, (moves.get(r.b) ?? 0) - delta);
      }
      for (const [team, d] of moves) rating.set(team, (rating.get(team) ?? 1500) + d);
      for (const r of day) {
        played.set(r.a, (played.get(r.a) ?? 0) + 1);
        played.set(r.b, (played.get(r.b) ?? 0) + 1);
      }
    },
  };
}

/**
 * Bradley–Terry fitted afresh every day to every map so far, each weighted by how long ago it
 * was played (half-life `halfLife` days), with a normal prior that pulls every team towards
 * the middle (§2.3, §4.5). A smoother rather than a filter: like TrueSkill Through Time it lets
 * later results inform the reading of earlier ones. Strengths are on Glicko-2's own scale; the
 * chance averages over each team's uncertainty from the curvature of the fit.
 */
export function bradleyTerry(opts: {
  name: string;
  halfLife: number;
  priorSd: number;
  sweeps?: number;
  firm?: number;
}): Model {
  const games: { a: number; b: number; wa: number; wb: number; day: number }[] = [];
  const ids = new Map<string, number>();
  let theta: number[] = [];
  let curvature: number[] = [];
  let fittedFor = -1;
  const id = (t: string) => {
    let i = ids.get(t);
    if (i === undefined) {
      i = ids.size;
      ids.set(t, i);
      theta.push(0);
      curvature.push(1 / opts.priorSd ** 2);
    }
    return i;
  };
  const fit = (today: number) => {
    const n = ids.size;
    const prior = 1 / opts.priorSd ** 2;
    const lambda = Math.LN2 / opts.halfLife;
    const weights = games.map((g) => Math.exp(-lambda * (today - g.day)));
    for (let sweep = 0; sweep < (opts.sweeps ?? 4); sweep++) {
      const grad = new Float64Array(n);
      const hess = new Float64Array(n).fill(prior);
      for (let t = 0; t < n; t++) grad[t] = -prior * theta[t]!;
      for (let k = 0; k < games.length; k++) {
        const g = games[k]!;
        const w = weights[k]!;
        if (w < 1e-4) continue;
        const p = 1 / (1 + Math.exp(-(theta[g.a]! - theta[g.b]!)));
        const m = g.wa + g.wb;
        const r = w * (g.wa - m * p);
        const h = w * m * p * (1 - p);
        grad[g.a]! += r;
        grad[g.b]! -= r;
        hess[g.a]! += h;
        hess[g.b]! += h;
      }
      // One Newton step per team on its own, all at once (a Jacobi sweep), damped for safety.
      for (let t = 0; t < n; t++) theta[t] = theta[t]! + (0.8 * grad[t]!) / hess[t]!;
      curvature = Array.from(hess);
    }
  };
  const SCALE = 173.7178;
  return {
    name: opts.name,
    predict(r) {
      if (fittedFor !== r.day) {
        fit(r.day);
        fittedFor = r.day;
      }
      const ia = ids.get(r.a);
      const ib = ids.get(r.b);
      const g = (i: number | undefined): Glicko => ({
        rating: 1500 + SCALE * (i === undefined ? 0 : theta[i]!),
        deviation: SCALE * Math.sqrt(1 / (i === undefined ? 1 / opts.priorSd ** 2 : curvature[i]!)),
        volatility: 0,
      });
      const a = g(ia);
      const b = g(ib);
      const o = overStrength(a, b, (p) => seriesOutcome(p, r.bestOf).win);
      const d = overStrength(a, b, (p) => seriesOutcome(p, r.bestOf).draw);
      const p = d ? o / (1 - d) : o;
      const spread = Math.hypot(a.deviation, b.deviation);
      return { p, firm: spread < (opts.firm ?? 160), spread };
    },
    add(day) {
      for (const r of day) {
        const [sa, sb] = r.score;
        if (sa + sb === 0) continue;
        games.push({ a: id(r.a), b: id(r.b), wa: sa, wb: sb, day: r.day });
      }
    },
  };
}

/**
 * The ladder with Platt scaling on top (§4.8): the forecast's log-odds stretched by `stretch`,
 * fitted on the tuning window. Below 1 the forecasts are pulled towards even.
 */
export function stretched(model: Model, stretch: number, name: string): Model {
  return {
    name,
    predict(r) {
      const f = model.predict(r);
      const p = Math.min(1 - 1e-9, Math.max(1e-9, f.p));
      return { ...f, p: 1 / (1 + Math.exp(-stretch * Math.log(p / (1 - p)))) };
    },
    add: (day) => model.add(day),
  };
}

/**
 * The strengths of `strength.ts` (§4.5–4.7), refitted every day from the results before it,
 * each fit starting from the day before's. With `lineups`, each side's players that day.
 */
export function strengthModel(
  name: string,
  options: Partial<StrengthOptions>,
  lineupAt?: (team: string, day: number) => string[] | undefined,
): Model & { model: Strengths } {
  const model = new Strengths(options);
  let fitted = -1;
  return {
    name,
    model,
    predict(r) {
      if (fitted !== r.day) {
        model.fit(r.day * DAY);
        fitted = r.day;
      }
      const lineups = lineupAt
        ? ([lineupAt(r.a, r.day), lineupAt(r.b, r.day)] as const)
        : undefined;
      const f = model.forecast(r.a, r.b, {
        bestOf: r.bestOf,
        now: r.day * DAY,
        tier: r.tier,
        lineups,
      });
      const p = f.draw ? f.win / (f.win + f.loss) : f.win;
      return { p, firm: f.firm, spread: f.spread };
    },
    add(day) {
      for (const r of day)
        model.add({
          at: r.at,
          teams: [r.a, r.b],
          score: r.score,
          winner: r.winner,
          tier: r.tier,
          lineups: lineupAt ? [lineupAt(r.a, r.day), lineupAt(r.b, r.day)] : undefined,
        });
    },
  };
}
