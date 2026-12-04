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
  const team = (ids: string[], day: number) => {
    const bs = ids.map((i) => get(i, day));
    return { bs, mu: bs.reduce((s, b) => s + b.mu, 0), v: bs.reduce((s, b) => s + b.v, 0), n: bs.length };
  };
  const pMap = (a: ReturnType<typeof team>, b: ReturnType<typeof team>) => {
    if (o.kind === "trueskill") {
      const c = Math.sqrt(a.v + b.v + (a.n + b.n) * o.beta ** 2);
      return Phi((a.mu - b.mu) / c);
    }
    if (o.kind === "wenglin") {
      const c = Math.sqrt(a.v + b.v + 2 * o.beta ** 2);
      return 1 / (1 + Math.exp(-(a.mu - b.mu) / c));
    }
    // Kalman: the predictive chance, the variance damping the slope (as Glicko's g(φ)).
    const s = o.scale ?? 1;
    const g = 1 / Math.sqrt(1 + (3 * (a.v + b.v)) / (Math.PI ** 2 * s * s));
    return 1 / (1 + Math.exp(-(g * (a.mu - b.mu)) / s));
  };
  /** One map won by `w` against `l`. */
  const update = (w: ReturnType<typeof team>, l: ReturnType<typeof team>) => {
    if (o.kind === "trueskill") {
      const c2 = w.v + l.v + (w.n + l.n) * o.beta ** 2;
      const c = Math.sqrt(c2);
      const t = (w.mu - l.mu) / c;
      const v = phi(t) / Math.max(Phi(t), 1e-12);
      const ww = v * (v + t);
      for (const b of w.bs) {
        b.mu += (b.v / c) * v;
        b.v *= Math.max(1 - (b.v / c2) * ww, 1e-4);
      }
      for (const b of l.bs) {
        b.mu -= (b.v / c) * v;
        b.v *= Math.max(1 - (b.v / c2) * ww, 1e-4);
      }
    } else if (o.kind === "wenglin") {
      const c2 = w.v + l.v + 2 * o.beta ** 2;
      const c = Math.sqrt(c2);
      const p = 1 / (1 + Math.exp(-(w.mu - l.mu) / c));
      const kappa = o.kappa ?? 1e-4;
      // Ω = σ²/c · (s − p_side): the winner gains σ²/c · (1 − p), the loser loses σ²/c · (1 − p).
      // δ = γ · σ²/c² · p(1 − p) with γ = σ_side / c; a player's share of both is σ_i² / σ_side².
      for (const [side, sign] of [
        [w, 1],
        [l, -1],
      ] as const) {
        const omega = sign * (side.v / c) * (1 - p);
        const delta = (Math.sqrt(side.v) / c) * (side.v / c2) * p * (1 - p);
        for (const b of side.bs) {
          const share = b.v / side.v;
          b.mu += share * omega;
          b.v *= Math.max(1 - share * delta, kappa);
        }
      }
    } else {
      const s = o.scale ?? 1;
      const vs = w.v + l.v;
      const p = 1 / (1 + Math.exp(-(w.mu - l.mu) / s));
      // vSKF (Szczecinski & Tihon 2023, eq. for the logistic model): gradient step scaled by the
      // variance, variance shrunk by the Fisher information.
      const info = (p * (1 - p)) / (s * s);
      const denom = 1 + vs * info;
      for (const b of w.bs) {
        b.mu += ((b.v / s) * (1 - p)) / denom;
        b.v = b.v * (1 - (b.v * info) / denom);
      }
      for (const b of l.bs) {
        b.mu -= ((b.v / s) * (1 - p)) / denom;
        b.v = b.v * (1 - (b.v * info) / denom);
      }
    }
  };
  return {
    name: o.name,
    predict(r) {
      const a = team(sideIds(r.a, r.day), r.day);
      const b = team(sideIds(r.b, r.day), r.day);
      const o2 = seriesOutcome(pMap(a, b), r.bestOf);
      return { p: o2.draw ? o2.win / (o2.win + o2.loss) : o2.win, firm: true, spread: Math.sqrt(a.v + b.v) };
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
