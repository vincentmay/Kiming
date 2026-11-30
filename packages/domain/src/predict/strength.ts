/**
 * Kiming's team strengths: a Bradley–Terry model of every map played, fitted afresh to the
 * whole record, with older maps counting for less.
 *
 * Research: docs/research/RATINGS.md. The study backtested this against the Glicko-2 ratings
 * of `rating.ts` and against Elo, on two years of CS2, League and Rocket League results, and
 * this model won on every game (§6). `STRENGTH_MODEL` holds the settings it chose (§7).
 *
 * The model (§2.3, §4.5). Each side of a map has a strength θ; it wins the map with chance
 * 1 / (1 + e^-(θ_a − θ_b)) (Bradley & Terry 1952; Zermelo 1929). A side's strength is its
 * team's own part plus, where Kiming knows who played (§4.7), the average of its players' parts.
 * The parts are found together as the most likely values given every map so far, each map
 * weighted by e^(−age · ln 2 / half-life) so that a team's form of last month counts more than
 * that of last year (Dixon & Coles 1997), and each part pulled towards a middle by a normal
 * prior so that a team with few maps stays near it. The middle of a team's part is where the
 * teams of its usual tier stand (§4.6), worked out in the same fit (an empirical Bayes
 * hierarchy, after Glickman 1999 §5 and Gelman et al. 2013 ch. 5). How sure each strength is
 * comes from the curvature of the fit at its peak (a Laplace approximation).
 *
 * Unlike Glicko or Elo, which carry a rating forward result by result and never revisit one,
 * the fit reads the whole record at once: a later meeting between two regions' teams also
 * corrects the regions' earlier results against each other. That is the same reason
 * TrueSkill Through Time (Dangauthier et al. 2007) beats TrueSkill.
 *
 * Nothing here reads or writes anything; the work is small sums over arrays.
 */

import {
  FIRM,
  type Forecast,
  RECENT,
  SCALE,
  TIERS,
  type Tier,
  forecastOf,
  tierOf,
} from "./forecast.ts";

const DAY = 24 * 60 * 60 * 1000;

export interface StrengthOptions {
  /** §4.5: after how many days a map counts for half. */
  halfLife: number;
  /** §4.5: how far, on the logistic scale, a team's own part may stray from its tier's middle. */
  teamSd: number;
  /** §4.7: how far a player's part may stray from 0; 0 leaves players out. */
  playerSd: number;
  /** §4.6: whether a team's middle is where its tier stands (true) or 0 for all (false). */
  tierPrior: boolean;
  /** §4.3: how much a map of each tier counts; 1 where not said. */
  tierWeight: Partial<Record<Tier, number>>;
  /** §5: below which spread, both deviations together on the familiar scale, a chance is firm. */
  firm: number;
  /** §5: a team not seen for this long gets no firm chance. */
  recent: number;
  /** When the fit has settled: the largest step of any part, on the logistic scale. */
  tolerance: number;
  /** Newton steps at most; from the last fit one or two are enough, from nothing about ten. */
  maxSteps: number;
}

/** The settings the study chose (RATINGS.md §7). */
export const STRENGTH_MODEL: StrengthOptions = {
  halfLife: 120,
  teamSd: 1,
  playerSd: 2,
  tierPrior: true,
  tierWeight: {},
  firm: FIRM,
  recent: RECENT,
  tolerance: 1e-5,
  maxSteps: 50,
};

/** One finished series. Maps are what is counted; a series without a map score counts as one. */
export interface SeriesPlayed {
  at: number;
  teams: readonly [string, string];
  score?: readonly number[];
  /** 0 or 1; absent for a draw. */
  winner?: number;
  tier?: string;
  /** Who played for each side, by player id, where known. */
  lineups?: readonly [readonly string[] | undefined, readonly string[] | undefined];
}

/** A team's strength on the familiar scale: 1500 in the middle, 173.7 points to one logit. */
export interface Strength {
  team: string;
  rating: number;
  deviation: number;
  /** Maps counted, each at its weight: how much the strength rests on. */
  weight: number;
  series: number;
  lastPlayed: number;
}

export interface PlayerStrength {
  player: string;
  /** The player's part, in points on the familiar scale: + is better than the average player. */
  rating: number;
  deviation: number;
  weight: number;
}

interface Rec {
  a: number;
  b: number;
  wa: number;
  wb: number;
  at: number;
  tier: number;
  la: Int32Array;
  lb: Int32Array;
}

/**
 * Strengths of one game. Results are added in any order; `fit` works them out as of a moment,
 * from the results before it. Each fit starts from the last one, so refitting day after day
 * is quick.
 */
export class Strengths {
  readonly options: StrengthOptions;
  private teams = new Map<string, number>();
  private teamIds: string[] = [];
  private players = new Map<string, number>();
  private playerIds: string[] = [];
  private recs: Rec[] = [];
  private lastLineup: Int32Array[] = [];
  private lastPlayed: number[] = [];
  private series: number[] = [];
  private gamma = new Float64Array(0);
  private beta = new Float64Array(0);
  private hGamma = new Float64Array(0);
  private hBeta = new Float64Array(0);
  private wTeam = new Float64Array(0);
  private wPlayer = new Float64Array(0);
  private home = new Int8Array(0);
  private middle = new Float64Array(TIERS.length);
  private hMiddle = new Float64Array(TIERS.length);
  private fittedAt: number | undefined;

  constructor(options: Partial<StrengthOptions> = {}) {
    this.options = { ...STRENGTH_MODEL, ...options };
  }

  private team(id: string): number {
    let i = this.teams.get(id);
    if (i === undefined) {
      i = this.teamIds.length;
      this.teams.set(id, i);
      this.teamIds.push(id);
      this.lastLineup.push(new Int32Array(0));
      this.lastPlayed.push(-Infinity);
      this.series.push(0);
    }
    return i;
  }

  private player(id: string): number {
    let i = this.players.get(id);
    if (i === undefined) {
      i = this.playerIds.length;
      this.players.set(id, i);
      this.playerIds.push(id);
    }
    return i;
  }

  private lineup(ids: readonly string[] | undefined): Int32Array {
    if (!ids?.length || this.options.playerSd <= 0) return new Int32Array(0);
    return Int32Array.from(ids, (p) => this.player(p));
  }

  add(s: SeriesPlayed): void {
    const [ta, tb] = s.teams;
    if (ta === tb) return;
    const a = this.team(ta);
    const b = this.team(tb);
    let [wa = 0, wb = 0] = s.score ?? [];
    if (wa + wb === 0) {
      if (s.winner === 0) wa = 1;
      else if (s.winner === 1) wb = 1;
      else return;
    }
    const la = this.lineup(s.lineups?.[0]);
    const lb = this.lineup(s.lineups?.[1]);
    const tier = TIERS.indexOf(tierOf(s.tier) ?? "d");
    this.recs.push({ a, b, wa, wb, at: s.at, tier, la, lb });
    for (const [t, l] of [
      [a, la],
      [b, lb],
    ] as const) {
      if (s.at >= this.lastPlayed[t]!) {
        if (l.length) this.lastLineup[t] = l;
        this.lastPlayed[t] = s.at;
      }
      this.series[t]!++;
    }
  }

  private grow() {
    const n = this.teamIds.length;
    const m = this.playerIds.length;
    if (this.gamma.length < n) {
      const g = new Float64Array(n);
      g.set(this.gamma);
      this.gamma = g;
    }
    if (this.beta.length < m) {
      const b = new Float64Array(m);
      b.set(this.beta);
      this.beta = b;
    }
  }

  /**
   * Work the strengths out as of `now`, from the results before it: the most likely parts
   * given every map, found by Newton's method with each step solved by preconditioned
   * conjugate gradients (Nocedal & Wright 2006, ch. 7). The problem is convex, so the answer is
   * one and the same whether the fit starts from the last one or from nothing; starting from the
   * last makes it a step or two.
   */
  fit(now: number): void {
    this.grow();
    const o = this.options;
    const n = this.teamIds.length;
    const m = this.playerIds.length;
    const K = TIERS.length;
    const size = n + m + K;
    const lambda = Math.LN2 / (o.halfLife * DAY);
    const recs = this.recs.filter((r) => r.at < now);
    const R = recs.length;
    const weights = Float64Array.from(
      recs,
      (r) => Math.exp(-lambda * (now - r.at)) * (o.tierWeight[TIERS[r.tier]!] ?? 1),
    );
    const precT = 1 / (o.teamSd * o.teamSd);
    const precP = o.playerSd > 0 ? 1 / (o.playerSd * o.playerSd) : 0;
    // A tier's middle is held to 0 as firmly as a team to its middle: as if one more team of
    // the tier stood at 0.
    const precM = precT;
    const tiered = o.tierPrior;

    // Each team's usual tier: the one most of its weighted maps were played at.
    const byTier = new Float64Array(n * K);
    const wTeam = new Float64Array(n);
    const wPlayer = new Float64Array(m);
    for (let k = 0; k < R; k++) {
      const r = recs[k]!;
      const w = weights[k]! * (r.wa + r.wb);
      byTier[r.a * K + r.tier]! += w;
      byTier[r.b * K + r.tier]! += w;
      wTeam[r.a]! += w;
      wTeam[r.b]! += w;
      for (const p of r.la) wPlayer[p]! += w / r.la.length;
      for (const p of r.lb) wPlayer[p]! += w / r.lb.length;
    }
    const home = new Int8Array(n);
    for (let t = 0; t < n; t++) {
      let best = K - 1;
      for (let k = 0; k < K; k++) if (byTier[t * K + k]! > byTier[t * K + best]!) best = k;
      home[t] = best;
    }

    // All parts in one vector: teams, then players, then the tiers' middles.
    const x = new Float64Array(size);
    x.set(this.gamma.subarray(0, n), 0);
    x.set(this.beta.subarray(0, m), n);
    if (tiered) x.set(this.middle, n + m);

    const sideOf = (v: Float64Array, t: number, l: Int32Array) => {
      let s = v[t]!;
      if (l.length) {
        let sum = 0;
        for (const q of l) sum += v[n + q]!;
        s += sum / l.length;
      }
      return s;
    };
    const curv = new Float64Array(R);

    /** The objective (minus the log posterior), its gradient, and each map's curvature. */
    const evaluate = (v: Float64Array, grad?: Float64Array): number => {
      let f = 0;
      grad?.fill(0);
      for (let k = 0; k < R; k++) {
        const r = recs[k]!;
        const w = weights[k]!;
        const d = sideOf(v, r.a, r.la) - sideOf(v, r.b, r.lb);
        // −log σ(d) and −log σ(−d), computed without overflow.
        const softA = d > 0 ? Math.log1p(Math.exp(-d)) : -d + Math.log1p(Math.exp(d));
        const softB = softA + d;
        f += w * (r.wa * softA + r.wb * softB);
        if (!grad) continue;
        const p = 1 / (1 + Math.exp(-d));
        const total = r.wa + r.wb;
        const res = w * (total * p - r.wa);
        curv[k] = w * total * p * (1 - p);
        grad[r.a]! += res;
        grad[r.b]! -= res;
        for (const q of r.la) grad[n + q]! += res / r.la.length;
        for (const q of r.lb) grad[n + q]! -= res / r.lb.length;
      }
      for (let t = 0; t < n; t++) {
        const gap = v[t]! - (tiered ? v[n + m + home[t]!]! : 0);
        f += 0.5 * precT * gap * gap;
        if (grad) {
          grad[t]! += precT * gap;
          if (tiered) grad[n + m + home[t]!]! -= precT * gap;
        }
      }
      for (let q = 0; q < m; q++) {
        f += 0.5 * precP * v[n + q]! ** 2;
        if (grad) grad[n + q]! += precP * v[n + q]!;
      }
      if (tiered)
        for (let k = 0; k < K; k++) {
          f += 0.5 * precM * v[n + m + k]! ** 2;
          if (grad) grad[n + m + k]! += precM * v[n + m + k]!;
        }
      return f;
    };

    /** The curvature (Hessian) times a vector, from the maps' curvatures of the last evaluate. */
    const times = (v: Float64Array, out: Float64Array) => {
      out.fill(0);
      for (let k = 0; k < R; k++) {
        const r = recs[k]!;
        const hs = curv[k]! * (sideOf(v, r.a, r.la) - sideOf(v, r.b, r.lb));
        out[r.a]! += hs;
        out[r.b]! -= hs;
        for (const q of r.la) out[n + q]! += hs / r.la.length;
        for (const q of r.lb) out[n + q]! -= hs / r.lb.length;
      }
      for (let t = 0; t < n; t++) {
        const gap = v[t]! - (tiered ? v[n + m + home[t]!]! : 0);
        out[t]! += precT * gap;
        if (tiered) out[n + m + home[t]!]! -= precT * gap;
      }
      for (let q = 0; q < m; q++) out[n + q]! += precP * v[n + q]!;
      if (tiered) for (let k = 0; k < K; k++) out[n + m + k]! += precM * v[n + m + k]!;
      // Middles of a fit without them stay where they are: give them a curvature of one.
      if (!tiered) for (let k = 0; k < K; k++) out[n + m + k] = v[n + m + k]!;
    };

    /** The diagonal of the curvature, for the preconditioner and for how sure each part is. */
    const diagonal = () => {
      const dg = new Float64Array(size);
      const mm = new Float64Array(m);
      for (let k = 0; k < R; k++) {
        const r = recs[k]!;
        const h = curv[k]!;
        dg[r.a]! += h;
        dg[r.b]! += h;
        const na = r.la.length;
        const nb = r.lb.length;
        for (const q of r.la) {
          dg[n + q]! += h / (na * na);
          mm[q]! += h / na;
        }
        for (const q of r.lb) {
          dg[n + q]! += h / (nb * nb);
          mm[q]! += h / nb;
        }
      }
      for (let t = 0; t < n; t++) {
        dg[t]! += precT;
        if (tiered) dg[n + m + home[t]!]! += precT;
      }
      for (let q = 0; q < m; q++) {
        dg[n + q]! += precP;
        mm[q]! += precP;
      }
      for (let k = 0; k < K; k++) dg[n + m + k]! += tiered ? precM : 1;
      return { dg, mm };
    };

    const grad = new Float64Array(size);
    const step = new Float64Array(size);
    const res = new Float64Array(size);
    const z = new Float64Array(size);
    const dir = new Float64Array(size);
    const hd = new Float64Array(size);
    const trial = new Float64Array(size);
    let f = evaluate(x, grad);
    for (let iter = 0; iter < o.maxSteps; iter++) {
      const { dg } = diagonal();
      // Solve (curvature) · step = −gradient by preconditioned conjugate gradients.
      step.fill(0);
      for (let i = 0; i < size; i++) {
        res[i] = -grad[i]!;
        z[i] = res[i]! / dg[i]!;
        dir[i] = z[i]!;
      }
      let rz = 0;
      let rr0 = 0;
      for (let i = 0; i < size; i++) {
        rz += res[i]! * z[i]!;
        rr0 += res[i]! * res[i]!;
      }
      for (let cg = 0; cg < 250 && rr0 > 0; cg++) {
        times(dir, hd);
        let dHd = 0;
        for (let i = 0; i < size; i++) dHd += dir[i]! * hd[i]!;
        if (dHd <= 0) break;
        const alpha = rz / dHd;
        let rr = 0;
        for (let i = 0; i < size; i++) {
          step[i]! += alpha * dir[i]!;
          res[i]! -= alpha * hd[i]!;
          rr += res[i]! * res[i]!;
        }
        if (rr < 1e-10 * rr0) break;
        let rzNext = 0;
        for (let i = 0; i < size; i++) {
          z[i] = res[i]! / dg[i]!;
          rzNext += res[i]! * z[i]!;
        }
        const beta = rzNext / rz;
        rz = rzNext;
        for (let i = 0; i < size; i++) dir[i] = z[i]! + beta * dir[i]!;
      }
      // Backtrack until the objective falls enough (Armijo).
      let slope = 0;
      for (let i = 0; i < size; i++) slope += grad[i]! * step[i]!;
      let t = 1;
      let next = f;
      for (let tries = 0; tries < 30; tries++) {
        for (let i = 0; i < size; i++) trial[i] = x[i]! + t * step[i]!;
        next = evaluate(trial);
        if (next <= f + 1e-4 * t * slope) break;
        t /= 2;
      }
      let biggest = 0;
      for (let i = 0; i < size; i++) biggest = Math.max(biggest, Math.abs(t * step[i]!));
      x.set(trial);
      f = evaluate(x, grad);
      if (biggest < o.tolerance) break;
    }

    const { dg, mm } = diagonal();
    this.gamma = x.slice(0, n);
    this.beta = x.slice(n, n + m);
    this.middle = tiered ? x.slice(n + m) : new Float64Array(K);
    this.hMiddle = tiered ? dg.slice(n + m) : new Float64Array(K);
    this.hGamma = dg.slice(0, n);
    // A player's sureness is the information of their team's maps shared among its players
    // (each gets h/n of a map of curvature h), not the h/n² of the exact diagonal, which would
    // count teammates who always play together as if nothing at all were known of each.
    this.hBeta = mm;
    this.wTeam = wTeam;
    this.wPlayer = wPlayer;
    this.home = home;
    this.fittedAt = now;
  }

  /** A side's strength and how unsure it is, on the logistic scale. */
  private side(team: string, lineup?: readonly string[], tier?: string) {
    const t = this.teams.get(team);
    const o = this.options;
    const fresh = () => {
      const k = TIERS.indexOf(tierOf(tier) ?? "d");
      return { mean: o.tierPrior ? this.middle[k]! : 0, variance: o.teamSd * o.teamSd };
    };
    const base =
      t === undefined || t >= this.hGamma.length
        ? fresh()
        : {
            mean: this.gamma[t]!,
            variance: 1 / this.hGamma[t]!,
          };
    const players =
      lineup?.length && o.playerSd > 0
        ? lineup.map((p) => this.players.get(p))
        : t !== undefined
          ? [...(this.lastLineup[t] ?? [])]
          : [];
    if (!players.length || o.playerSd <= 0) return base;
    let mean = 0;
    let variance = 0;
    for (const q of players) {
      const known = q !== undefined && q < this.hBeta.length && this.hBeta[q]! > 0;
      mean += known ? this.beta[q]! : 0;
      variance += known ? 1 / this.hBeta[q]! : o.playerSd * o.playerSd;
    }
    const n = players.length;
    return { mean: base.mean + mean / n, variance: base.variance + variance / (n * n) };
  }

  /** A team's strength as last fitted; undefined for a team never seen. */
  strength(team: string): Strength | undefined {
    const t = this.teams.get(team);
    if (t === undefined || this.fittedAt === undefined) return undefined;
    const s = this.side(team);
    return {
      team,
      rating: 1500 + SCALE * s.mean,
      deviation: SCALE * Math.sqrt(s.variance),
      weight: this.wTeam[t] ?? 0,
      series: this.series[t]!,
      lastPlayed: this.lastPlayed[t]!,
    };
  }

  strengths(): Strength[] {
    return this.teamIds.flatMap((id) => this.strength(id) ?? []);
  }

  /** Every player's part, as last fitted (§4.7); empty when players are left out. */
  playerStrengths(): PlayerStrength[] {
    if (this.options.playerSd <= 0) return [];
    return this.playerIds.map((player, q) => ({
      player,
      rating: SCALE * (this.beta[q] ?? 0),
      deviation: SCALE * Math.sqrt(1 / (this.hBeta[q] || 1 / this.options.playerSd ** 2)),
      weight: this.wPlayer[q] ?? 0,
    }));
  }

  /**
   * Where the teams of each tier stand, as of the last fit, on the familiar scale (§4.6): the
   * strength a team never seen is taken to have when it plays at that tier, and how sure that
   * is. 1500 for every tier, as unsure as a team, in a fit without tier middles.
   */
  middles(): Record<Tier, { rating: number; deviation: number }> {
    const o = this.options;
    return Object.fromEntries(
      TIERS.map((t, k) => {
        const h = o.tierPrior ? (this.hMiddle[k] ?? 0) : 0;
        return [
          t,
          {
            rating: 1500 + SCALE * (o.tierPrior ? (this.middle[k] ?? 0) : 0),
            deviation: SCALE * (h > 0 ? Math.sqrt(1 / h) : o.teamSd),
          },
        ];
      }),
    ) as Record<Tier, { rating: number; deviation: number }>;
  }

  /** The tier a team mostly plays at, as of the last fit. */
  homeTier(team: string): Tier | undefined {
    const t = this.teams.get(team);
    return t === undefined ? undefined : TIERS[this.home[t] ?? TIERS.length - 1];
  }

  /**
   * The chance before a series of `bestOf` maps, as of the last fit. Line-ups, where given, are
   * the players announced for the series; otherwise each team's last known line-up is assumed.
   * A team never seen is taken to stand where its tier stands, as unsure as the prior allows.
   */
  forecast(
    a: string,
    b: string,
    {
      bestOf,
      now,
      tier,
      lineups,
    }: {
      bestOf: number;
      now: number;
      tier?: string;
      lineups?: readonly [readonly string[] | undefined, readonly string[] | undefined];
    },
  ): Forecast {
    const sa = this.side(a, lineups?.[0], tier);
    const sb = this.side(b, lineups?.[1], tier);
    const g = (s: { mean: number; variance: number }) => ({
      rating: 1500 + SCALE * s.mean,
      deviation: SCALE * Math.sqrt(s.variance),
      volatility: 0,
    });
    const away = (team: string) => {
      const t = this.teams.get(team);
      return t === undefined ? Infinity : now - this.lastPlayed[t]!;
    };
    return forecastOf(
      g(sa),
      g(sb),
      bestOf,
      { unit: "map", firm: this.options.firm, recent: this.options.recent },
      { a: away(a), b: away(b) },
    );
  }
}

/** Strengths fitted once, as of `now`, from results in any order. */
export function strengthsOf(
  results: Iterable<SeriesPlayed>,
  now: number,
  options?: Partial<StrengthOptions>,
): Strengths {
  const s = new Strengths(options);
  for (const r of results) s.add(r);
  s.fit(now);
  return s;
}

/**
 * §5.2: a team is placed in its game's table only once its strength is this sure (deviation in
 * points) and it has played within `RECENT`. Looser than this, a team with a handful of series
 * can sit among the best on the strength of a few upsets (RATINGS.md §6.3).
 */
export const SETTLED = 75;

/** Places within a game, 1 for the strongest, for the teams that are settled and recent. */
export function placesOf(
  list: readonly Strength[],
  now: number,
  { settled = SETTLED, recent = RECENT }: { settled?: number; recent?: number } = {},
): Map<string, number> {
  const kept = list
    .filter((s) => s.deviation < settled && now - s.lastPlayed <= recent)
    .sort(
      (x, y) => y.rating - x.rating || x.deviation - y.deviation || x.team.localeCompare(y.team),
    );
  return new Map(kept.map((s, i) => [s.team, i + 1]));
}

/** One point of a strength over time, for a chart: the strength as it was known then. */
export interface StrengthPoint {
  at: number;
  rating: number;
  deviation: number;
}

/**
 * Every team's strength over time (§9.1): fitted as of each step from the results before it,
 * so that a point never moves once drawn (a chart of the past as it was known, not as it is
 * known now). Each fit starts from the last, so a year of weekly points costs little more than
 * one fit. Players' parts over time come with them where line-ups are given.
 */
export function historyOf(
  results: readonly SeriesPlayed[],
  { from, to, every = 7 * DAY }: { from: number; to: number; every?: number },
  options?: Partial<StrengthOptions>,
): { teams: Map<string, StrengthPoint[]>; players: Map<string, StrengthPoint[]> } {
  const sorted = [...results].sort((x, y) => x.at - y.at);
  const model = new Strengths(options);
  const teams = new Map<string, StrengthPoint[]>();
  const players = new Map<string, StrengthPoint[]>();
  let i = 0;
  for (let at = from; at <= to; at += every) {
    let added = false;
    while (i < sorted.length && sorted[i]!.at < at) {
      model.add(sorted[i++]!);
      added = true;
    }
    if (!added && at !== from) continue;
    model.fit(at);
    for (const s of model.strengths()) {
      if (at - s.lastPlayed > RECENT) continue;
      const list = teams.get(s.team) ?? [];
      list.push({ at, rating: s.rating, deviation: s.deviation });
      teams.set(s.team, list);
    }
    for (const p of model.playerStrengths()) {
      if (!p.weight) continue;
      const list = players.get(p.player) ?? [];
      list.push({ at, rating: p.rating, deviation: p.deviation });
      players.set(p.player, list);
    }
  }
  return { teams, players };
}
