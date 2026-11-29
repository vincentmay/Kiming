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
/** Each Newton step is taken this far: a full step on every team at once can overshoot. */
const DAMP = 0.7;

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
  maxSweeps: number;
}

/** The settings the study chose (RATINGS.md §7). */
export const STRENGTH_MODEL: StrengthOptions = {
  halfLife: 120,
  teamSd: 2,
  playerSd: 1,
  tierPrior: true,
  tierWeight: {},
  firm: FIRM,
  recent: RECENT,
  tolerance: 1e-4,
  maxSweeps: 400,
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
 * is quick; from nothing it takes a few hundred quick sweeps.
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

  /** Work the strengths out as of `now`, from the results before it. */
  fit(now: number): void {
    this.grow();
    const o = this.options;
    const n = this.teamIds.length;
    const m = this.playerIds.length;
    const lambda = Math.LN2 / (o.halfLife * DAY);
    const recs = this.recs.filter((r) => r.at < now);
    const weights = recs.map(
      (r) => Math.exp(-lambda * (now - r.at)) * (o.tierWeight[TIERS[r.tier]!] ?? 1),
    );
    const precT = 1 / (o.teamSd * o.teamSd);
    const precP = o.playerSd > 0 ? 1 / (o.playerSd * o.playerSd) : 0;

    // Each team's usual tier: the one most of its weighted maps were played at.
    const byTier = new Float64Array(n * TIERS.length);
    const wTeam = new Float64Array(n);
    const wPlayer = new Float64Array(m);
    for (let k = 0; k < recs.length; k++) {
      const r = recs[k]!;
      const w = weights[k]! * (r.wa + r.wb);
      byTier[r.a * TIERS.length + r.tier]! += w;
      byTier[r.b * TIERS.length + r.tier]! += w;
      wTeam[r.a]! += w;
      wTeam[r.b]! += w;
      for (const p of r.la) wPlayer[p]! += w / r.la.length;
      for (const p of r.lb) wPlayer[p]! += w / r.lb.length;
    }
    const home = new Int8Array(n);
    for (let t = 0; t < n; t++) {
      let best = TIERS.length - 1;
      for (let k = 0; k < TIERS.length; k++)
        if (byTier[t * TIERS.length + k]! > byTier[t * TIERS.length + best]!) best = k;
      home[t] = best;
    }

    const theta = (side: number, lineup: Int32Array) => {
      let x = this.gamma[side]!;
      if (lineup.length) {
        let s = 0;
        for (const p of lineup) s += this.beta[p]!;
        x += s / lineup.length;
      }
      return x;
    };

    if (this.hGamma.length !== n) this.hGamma = new Float64Array(n);
    if (this.hBeta.length !== m) this.hBeta = new Float64Array(m);
    const gGrad = new Float64Array(n);
    const gHess = new Float64Array(n);
    const bGrad = new Float64Array(m);
    const bHess = new Float64Array(m);
    const middle = this.middle;
    for (let sweep = 0; sweep < o.maxSweeps; sweep++) {
      // The middles of the tiers, given the teams' parts: the average part of the teams of each
      // tier, pulled towards 0 as if by one more team there.
      if (o.tierPrior) {
        const sum = new Float64Array(TIERS.length);
        const count = new Float64Array(TIERS.length);
        for (let t = 0; t < n; t++) {
          if (!wTeam[t]) continue;
          sum[home[t]!]! += this.gamma[t]!;
          count[home[t]!]!++;
        }
        for (let k = 0; k < TIERS.length; k++) middle[k] = sum[k]! / (count[k]! + 1);
      } else middle.fill(0);

      let step = 0;
      // Teams' parts, then players' parts, each a damped Newton step per part.
      for (const block of o.playerSd > 0 ? (["team", "player"] as const) : (["team"] as const)) {
        gGrad.fill(0);
        gHess.fill(0);
        bGrad.fill(0);
        bHess.fill(0);
        for (let k = 0; k < recs.length; k++) {
          const r = recs[k]!;
          const w = weights[k]!;
          const p = 1 / (1 + Math.exp(-(theta(r.a, r.la) - theta(r.b, r.lb))));
          const total = r.wa + r.wb;
          const res = w * (r.wa - total * p);
          const h = w * total * p * (1 - p);
          if (block === "team") {
            gGrad[r.a]! += res;
            gGrad[r.b]! -= res;
            gHess[r.a]! += h;
            gHess[r.b]! += h;
          } else {
            const na = r.la.length;
            const nb = r.lb.length;
            // The curvature of an average of n parts is at most h/n for each of them, which is
            // what each one's step is taken against: teammates move together, so a step of h/n²
            // each would move their average n times too far.
            for (const q of r.la) {
              bGrad[q]! += res / na;
              bHess[q]! += h / na;
            }
            for (const q of r.lb) {
              bGrad[q]! -= res / nb;
              bHess[q]! += h / nb;
            }
          }
        }
        if (block === "team")
          for (let t = 0; t < n; t++) {
            const prior = o.tierPrior ? middle[home[t]!]! : 0;
            const grad = gGrad[t]! - precT * (this.gamma[t]! - prior);
            const hess = gHess[t]! + precT;
            const d = (DAMP * grad) / hess;
            this.gamma[t] = this.gamma[t]! + d;
            step = Math.max(step, Math.abs(d));
            this.hGamma[t] = hess;
          }
        else
          for (let q = 0; q < m; q++) {
            const grad = bGrad[q]! - precP * this.beta[q]!;
            const hess = bHess[q]! + precP;
            const d = (0.7 * grad) / hess;
            this.beta[q] = this.beta[q]! + d;
            step = Math.max(step, Math.abs(d));
            this.hBeta[q] = hess;
          }
      }
      if (step < o.tolerance) break;
    }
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
    .sort((x, y) => y.rating - x.rating || x.deviation - y.deviation || x.team.localeCompare(y.team));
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
