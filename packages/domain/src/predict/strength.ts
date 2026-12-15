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
  DRIFT,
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
/** How far either way a two-sided fit (`twoSided`) reads: the daily fit's own reach. */
const TWO_SIDED_REACH = 730 * DAY;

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
  /** §5: below which spread (`Forecast.spread`, in points) a chance is firm. */
  firm: number;
  /** §5: a team not seen for this long gets no firm chance. */
  recent: number;
  /** When the fit has settled: the largest step of any part, on the logistic scale. */
  tolerance: number;
  /** Newton steps at most; from the last fit one or two are enough, from nothing about ten. */
  maxSteps: number;
  /**
   * §11.5: how far, on the logistic scale, a league's middle may stray from its tier's middle.
   * With it, a team is measured against the league it usually plays in (tier → league → team)
   * instead of its tier. Off where not given, which leaves the fit exactly as without leagues.
   * The study adopted 1.5 for League only (§11.7; `strengthOptionsFor`).
   */
  leagueSd?: number;
  /**
   * RATINGS-V2.md §4.8: how far, on the logistic scale, a region's part may stray from 0. Each
   * team carries the part of its home region (the region most of its region-tagged maps were
   * played in, `SeriesPlayed.region`) on top of its own and its players': θ = team + players +
   * region. A team without a tagged map gets none. 0 leaves regions out.
   */
  regionSd: number;
  /**
   * RATINGS-V2.md §9.4: a fit that reads the results after `now` as well as before it, each
   * weighted by its distance from `now` (within the 730-day reach either way): a past moment as
   * it is known now, for smoothed histories and eras. Off for every forecast.
   */
  twoSided?: boolean;
}

/**
 * The settings the studies chose: RATINGS.md §7, with RATINGS-V2.md §4.4 (a half-life of 180
 * days in every game) and §4.8 (region parts with a spread of 0.5, one value for every game).
 */
export const STRENGTH_MODEL: StrengthOptions = {
  halfLife: 180,
  regionSd: 0.5,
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
  /** The league it was played in (`ps-league-<id>`), where known; used only with `leagueSd`. */
  league?: string;
  /**
   * The region its event is played in (`regionOf`, RATINGS-V2.md §4.8), where the event names
   * exactly one; absent for internationals. Used only with `regionSd`.
   */
  region?: string;
}

/** A league's middle as last fitted (RATINGS.md §11.6). */
export interface LeagueStrength {
  league: string;
  /** Where a typical team of the league stands, on the familiar scale. */
  rating: number;
  /**
   * How sure its gap to the average of the compared leagues (closed, with four usual teams or
   * more) is, in points: from the full curvature, so it counts how well the league is tied to
   * the others by maps between them. NaN for a league outside that group.
   */
  deviation: number;
  /** The tier most of its maps are played at. */
  tier: Tier;
  /**
   * An international or open event: a tier-S league, or one whose participants play under a
   * third of their maps in it. Nobody's usual league, and never shown as a league.
   */
  open: boolean;
  /** The league's share of its participants' maps (each participant weighted by its maps there). */
  share: number;
  /** Teams whose usual league it is. */
  teams: number;
  /** Maps, at their time weight, between two of its usual teams, and against other leagues' teams. */
  inside: number;
  cross: number;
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
  /** The league's index, or −1. */
  league: number;
  /** The region's index, or −1. */
  region: number;
}

/** One of a side's parts in the fit (a team's, a region's or a player's) and its share of it. */
interface Part {
  kind: "team" | "region" | "player";
  at: number;
  share: number;
}

/**
 * The maps one fit read, kept for how sure a side is (`Strengths.side`): each map's curvature at
 * the fit, and for each team and each player the maps it played (`at` from `start[i]` up to
 * `start[i + 1]`).
 */
interface FittedMaps {
  recs: readonly Rec[];
  curv: Float64Array;
  homeRegion: Int32Array;
  teamStart: Int32Array;
  teamAt: Int32Array;
  playerStart: Int32Array;
  playerAt: Int32Array;
  /** Which block last took each map in (`blockVariance`), so that a map counts once a block. */
  seen: Int32Array;
  /** Each team's, region's and player's place in the block being worked out, plus one; else 0. */
  teamSlot: Int32Array;
  regionSlot: Int32Array;
  playerSlot: Int32Array;
  /** The blocks worked out so far, by their parts and shares: a side is asked for many times. */
  done: Map<string, number>;
}

/** What one fit knew of each league, and how to ask how sure a contrast of its parts is. */
interface LeagueFit {
  /** Where the leagues' parts begin in the fit's vector, and the tiers'. */
  at: number;
  tierAt: number;
  info: Omit<LeagueStrength, "league" | "rating" | "deviation">[];
  /** cᵀH⁻¹c for a contrast c of the fit's parts, on the logistic scale. */
  variance: (c: ReadonlyMap<number, number>) => number;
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
  /** Each player part's own curvature at the fit (the exact diagonal), for `side`. */
  private hPlayer = new Float64Array(0);
  /** The maps of the last fit with their curvatures, and each team's and player's maps among them. */
  private fitted: FittedMaps | undefined;
  private indexMaps: () => FittedMaps | undefined = () => undefined;
  /** Blocks worked out since the fit (`FittedMaps.seen`). */
  private blocks = 0;
  private wTeam = new Float64Array(0);
  private wPlayer = new Float64Array(0);
  private home = new Int8Array(0);
  private middle = new Float64Array(TIERS.length);
  private hMiddle = new Float64Array(TIERS.length);
  private leagueIndex = new Map<string, number>();
  private leagueIds: string[] = [];
  private leagueMid = new Float64Array(0);
  private homeLeague = new Int32Array(0);
  private leagueFit: LeagueFit | undefined;
  private regionIndex = new Map<string, number>();
  private regionIds: string[] = [];
  private regionMid = new Float64Array(0);
  private hRegion = new Float64Array(0);
  private homeRegion = new Int32Array(0);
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

  private league(id: string | undefined): number {
    if (!id || !this.options.leagueSd) return -1;
    let i = this.leagueIndex.get(id);
    if (i === undefined) {
      i = this.leagueIds.length;
      this.leagueIndex.set(id, i);
      this.leagueIds.push(id);
    }
    return i;
  }

  private region(id: string | undefined): number {
    if (!id || !this.options.regionSd) return -1;
    let i = this.regionIndex.get(id);
    if (i === undefined) {
      i = this.regionIds.length;
      this.regionIndex.set(id, i);
      this.regionIds.push(id);
    }
    return i;
  }

  private lineup(ids: readonly string[] | undefined): Int32Array {
    if (!ids?.length || this.options.playerSd <= 0) return new Int32Array(0);
    // A player listed twice is one player: each listing would count as a share of its own.
    return Int32Array.from(new Set(ids), (p) => this.player(p));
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
    this.recs.push({
      a,
      b,
      wa,
      wb,
      at: s.at,
      tier,
      la,
      lb,
      league: this.league(s.league),
      region: this.region(s.region),
    });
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

  /**
   * Leave out the results played before `before`: a walk through time keeps the fit to the
   * reach the daily fit reads (two years), however many years it was fed.
   */
  forget(before: number): void {
    this.recs = this.recs.filter((r) => r.at >= before);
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
    const leagued = !!o.leagueSd;
    const NL = leagued ? this.leagueIds.length : 0;
    // The leagues' parts come last, after the tiers'.
    const L0 = n + m + K;
    // The regions' parts last of all (RATINGS-V2.md §4.8).
    const NR = o.regionSd ? this.regionIds.length : 0;
    const R0 = L0 + NL;
    const size = n + m + K + NL + NR;
    const lambda = Math.LN2 / (o.halfLife * DAY);
    const recs = o.twoSided
      ? this.recs.filter((r) => Math.abs(r.at - now) <= TWO_SIDED_REACH)
      : this.recs.filter((r) => r.at < now);
    const R = recs.length;
    const weights = Float64Array.from(
      recs,
      (r) => Math.exp(-lambda * Math.abs(now - r.at)) * (o.tierWeight[TIERS[r.tier]!] ?? 1),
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

    // §11.5: each league's usual tier, which leagues are open, and each team's usual league.
    const leagues = leagued ? leaguesOf(recs, weights, n, NL) : undefined;
    const homeLeague = leagues?.home ?? new Int32Array(n).fill(-1);
    // What each team's own part is pulled towards: its usual league's middle, or else its tier's
    // middle (or nothing, in a fit without middles); −1 for nothing.
    const anchor = Int32Array.from({ length: n }, (_, t) =>
      homeLeague[t]! >= 0 ? L0 + homeLeague[t]! : tiered ? n + m + home[t]! : -1,
    );
    // And each league's middle towards its usual tier's.
    const precL = leagued ? 1 / (o.leagueSd! * o.leagueSd!) : 0;
    const leagueAnchor = Int32Array.from({ length: NL }, (_, l) =>
      tiered ? n + m + leagues!.info[l]!.tierIndex : -1,
    );
    // RATINGS-V2.md §4.8: each team's home region, the one most of its weighted tagged maps carry.
    const homeRegion = new Int32Array(n).fill(-1);
    if (NR) {
      const byTeam = new Map<number, Map<number, number>>();
      for (let k = 0; k < R; k++) {
        const r = recs[k]!;
        if (r.region < 0) continue;
        const w = weights[k]! * (r.wa + r.wb);
        for (const t of [r.a, r.b]) {
          const mm = byTeam.get(t) ?? new Map<number, number>();
          mm.set(r.region, (mm.get(r.region) ?? 0) + w);
          byTeam.set(t, mm);
        }
      }
      for (const [t, mm] of byTeam) {
        let best = -1;
        let top = 0;
        for (const [g, w] of mm) if (w > top) [best, top] = [g, w];
        homeRegion[t] = best;
      }
    }
    const precR = NR ? 1 / (o.regionSd * o.regionSd) : 0;

    // All parts in one vector: teams, then players, then the tiers' middles, then the leagues'.
    const x = new Float64Array(size);
    x.set(this.gamma.subarray(0, n), 0);
    x.set(this.beta.subarray(0, m), n);
    if (tiered) x.set(this.middle, n + m);
    if (NL) x.set(this.leagueMid.subarray(0, Math.min(NL, this.leagueMid.length)), L0);
    if (NR) x.set(this.regionMid.subarray(0, Math.min(NR, this.regionMid.length)), R0);

    // Each map's two sides (2k its first, 2k + 1 its second) in flat arrays, for the loops below
    // that a fit runs hundreds of times: the side's team, its home region's part (or −1), and its
    // players' parts. The same sums in the same order as reading the maps themselves.
    const sideTeam = new Int32Array(2 * R);
    const sideRegion = new Int32Array(2 * R);
    const sideCount = new Float64Array(2 * R);
    const sideStart = new Int32Array(2 * R + 1);
    let seats = 0;
    for (let k = 0; k < R; k++) seats += recs[k]!.la.length + recs[k]!.lb.length;
    const sidePlayer = new Int32Array(seats);
    for (let k = 0, j = 0; k < R; k++) {
      const r = recs[k]!;
      for (let i = 2 * k; i < 2 * k + 2; i++) {
        const t = i === 2 * k ? r.a : r.b;
        const l = i === 2 * k ? r.la : r.lb;
        sideTeam[i] = t;
        sideRegion[i] = NR && homeRegion[t]! >= 0 ? R0 + homeRegion[t]! : -1;
        sideCount[i] = l.length;
        sideStart[i] = j;
        for (const q of l) sidePlayer[j++] = n + q;
        sideStart[i + 1] = j;
      }
    }
    const sideOf = (v: Float64Array, i: number) => {
      let s = v[sideTeam[i]!]!;
      const g = sideRegion[i]!;
      if (g >= 0) s += v[g]!;
      const c = sideCount[i]!;
      if (c) {
        let sum = 0;
        for (let j = sideStart[i]!, end = sideStart[i + 1]!; j < end; j++)
          sum += v[sidePlayer[j]!]!;
        s += sum / c;
      }
      return s;
    };
    /** Adds `h` to every part of side `i`: the team, the region, and a share to each player. */
    const spread = (out: Float64Array, i: number, h: number) => {
      out[sideTeam[i]!]! += h;
      const g = sideRegion[i]!;
      if (g >= 0) out[g]! += h;
      const c = sideCount[i]!;
      for (let j = sideStart[i]!, end = sideStart[i + 1]!; j < end; j++)
        out[sidePlayer[j]!]! += h / c;
    };
    const curv = new Float64Array(R);

    /** The objective (minus the log posterior), its gradient, and each map's curvature. */
    const evaluate = (v: Float64Array, grad?: Float64Array): number => {
      let f = 0;
      grad?.fill(0);
      for (let k = 0; k < R; k++) {
        const r = recs[k]!;
        const w = weights[k]!;
        const d = sideOf(v, 2 * k) - sideOf(v, 2 * k + 1);
        // −log σ(d) and −log σ(−d), computed without overflow.
        const softA = d > 0 ? Math.log1p(Math.exp(-d)) : -d + Math.log1p(Math.exp(d));
        const softB = softA + d;
        f += w * (r.wa * softA + r.wb * softB);
        if (!grad) continue;
        const p = 1 / (1 + Math.exp(-d));
        const total = r.wa + r.wb;
        const res = w * (total * p - r.wa);
        curv[k] = w * total * p * (1 - p);
        spread(grad, 2 * k, res);
        spread(grad, 2 * k + 1, -res);
      }
      for (let t = 0; t < n; t++) {
        const a = anchor[t]!;
        const gap = v[t]! - (a >= 0 ? v[a]! : 0);
        f += 0.5 * precT * gap * gap;
        if (grad) {
          grad[t]! += precT * gap;
          if (a >= 0) grad[a]! -= precT * gap;
        }
      }
      for (let l = 0; l < NL; l++) {
        const a = leagueAnchor[l]!;
        const gap = v[L0 + l]! - (a >= 0 ? v[a]! : 0);
        f += 0.5 * precL * gap * gap;
        if (grad) {
          grad[L0 + l]! += precL * gap;
          if (a >= 0) grad[a]! -= precL * gap;
        }
      }
      for (let q = 0; q < m; q++) {
        f += 0.5 * precP * v[n + q]! ** 2;
        if (grad) grad[n + q]! += precP * v[n + q]!;
      }
      for (let g = 0; g < NR; g++) {
        f += 0.5 * precR * v[R0 + g]! ** 2;
        if (grad) grad[R0 + g]! += precR * v[R0 + g]!;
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
        const hs = curv[k]! * (sideOf(v, 2 * k) - sideOf(v, 2 * k + 1));
        spread(out, 2 * k, hs);
        spread(out, 2 * k + 1, -hs);
      }
      for (let t = 0; t < n; t++) {
        const a = anchor[t]!;
        const gap = v[t]! - (a >= 0 ? v[a]! : 0);
        out[t]! += precT * gap;
        if (a >= 0) out[a]! -= precT * gap;
      }
      for (let l = 0; l < NL; l++) {
        const a = leagueAnchor[l]!;
        const gap = v[L0 + l]! - (a >= 0 ? v[a]! : 0);
        out[L0 + l]! += precL * gap;
        if (a >= 0) out[a]! -= precL * gap;
      }
      for (let q = 0; q < m; q++) out[n + q]! += precP * v[n + q]!;
      for (let g = 0; g < NR; g++) out[R0 + g]! += precR * v[R0 + g]!;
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
        // A region's part cancels in a map inside it.
        if (NR && homeRegion[r.a] !== homeRegion[r.b]) {
          if (homeRegion[r.a]! >= 0) dg[R0 + homeRegion[r.a]!]! += h;
          if (homeRegion[r.b]! >= 0) dg[R0 + homeRegion[r.b]!]! += h;
        }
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
        if (anchor[t]! >= 0) dg[anchor[t]!]! += precT;
      }
      for (let l = 0; l < NL; l++) {
        dg[L0 + l]! += precL;
        if (leagueAnchor[l]! >= 0) dg[leagueAnchor[l]!]! += precL;
      }
      for (let q = 0; q < m; q++) {
        dg[n + q]! += precP;
        mm[q]! += precP;
      }
      for (let g = 0; g < NR; g++) dg[R0 + g]! += precR;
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
    this.middle = tiered ? x.slice(n + m, n + m + K) : new Float64Array(K);
    this.hMiddle = tiered ? dg.slice(n + m, n + m + K) : new Float64Array(K);
    this.leagueMid = x.slice(L0, L0 + NL);
    this.homeLeague = homeLeague;
    this.regionMid = x.slice(R0, R0 + NR);
    this.hRegion = dg.slice(R0, R0 + NR);
    this.homeRegion = homeRegion;
    this.leagueFit = {
      at: L0,
      tierAt: n + m,
      info: (leagues?.info ?? []).map(({ tier, open, share, teams, inside, cross }) => ({
        tier,
        open,
        share,
        teams,
        inside,
        cross,
      })),
      // A contrast's variance from the curvature at the fit: one solve by conjugate gradients
      // with the fit's own curvature-times-vector (the maps' curvatures of its last evaluate).
      variance: (c) => {
        const rhs = new Float64Array(size);
        for (const [i, w] of c) rhs[i] = w;
        const out = solve(times, dg, rhs);
        let v = 0;
        for (const [i, w] of c) v += w * out[i]!;
        return v;
      },
    };
    this.hGamma = dg.slice(0, n);
    // A player's sureness is the information of their team's maps shared among its players
    // (each gets h/n of a map of curvature h), not the h/n² of the exact diagonal, which would
    // count teammates who always play together as if nothing at all were known of each.
    this.hBeta = mm;
    this.hPlayer = dg.slice(n, n + m);
    this.blocks = 0;
    // The maps indexed by team and player only once a side's deviation is asked for.
    this.fitted = undefined;
    this.indexMaps = () =>
      (this.fitted ??= fittedMaps(recs, curv, NR ? homeRegion : new Int32Array(n).fill(-1), n, m));
    this.wTeam = wTeam;
    this.wPlayer = wPlayer;
    this.home = home;
    this.fittedAt = now;
  }

  /**
   * A side's strength and how unsure it is, on the logistic scale: its team's part, its home
   * region's, and its players'. `lineup` null means the team's part alone (no line-up known);
   * undefined means its last line-up, which is right only for a fit as of the latest results.
   *
   * How unsure: the curvature of the fit restricted to the side's own parts (team, region,
   * players), inverted as one block, with every other part held where the fit put it, so that a
   * map informs the side's sum once however it is split among the parts. Adding each part's own
   * variance instead counts the maps of a team that keeps its players twice, once for the team
   * and once for the players, and puts the deviation about √2 too high; for a new line-up it
   * puts it too low (RATINGS-V2.md §4.12).
   */
  private side(team: string, lineup?: readonly string[] | null, tier?: string) {
    const { mean, unseen, parts } = this.sideParts(team, lineup, tier);
    return { mean, variance: unseen + this.blockVariance(parts) };
  }

  /**
   * A side's mean on the logistic scale, the variance of the parts the fit has not seen (a team
   * or players never met: their priors), and the parts it has, each with its share of the side.
   */
  private sideParts(team: string, lineup?: readonly string[] | null, tier?: string) {
    const t = this.teams.get(team);
    const o = this.options;
    const known = t !== undefined && t < this.hGamma.length;
    const players =
      lineup === null || o.playerSd <= 0
        ? []
        : lineup?.length
          ? [...new Set(lineup)].map((p) => this.players.get(p))
          : known
            ? [...(this.lastLineup[t] ?? [])]
            : [];
    // The side's parts, each with its share of the side: the team's or a never-seen team's
    // middle, its home region, and each player at 1/n.
    let mean: number;
    let unseen = 0;
    const parts: Part[] = [];
    if (known) {
      mean = this.gamma[t]!;
      parts.push({ kind: "team", at: t, share: 1 });
      const g = this.homeRegion[t] ?? -1;
      if (g >= 0 && g < this.regionMid.length) {
        mean += this.regionMid[g]!;
        parts.push({ kind: "region", at: g, share: 1 });
      }
    } else {
      const k = TIERS.indexOf(tierOf(tier) ?? "d");
      mean = o.tierPrior ? this.middle[k]! : 0;
      unseen += o.teamSd * o.teamSd;
    }
    const n = players.length;
    for (const q of players) {
      if (q === undefined || q >= this.hPlayer.length) {
        unseen += (o.playerSd * o.playerSd) / (n * n);
        continue;
      }
      mean += this.beta[q]! / n;
      const same = parts.find((p) => p.kind === "player" && p.at === q);
      if (same) same.share += 1 / n;
      else parts.push({ kind: "player", at: q, share: 1 / n });
    }
    return { mean, unseen, parts };
  }

  /**
   * cᵀH⁻¹c for the parts named, H being the fit's curvature among those parts alone: each part's
   * own (the exact diagonal) and, between two of them, every map both are in, at the product of
   * their shares of it (− for opposite sides).
   */
  private blockVariance(parts: readonly Part[]): number {
    const size = parts.length;
    const fitted = size ? this.indexMaps() : undefined;
    if (!fitted) return 0;
    const key = parts.map((p) => `${p.kind[0]}${p.at}:${p.share}`).join(",");
    const known = fitted.done.get(key);
    if (known !== undefined) return known;
    const h = new Float64Array(size * size);
    const kinds = new Int8Array(size);
    const ats = new Int32Array(size);
    for (let i = 0; i < size; i++) {
      const p = parts[i]!;
      kinds[i] = p.kind === "team" ? 0 : p.kind === "region" ? 1 : 2;
      ats[i] = p.at;
      h[i * size + i] =
        kinds[i] === 0
          ? this.hGamma[p.at]!
          : kinds[i] === 1
            ? this.hRegion[p.at]!
            : this.hPlayer[p.at]!;
    }
    if (size > 1) {
      // The maps of the side's team and players, each once. Two regions in one block (a chance
      // between sides of two regions) are also tied by the maps of their other teams, left out
      // here: the regions' own curvatures dwarf them (0.03% of the deviation in a test).
      const block = ++this.blocks;
      const { recs, curv, homeRegion, seen, teamSlot, regionSlot, playerSlot } = fitted;
      const slots = [teamSlot, regionSlot, playerSlot];
      for (let i = 0; i < size; i++) slots[kinds[i]!]![ats[i]!] = i + 1;
      // A map's shares of the block's parts, the parts it touches listed in `touched`.
      const share = new Float64Array(size);
      const touched = new Int32Array(size);
      let count = 0;
      const touch = (slot: number, by: number) => {
        if (!slot) return;
        if (!share[slot - 1]) touched[count++] = slot - 1;
        share[slot - 1]! += by;
      };
      for (let q = 0; q < size; q++) {
        if (kinds[q] === 1) continue;
        const start: Int32Array = kinds[q] === 0 ? fitted.teamStart : fitted.playerStart;
        const at: Int32Array = kinds[q] === 0 ? fitted.teamAt : fitted.playerAt;
        const end: number = start[ats[q]! + 1]!;
        for (let j: number = start[ats[q]!]!; j < end; j++) {
          const k: number = at[j]!;
          if (seen[k] === block) continue;
          seen[k] = block;
          const r = recs[k]!;
          count = 0;
          touch(teamSlot[r.a]!, 1);
          touch(teamSlot[r.b]!, -1);
          if (homeRegion[r.a]! >= 0) touch(regionSlot[homeRegion[r.a]!]!, 1);
          if (homeRegion[r.b]! >= 0) touch(regionSlot[homeRegion[r.b]!]!, -1);
          for (const p of r.la) touch(playerSlot[p]!, 1 / r.la.length);
          for (const p of r.lb) touch(playerSlot[p]!, -1 / r.lb.length);
          const c = curv[k]!;
          for (let x = 0; x < count; x++) {
            const i = touched[x]!;
            for (let y = x + 1; y < count; y++) {
              const j2 = touched[y]!;
              const add = c * share[i]! * share[j2]!;
              h[i * size + j2]! += add;
              h[j2 * size + i]! += add;
            }
          }
          for (let x = 0; x < count; x++) share[touched[x]!] = 0;
        }
      }
      for (let i = 0; i < size; i++) slots[kinds[i]!]![ats[i]!] = 0;
    }
    const out = quadInverse(
      h,
      Float64Array.from(parts, (p) => p.share),
    );
    fitted.done.set(key, out);
    return out;
  }

  /** The region a team plays most of its tagged maps in, as of the last fit. */
  homeRegionOf(team: string): string | undefined {
    const t = this.teams.get(team);
    const g = t === undefined ? -1 : (this.homeRegion[t] ?? -1);
    return g >= 0 ? this.regionIds[g] : undefined;
  }

  /**
   * A team's strength as last fitted; undefined for a team never seen. `lineup`: the players to
   * count (null: the team's part alone); its last line-up where not given.
   */
  strength(team: string, lineup?: readonly string[] | null): Strength | undefined {
    const t = this.teams.get(team);
    if (t === undefined || this.fittedAt === undefined) return undefined;
    const s = this.side(team, lineup);
    return {
      team,
      rating: 1500 + SCALE * s.mean,
      deviation: SCALE * Math.sqrt(s.variance),
      weight: this.wTeam[t] ?? 0,
      series: this.series[t]!,
      lastPlayed: this.lastPlayed[t]!,
    };
  }

  /**
   * Every team's strength as last fitted. `lineupOf`: each team's line-up as of the fit's day
   * (RATINGS-V2.md §9.4: a fit of the past reads each team with the players of that time, not
   * its latest), null for its part alone; its last line-up where not given.
   */
  strengths(lineupOf?: (team: string) => readonly string[] | null | undefined): Strength[] {
    return this.teamIds.flatMap((id) => this.strength(id, lineupOf?.(id)) ?? []);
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
    const fit = this.leagueFit;
    // How sure each tier's gap to the five tiers' average is, from the full curvature (§11.5):
    // the whole scale can slide a little, since only differences are seen in results.
    const group = TIERS.map((_, k) => (fit?.tierAt ?? 0) + k);
    return Object.fromEntries(
      TIERS.map((t, k) => {
        const h = o.tierPrior ? (this.hMiddle[k] ?? 0) : 0;
        const deviation =
          o.tierPrior && fit
            ? this.contrast(fit.tierAt + k, group)
            : SCALE * (h > 0 ? Math.sqrt(1 / h) : o.teamSd);
        return [t, { rating: 1500 + SCALE * (o.tierPrior ? (this.middle[k] ?? 0) : 0), deviation }];
      }),
    ) as Record<Tier, { rating: number; deviation: number }>;
  }

  /**
   * The deviation, in points, of part `i` less the average of the parts `group`, from the full
   * curvature of the last fit.
   */
  private contrast(i: number, group: readonly number[]): number {
    const fit = this.leagueFit;
    if (!fit) return NaN;
    const c = new Map<number, number>();
    for (const j of group) c.set(j, -1 / group.length);
    c.set(i, (c.get(i) ?? 0) + 1);
    return SCALE * Math.sqrt(Math.max(0, fit.variance(c)));
  }

  /** The league a team usually plays in, as of the last fit (§11.6); none for a fit without. */
  homeLeagueOf(team: string): string | undefined {
    const t = this.teams.get(team);
    const l = t === undefined ? -1 : (this.homeLeague[t] ?? -1);
    return l >= 0 ? this.leagueIds[l] : undefined;
  }

  /**
   * Every league's middle as of the last fit (§11.6), with how sure its gap to the average of
   * the compared leagues is: the closed leagues with at least `minTeams` usual teams. One solve
   * per compared league. Empty for a fit without leagues.
   */
  leagues(minTeams = 4): LeagueStrength[] {
    const fit = this.leagueFit;
    if (!this.options.leagueSd || !fit) return [];
    const group = this.leagueIds
      .map((_, l) => l)
      .filter((l) => !fit.info[l]!.open && fit.info[l]!.teams >= minTeams)
      .map((l) => fit.at + l);
    return this.leagueIds.map((league, l) => ({
      league,
      rating: 1500 + SCALE * (this.leagueMid[l] ?? 0),
      deviation: group.includes(fit.at + l) ? this.contrast(fit.at + l, group) : NaN,
      ...fit.info[l]!,
    }));
  }

  /** How sure the gap between two leagues' middles is, in points (§11.6). */
  leagueGap(a: string, b: string): number {
    const fit = this.leagueFit;
    const i = this.leagueIndex.get(a);
    const j = this.leagueIndex.get(b);
    if (!fit || i === undefined || j === undefined || i >= this.leagueMid.length) return NaN;
    return this.contrast(fit.at + i, [fit.at + j]);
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
    // How unsure the gap is: both sides' parts as one block, the second's shares taken away, so
    // that a part both carry (their region, a player on both) cancels and their maps against
    // each other count once; and each side's drift since its maps (`DRIFT`).
    const pa = this.sideParts(a, lineups?.[0], tier);
    const pb = this.sideParts(b, lineups?.[1], tier);
    const parts = pa.parts.map((p) => ({ ...p }));
    for (const p of pb.parts) {
      const same = parts.find((x) => x.kind === p.kind && x.at === p.at);
      if (same) same.share -= p.share;
      else parts.push({ ...p, share: -p.share });
    }
    const spread = Math.hypot(
      SCALE * Math.sqrt(pa.unseen + pb.unseen + this.blockVariance(parts)),
      DRIFT * Math.SQRT2,
    );
    const away = (team: string) => {
      const t = this.teams.get(team);
      return t === undefined ? Infinity : now - this.lastPlayed[t]!;
    };
    return forecastOf(
      g(sa),
      g(sb),
      bestOf,
      { unit: "map", firm: this.options.firm, recent: this.options.recent, spread },
      { a: away(a), b: away(b) },
    );
  }
}

/** The maps of a fit, indexed by team and by player (`FittedMaps`). */
function fittedMaps(
  recs: readonly Rec[],
  curv: Float64Array,
  homeRegion: Int32Array,
  n: number,
  m: number,
): FittedMaps {
  const index = (count: number, each: (r: Rec, add: (i: number) => void) => void) => {
    const start = new Int32Array(count + 1);
    recs.forEach((r) => each(r, (i) => start[i + 1]!++));
    for (let i = 0; i < count; i++) start[i + 1]! += start[i]!;
    const fill = start.slice(0, count);
    const at = new Int32Array(start[count]!);
    recs.forEach((r, k) => each(r, (i) => (at[fill[i]!++] = k)));
    return { start, at };
  };
  const teams = index(n, (r, add) => {
    add(r.a);
    add(r.b);
  });
  const players = index(m, (r, add) => {
    // A side's line-up holds each player once (`lineup`); one on both sides is indexed once.
    for (const q of r.la) add(q);
    for (const q of r.lb) if (!r.la.includes(q)) add(q);
  });
  return {
    recs,
    curv,
    homeRegion,
    teamStart: teams.start,
    teamAt: teams.at,
    playerStart: players.start,
    playerAt: players.at,
    seen: new Int32Array(recs.length),
    done: new Map(),
    teamSlot: new Int32Array(n),
    regionSlot: new Int32Array(homeRegion.reduce((most, g) => Math.max(most, g), -1) + 1),
    playerSlot: new Int32Array(m),
  };
}

/**
 * cᵀH⁻¹c for a small symmetric positive-definite H (row-major), by Cholesky: H = LLᵀ, then
 * cᵀH⁻¹c = |L⁻¹c|².
 */
function quadInverse(h: Float64Array, c: Float64Array): number {
  const size = c.length;
  const l = new Float64Array(size * size);
  for (let i = 0; i < size; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = h[i * size + j]!;
      for (let k = 0; k < j; k++) sum -= l[i * size + k]! * l[j * size + k]!;
      if (i === j) l[i * size + i] = Math.sqrt(Math.max(sum, 1e-12));
      else l[i * size + j] = sum / l[j * size + j]!;
    }
  }
  let out = 0;
  const y = new Float64Array(size);
  for (let i = 0; i < size; i++) {
    let sum = c[i]!;
    for (let k = 0; k < i; k++) sum -= l[i * size + k]! * y[k]!;
    y[i] = sum / l[i * size + i]!;
    out += y[i]! * y[i]!;
  }
  return out;
}

/**
 * §11.5: what the maps say of each league as of a fit. Its usual tier (most of its weighted
 * maps); whether it is open, being tier S (an international) or holding under a third of its
 * participants' maps (each participant weighted by its maps there); each team's usual league
 * among the closed ones (most of its weighted maps; none where every league it played is
 * open); and the maps between two of a league's usual teams and against other leagues' teams.
 * The rule and its numbers are the study's (`dynamic.ts`, `league.open`).
 */
function leaguesOf(recs: readonly Rec[], weights: Float64Array, n: number, NL: number) {
  const K = TIERS.length;
  const byLeague = new Map<number, Map<number, number>>();
  const leagueTier = new Float64Array(NL * K);
  for (let k = 0; k < recs.length; k++) {
    const r = recs[k]!;
    if (r.league < 0) continue;
    const w = weights[k]! * (r.wa + r.wb);
    leagueTier[r.league * K + r.tier]! += w;
    for (const t of [r.a, r.b]) {
      const mm = byLeague.get(t) ?? new Map<number, number>();
      mm.set(r.league, (mm.get(r.league) ?? 0) + w);
      byLeague.set(t, mm);
    }
  }
  const own = new Float64Array(NL);
  const theirs = new Float64Array(NL);
  for (const mm of byLeague.values()) {
    let total = 0;
    for (const w of mm.values()) total += w;
    for (const [l, w] of mm) {
      own[l]! += (w * w) / total;
      theirs[l]! += w;
    }
  }
  const share = Float64Array.from(own, (w, l) => (theirs[l]! > 0 ? w / theirs[l]! : 0));
  const tierIndex = new Int8Array(NL);
  for (let l = 0; l < NL; l++) {
    let best = K - 1;
    for (let k = 0; k < K; k++) if (leagueTier[l * K + k]! > leagueTier[l * K + best]!) best = k;
    tierIndex[l] = best;
  }
  const open = Uint8Array.from(share, (x, l) => (x < 1 / 3 || tierIndex[l] === 0 ? 1 : 0));
  const home = new Int32Array(n).fill(-1);
  for (const [t, mm] of byLeague) {
    let best = -1;
    let top = 0;
    for (const [l, w] of mm)
      if (!open[l] && (w > top || (w === top && l < best))) [best, top] = [l, w];
    home[t] = best;
  }
  const info = Array.from({ length: NL }, (_, l) => ({
    tierIndex: tierIndex[l]!,
    tier: TIERS[tierIndex[l]!]!,
    open: open[l] === 1,
    share: share[l]!,
    teams: 0,
    inside: 0,
    cross: 0,
  }));
  for (let t = 0; t < n; t++) if (home[t]! >= 0) info[home[t]!]!.teams++;
  for (let k = 0; k < recs.length; k++) {
    const r = recs[k]!;
    const ha = home[r.a]!;
    const hb = home[r.b]!;
    const maps = weights[k]! * (r.wa + r.wb);
    if (ha >= 0 && hb >= 0 && ha !== hb) {
      info[ha]!.cross += maps;
      info[hb]!.cross += maps;
    } else if (ha >= 0 && ha === hb) info[ha]!.inside += maps;
  }
  return { home, info };
}

/**
 * H⁻¹·rhs by conjugate gradients preconditioned by the diagonal, for a contrast's variance:
 * the same method as the fit's Newton steps, run to a tighter end.
 */
function solve(
  times: (v: Float64Array, out: Float64Array) => void,
  dg: Float64Array,
  rhs: Float64Array,
): Float64Array {
  const size = rhs.length;
  const out = new Float64Array(size);
  const res = Float64Array.from(rhs);
  const z = Float64Array.from(res, (r, i) => r / dg[i]!);
  const dir = Float64Array.from(z);
  const hd = new Float64Array(size);
  let rz = 0;
  let rr0 = 0;
  for (let i = 0; i < size; i++) {
    rz += res[i]! * z[i]!;
    rr0 += res[i]! * res[i]!;
  }
  for (let it = 0; it < 2000 && rr0 > 0; it++) {
    times(dir, hd);
    let dHd = 0;
    for (let i = 0; i < size; i++) dHd += dir[i]! * hd[i]!;
    if (dHd <= 0) break;
    const alpha = rz / dHd;
    let rr = 0;
    for (let i = 0; i < size; i++) {
      out[i]! += alpha * dir[i]!;
      res[i]! -= alpha * hd[i]!;
      rr += res[i]! * res[i]!;
    }
    if (rr < 1e-12 * rr0) break;
    let next = 0;
    for (let i = 0; i < size; i++) {
      z[i] = res[i]! / dg[i]!;
      next += res[i]! * z[i]!;
    }
    const beta = next / rz;
    rz = next;
    for (let i = 0; i < size; i++) dir[i] = z[i]! + beta * dir[i]!;
  }
  return out;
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

/**
 * Places within a game, 1 for the strongest, for the teams that are settled and recent: the rule
 * before Kiming Rating v2's table rules (`table.ts`, which the store's rows use since), kept for
 * the studies that compare with it.
 */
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
