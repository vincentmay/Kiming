/**
 * Online ("filter") rating models for the v2 comparison (RATINGS-V2.md §4), written out here
 * so that no library is needed. Each rates every map as a game and turns the chance of a map
 * into the chance of a series with `seriesOutcome`, like the shipped model.
 *
 * - TrueSkill (Herbrich, Minka & Graepel 2006): Gaussian skills, a team's performance the sum
 *   of its players', a probit link; uncertainty grows by τ² per day away.
 * - Weng–Lin, Bradley–Terry "full pair" (Weng & Lin 2011, the OpenSkill model): the same moment
 *   updates with a logistic link.
 * - A simplified Kalman filter (Szczecinski & Tihon 2023, vSKF): one mean and one variance per
 *   team, a logistic link, variance growing by ε per day, updated after every map.
 *
 * With `players`, a side is the sum (TrueSkill) or sum (Weng–Lin) of its players' skills, each
 * player carrying their own skill from team to team; a side whose line-up is not known is
 * rated as its team id alone.
 */

import { seriesOutcome } from "../../../../packages/domain/src/predict/series.ts";
import type { Model } from "../models.ts";
import { type Res2, lineupAt } from "./common.ts";

interface Belief {
  mu: number;
  v: number;
  last: number;
}

const SQRT2 = Math.SQRT2;
function erf(x: number): number {
  // Abramowitz & Stegun 7.1.26, |error| < 1.5e-7
  const s = Math.sign(x);
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-ax * ax);
  return s * y;
}
export const Phi = (x: number) => 0.5 * (1 + erf(x / SQRT2));
export const phi = (x: number) => Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);

export interface FilterOptions {
  name: string;
  kind: "trueskill" | "wenglin" | "kalman";
  /** Prior mean/variance of a newcomer (per player, or per team). */
  mu0?: number;
  sigma0: number;
  /** Performance noise per player (TrueSkill, Weng–Lin); unused by the Kalman filter. */
  beta: number;
  /** Variance added per day of time (τ² per day). */
  tau2PerDay: number;
  players?: boolean;
  /** Weng–Lin's floor on the variance's shrink factor. */
  kappa?: number;
  /** Kalman: the scale of the logistic link; a step size multiplier. */
  scale?: number;
}

export function filterModel(o: FilterOptions): Model {
  const beliefs = new Map<string, Belief>();
  const mu0 = o.mu0 ?? 0;
  const get = (id: string, day: number): Belief => {
    let b = beliefs.get(id);
    if (!b) {
      b = { mu: mu0, v: o.sigma0 ** 2, last: day };
      beliefs.set(id, b);
    }
    if (day > b.last) {
      b.v = Math.min(o.sigma0 ** 2, b.v + o.tau2PerDay * (day - b.last));
      b.last = day;
    }
    return b;
  };
  const sideIds = (team: string, day: number): string[] => {
    if (!o.players) return [team];
    const who = lineupAt(team, day);
    return who?.length ? who : [team];
  };
  /**
   * A side: its players (or its team id), each counted with weight a = 1/n, so a side is the mean
   * of its players (TrueSkill with partial play, Herbrich et al. 2006 §3). A sum would make a
   * line-up of ten (main and academy listed together) twice as strong as one of five.
   */
  const team = (ids: string[], day: number) => {
    const bs = ids.map((i) => get(i, day));
    const a = 1 / bs.length;
    return {
      bs,
      a,
      mu: a * bs.reduce((s, b) => s + b.mu, 0),
      v: a * a * bs.reduce((s, b) => s + b.v, 0),
    };
  };
  type Side = ReturnType<typeof team>;
  const pMap = (a: Side, b: Side) => {
    if (o.kind === "trueskill") return Phi((a.mu - b.mu) / Math.sqrt(a.v + b.v + 2 * o.beta ** 2));
    if (o.kind === "wenglin")
      return 1 / (1 + Math.exp(-(a.mu - b.mu) / Math.sqrt(a.v + b.v + 2 * o.beta ** 2)));
    // Kalman: the predictive chance, the variance damping the slope (as Glicko's g(φ)).
    const s = o.scale ?? 1;
    const g = 1 / Math.sqrt(1 + (3 * (a.v + b.v)) / (Math.PI ** 2 * s * s));
    return 1 / (1 + Math.exp(-(g * (a.mu - b.mu)) / s));
  };
  /** One map won by `w` against `l`. Each player moves by its weight a and its own variance. */
  const update = (w: Side, l: Side) => {
    const move = (side: Side, sign: 1 | -1, dMu: number, dV: number, floor: number) => {
      for (const b of side.bs) {
        b.mu += sign * side.a * b.v * dMu;
        b.v *= Math.max(1 - side.a * side.a * b.v * dV, floor);
      }
    };
    if (o.kind === "trueskill") {
      const c2 = w.v + l.v + 2 * o.beta ** 2;
      const c = Math.sqrt(c2);
      const t = (w.mu - l.mu) / c;
      const v = phi(t) / Math.max(Phi(t), 1e-12);
      const ww = v * (v + t);
      // μ_i ± a σ_i²/c · v;  σ_i² × (1 − a² σ_i²/c² · w)
      move(w, 1, v / c, ww / c2, 1e-4);
      move(l, -1, v / c, ww / c2, 1e-4);
    } else if (o.kind === "wenglin") {
      const c2 = w.v + l.v + 2 * o.beta ** 2;
      const c = Math.sqrt(c2);
      const p = 1 / (1 + Math.exp(-(w.mu - l.mu) / c));
      const kappa = o.kappa ?? 1e-4;
      // Ω = σ²/c · (s − p) and δ = γ σ²/c² p(1 − p), γ = σ_side/c (Weng & Lin 2011, Alg. 1).
      move(w, 1, (1 - p) / c, ((Math.sqrt(w.v) / c) * p * (1 - p)) / c2, kappa);
      move(l, -1, (1 - p) / c, ((Math.sqrt(l.v) / c) * p * (1 - p)) / c2, kappa);
    } else {
      const s = o.scale ?? 1;
      const p = 1 / (1 + Math.exp(-(w.mu - l.mu) / s));
      // vSKF (Szczecinski & Tihon 2023): a gradient step scaled by the variance; the variance
      // shrunk by the Fisher information.
      const info = (p * (1 - p)) / (s * s);
      const denom = 1 + (w.v + l.v) * info;
      move(w, 1, (1 - p) / s / denom, info / denom, 1e-6);
      move(l, -1, (1 - p) / s / denom, info / denom, 1e-6);
    }
  };
  return {
    name: o.name,
    predict(r) {
      const a = team(sideIds(r.a, r.day), r.day);
      const b = team(sideIds(r.b, r.day), r.day);
      const o2 = seriesOutcome(pMap(a, b), r.bestOf);
      return {
        p: o2.draw ? o2.win / (o2.win + o2.loss) : o2.win,
        firm: true,
        spread: Math.sqrt(a.v + b.v),
        d: (a.mu - b.mu) / (o.kind === "kalman" ? (o.scale ?? 1) : 1),
        v: a.v + b.v,
      };
    },
    add(day) {
      for (const r of day as Res2[]) {
        const [sa, sb] = r.score;
        let wa = sa;
        let wb = sb;
        if (wa + wb === 0) {
          if (r.winner === 0) wa = 1;
          else if (r.winner === 1) wb = 1;
          else continue;
        }
        const A = sideIds(r.a, r.day);
        const B = sideIds(r.b, r.day);
        // Maps in alternating order (the order is not known), the series' result decided last.
        const seq: (0 | 1)[] = [];
        let x = wa;
        let y = wb;
        while (x + y > 0) {
          if (x > 0 && (x >= y || y === 0)) {
            seq.push(0);
            x--;
          }
          if (y > 0) {
            seq.push(1);
            y--;
          }
        }
        for (const s of seq) {
          const ta = team(A, r.day);
          const tb = team(B, r.day);
          if (s === 0) update(ta, tb);
          else update(tb, ta);
        }
      }
    },
  };
}
