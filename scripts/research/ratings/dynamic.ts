/**
 * The strengths of `packages/domain/src/predict/strength.ts`, with what the change-over-time
 * study (docs/research/RATINGS.md §11) tests on top. Research code: the shipped model is not
 * touched, and with no option below set this fit is the shipped one, number for number
 * (`change.ts check`).
 *
 * What it adds, each one a way for a strength to move faster than the half-life lets it:
 *
 * - **Epochs.** A team's own part may be split in time into several parts, one per stretch
 *   between change points, each a random step from the one before:
 *   θ(e) ~ N(θ(e − 1), v). This is a state-space (random-walk) model of strength, fitted as a
 *   smoother like TrueSkill Through Time (Dangauthier et al. 2007) and Glickman's (1999) dynamic
 *   paired comparisons. The step's variance v comes from what lies between the two parts:
 *   - `drift`: q² per `days` of calendar time (a slow, steady wander);
 *   - `breakJump`: q² when the team comes back from `gap` days without play (off-season);
 *   - `rosterJump`: q² when its line-up changed by at least `share` (§4.7's players still
 *     carry their own parts; this is what the team as a whole may change beyond them);
 *   - `dates`: q² at days when the game changed for every team (a season start, a patch);
 *   - `form`: q² at `days` before the fit, so that the last few weeks get a part of their own
 *     (a fast "form" component on top of the slow strength).
 *   A team's first part is pulled to its middle as in the shipped model; the latest part is its
 *   strength now. How sure the latest part is comes from a scalar Kalman filter along the
 *   team's chain (the diagonal of the fit's curvature would ignore the chain's correlation).
 * - **`prePatch`**: maps played before the latest of some dates count `factor` times as much.
 * - **League middles** (`league`): a team's middle is the middle of the league it mostly plays
 *   in (from the events table), and each league's middle is pulled to its usual tier's middle
 *   with spread `sd`: a three-level hierarchy, tier → league → team. `cross` multiplies the
 *   weight of maps between teams of different leagues (internationals), the only maps that say
 *   how leagues compare.
 */

import {
  type Forecast,
  SCALE,
  TIERS,
  forecastOf,
  tierOf,
} from "../../../packages/domain/src/predict/forecast.ts";
import {
  STRENGTH_MODEL,
  type Strength,
  type StrengthOptions,
} from "../../../packages/domain/src/predict/strength.ts";

const DAY = 24 * 60 * 60 * 1000;

export interface DynamicOptions extends StrengthOptions {
  drift?: { days: number; q: number };
  /** `pull`: the part after the break is also pulled to its middle, with pull × the team prior (a regression to the mean, as FiveThirtyEight does between seasons). */
  breakJump?: { gap: number; q: number; pull?: number };
  rosterJump?: { share: number; q: number };
  /** Days since 1970-01-01. */
  dates?: { days: number[]; q: number; pull?: number };
  form?: { days: number; q: number };
  prePatch?: { days: number[]; factor: number };
  /**
   * `open` (default true): a league whose participants play most of their maps elsewhere (an
   * international or an open circuit: under a third of their maps) is nobody's usual league,
   * so that Worlds or a Major does not become the home of the teams that reach it.
   */
  league?: { sd: number; cross?: number; open?: boolean };
}

export interface Played {
  at: number;
  teams: readonly [string, string];
  score?: readonly number[];
  winner?: number;
  tier?: string;
  lineups?: readonly [readonly string[] | undefined, readonly string[] | undefined];
  /** The league the series was played in, where known. */
  league?: string;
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
  league: number;
}

export interface LeagueStrength {
  league: string;
  /** The league's middle on the familiar scale. */
  rating: number;
  /**
   * How sure the league's gap to the average of the compared leagues is (one deviation, in
   * points): cᵀH⁻¹c for that contrast, so it counts how well the league is tied to the others
   * by cross-league maps. The diagonal of the curvature would not see that at all.
   */
  deviation: number;
  tier: string;
  /** An international or open event: nobody's usual league; no middle of its own is shown. */
  open: boolean;
  /** Its share of its participants' maps. */
  share: number;
  /** Teams whose usual league it is. */
  teams: number;
  /** Maps (each at its weight) its teams played inside it and against other leagues' teams. */
  inside: number;
  cross: number;
}

/** 1 − the share of the larger line-up that is in both. */
export function changedShare<T>(x: ArrayLike<T>, y: ArrayLike<T>): number {
  if (!x.length || !y.length) return 0;
  const set = new Set(Array.from(x));
  let both = 0;
  for (let i = 0; i < y.length; i++) if (set.has(y[i]!)) both++;
  return 1 - both / Math.max(x.length, y.length);
}

function upperBound(list: readonly number[], x: number) {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid]! <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export class Dynamic {
  readonly options: DynamicOptions;
  private teams = new Map<string, number>();
  private teamIds: string[] = [];
  private players = new Map<string, number>();
  private playerIds: string[] = [];
  private leagues = new Map<string, number>();
  readonly leagueIds: string[] = [];
  private recs: Rec[] = [];
  private lastLineup: Int32Array[] = [];
  private lastPlayed: number[] = [];
  private series: number[] = [];
  /** Change points of each team's own: when it came back from a break, when its line-up changed. */
  private bounds: { at: number; v: number; pull?: number }[][] = [];

  // As of the last fit.
  private latest = new Float64Array(0);
  private latestVar = new Float64Array(0);
  private extra = new Float64Array(0);
  private pending = new Float64Array(0);
  private anchorMean = new Float64Array(0);
  private lastBucket = new Float64Array(0);
  private hBeta = new Float64Array(0);
  private beta = new Float64Array(0);
  private wTeam = new Float64Array(0);
  private home = new Int8Array(0);
  private homeLeague = new Int32Array(0);
  private middle = new Float64Array(TIERS.length);
  private leagueMid = new Float64Array(0);
  private warm = new Map<number, Map<number, number>>();
  private fittedAt: number | undefined;
  private solver:
    | {
        solve: (i: number) => number;
        /** cᵀ H⁻¹ c for a combination c of the parts: the variance of that combination. */
        variance: (c: Map<number, number>) => number;
        size: number;
        tierAt: number;
        leagueAt: number;
        leagueInfo: {
          tier: number;
          open: boolean;
          share: number;
          teams: number;
          inside: number;
          cross: number;
        }[];
      }
    | undefined;

  constructor(options: Partial<DynamicOptions> = {}) {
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
      this.bounds.push([]);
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
    if (!id || !this.options.league) return -1;
    let i = this.leagues.get(id);
    if (i === undefined) {
      i = this.leagueIds.length;
      this.leagues.set(id, i);
      this.leagueIds.push(id);
    }
    return i;
  }

  private lineup(ids: readonly string[] | undefined): Int32Array {
    if (!ids?.length || this.options.playerSd <= 0) return new Int32Array(0);
    return Int32Array.from(ids, (p) => this.player(p));
  }

  add(s: Played): void {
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
    this.recs.push({ a, b, wa, wb, at: s.at, tier, la, lb, league: this.league(s.league) });
    const o = this.options;
    for (const [t, l] of [
      [a, la],
      [b, lb],
    ] as const) {
      if (s.at >= this.lastPlayed[t]!) {
        const list = this.bounds[t]!;
        if (o.breakJump && s.at - this.lastPlayed[t]! >= o.breakJump.gap * DAY)
          list.push({ at: s.at, v: o.breakJump.q ** 2, pull: o.breakJump.pull });
        if (
          o.rosterJump &&
          l.length &&
          changedShare(this.lastLineup[t]!, l) >= o.rosterJump.share &&
          list.at(-1)?.at !== s.at
        )
          list.push({ at: s.at, v: o.rosterJump.q ** 2 });
        if (l.length) this.lastLineup[t] = l;
        this.lastPlayed[t] = s.at;
      }
      this.series[t]!++;
    }
  }

  fit(now: number): void {
    const o = this.options;
    const n = this.teamIds.length;
    const m = this.playerIds.length;
    const K = TIERS.length;
    const NL = this.leagueIds.length;
    const lambda = Math.LN2 / (o.halfLife * DAY);
    const recs = this.recs.filter((r) => r.at < now);
    const R = recs.length;
    const precT = 1 / (o.teamSd * o.teamSd);
    const precP = o.playerSd > 0 ? 1 / (o.playerSd * o.playerSd) : 0;
    const precM = precT;

    let patchAt = -Infinity;
    if (o.prePatch)
      for (const d of o.prePatch.days) if (d * DAY <= now) patchAt = Math.max(patchAt, d * DAY);
    const weights = Float64Array.from(
      recs,
      (r) =>
        Math.exp(-lambda * (now - r.at)) *
        (o.tierWeight[TIERS[r.tier]!] ?? 1) *
        (r.at < patchAt ? o.prePatch!.factor : 1),
    );

    // Each team's usual tier and usual league; each league's usual tier.
    const byTier = new Float64Array(n * K);
    const wTeam = new Float64Array(n);
    const byLeague = new Map<number, Map<number, number>>();
    const leagueTier = new Float64Array(NL * K);
    for (let k = 0; k < R; k++) {
      const r = recs[k]!;
      const w = weights[k]! * (r.wa + r.wb);
      byTier[r.a * K + r.tier]! += w;
      byTier[r.b * K + r.tier]! += w;
      wTeam[r.a]! += w;
      wTeam[r.b]! += w;
      if (r.league >= 0) {
        leagueTier[r.league * K + r.tier]! += w;
        for (const t of [r.a, r.b]) {
          const mm = byLeague.get(t) ?? new Map<number, number>();
          mm.set(r.league, (mm.get(r.league) ?? 0) + w);
          byLeague.set(t, mm);
        }
      }
    }
    const home = new Int8Array(n);
    for (let t = 0; t < n; t++) {
      let best = K - 1;
      for (let k = 0; k < K; k++) if (byTier[t * K + k]! > byTier[t * K + best]!) best = k;
      home[t] = best;
    }
    // Each league's share of its participants' maps: low for internationals and open events,
    // which are nobody's usual league (`league.open`).
    const own = new Float64Array(NL);
    const theirs = new Float64Array(NL);
    // Per participant: the league's share of its maps; averaged over the league's maps, so that a
    // team that played the league once counts for that once.
    for (const mm of byLeague.values()) {
      let total = 0;
      for (const w of mm.values()) total += w;
      for (const [l, w] of mm) {
        own[l]! += (w * w) / total;
        theirs[l]! += w;
      }
    }
    const share = Float64Array.from(own, (w, l) => (theirs[l]! > 0 ? w / theirs[l]! : 0));
    const lTier = new Int8Array(NL);
    for (let l = 0; l < NL; l++) {
      let best = K - 1;
      for (let k = 0; k < K; k++) if (leagueTier[l * K + k]! > leagueTier[l * K + best]!) best = k;
      lTier[l] = best;
    }
    // Open: under a third of its participants' maps, or a tier-S event (a Major, Worlds, MSI).
    const open = Uint8Array.from(share, (x, l) =>
      o.league && o.league.open !== false && (x < 1 / 3 || lTier[l] === 0) ? 1 : 0,
    );
    const homeLeague = new Int32Array(n).fill(-1);
    for (const [t, mm] of byLeague) {
      let best = -1;
      let top = 0;
      for (const [l, w] of mm)
        if (!open[l] && (w > top || (w === top && l < best))) [best, top] = [l, w];
      homeLeague[t] = best;
    }
    const leagueInfo = Array.from({ length: NL }, (_, l) => ({
      tier: lTier[l]!,
      open: open[l] === 1,
      share: share[l]!,
      teams: 0,
      inside: 0,
      cross: 0,
    }));
    for (let t = 0; t < n; t++) if (homeLeague[t]! >= 0) leagueInfo[homeLeague[t]!]!.teams++;
    if (o.league)
      for (let k = 0; k < R; k++) {
        const r = recs[k]!;
        const ha = homeLeague[r.a]!;
        const hb = homeLeague[r.b]!;
        const maps = weights[k]! * (r.wa + r.wb);
        if (ha >= 0 && hb >= 0 && ha !== hb) {
          if (o.league.cross) weights[k] = weights[k]! * o.league.cross;
          leagueInfo[ha]!.cross += maps;
          leagueInfo[hb]!.cross += maps;
        } else if (ha >= 0 && ha === hb) leagueInfo[ha]!.inside += maps;
      }

    // Change points of each team as of now, and the epochs its maps fall in.
    const globalDays = (o.dates?.days ?? []).map((d) => d * DAY).filter((x) => x < now);
    const formAt = o.form ? now - o.form.days * DAY : undefined;
    const bucketOf = (at: number) => (o.drift ? Math.floor(at / (o.drift.days * DAY)) : 0);
    const times: number[][] = [];
    const cum: number[][] = [];
    const pcum: number[][] = [];
    for (let t = 0; t < n; t++) {
      const list: { at: number; v: number; pull?: number }[] = this.bounds[t]!.filter(
        (b) => b.at < now,
      );
      for (const at of globalDays) list.push({ at, v: o.dates!.q ** 2, pull: o.dates!.pull });
      if (formAt !== undefined) list.push({ at: formAt, v: o.form!.q ** 2 });
      list.sort((x, y) => x.at - y.at);
      times.push(list.map((b) => b.at));
      const c = [0];
      for (const b of list) c.push(c.at(-1)! + b.v);
      cum.push(c);
      const cp = [0];
      for (const b of list) cp.push(cp.at(-1)! + (b.pull ?? 0));
      pcum.push(cp);
    }
    const epochKey = (t: number, at: number) => upperBound(times[t]!, at) * 1e7 + bucketOf(at);
    const epochOf: Map<number, number>[] = Array.from({ length: n }, () => new Map());
    const epochTeam: number[] = [];
    const epochKeyOf: number[] = [];
    const ea = new Int32Array(R);
    const eb = new Int32Array(R);
    const epoch = (t: number, at: number) => {
      const key = epochKey(t, at);
      let e = epochOf[t]!.get(key);
      if (e === undefined) {
        e = epochTeam.length;
        epochOf[t]!.set(key, e);
        epochTeam.push(t);
        epochKeyOf.push(key);
      }
      return e;
    };
    for (let k = 0; k < R; k++) {
      ea[k] = epoch(recs[k]!.a, recs[k]!.at);
      eb[k] = epoch(recs[k]!.b, recs[k]!.at);
    }
    const E = epochTeam.length;
    const P0 = E;
    const T0 = E + m;
    const L0 = E + m + K;
    const size = L0 + (o.league ? NL : 0);

    // The priors, as edges: ½·prec·(x_i − x_j)², with j = −1 for 0.
    const ei: number[] = [];
    const ej: number[] = [];
    const ep: number[] = [];
    const edge = (i: number, j: number, prec: number) => {
      ei.push(i);
      ej.push(j);
      ep.push(prec);
    };
    const chains: number[][] = [];
    const pulled = new Map<number, number>();
    const anchorOf = new Int32Array(n).fill(-1);
    const stepVar: number[][] = [];
    for (let t = 0; t < n; t++) {
      const list = [...epochOf[t]!.entries()].sort((x, y) => x[0] - y[0]).map(([, e]) => e);
      chains.push(list);
      const vars: number[] = [];
      if (!list.length) {
        stepVar.push(vars);
        continue;
      }
      const anchor =
        o.league && homeLeague[t]! >= 0 ? L0 + homeLeague[t]! : o.tierPrior ? T0 + home[t]! : -1;
      anchorOf[t] = anchor;
      edge(list[0]!, anchor, precT);
      for (let i = 1; i < list.length; i++) {
        const k1 = epochKeyOf[list[i - 1]!]!;
        const k2 = epochKeyOf[list[i]!]!;
        const b1 = Math.floor(k1 / 1e7);
        const b2 = Math.floor(k2 / 1e7);
        const v =
          cum[t]![b2]! - cum[t]![b1]! + (o.drift ? o.drift.q ** 2 * ((k2 % 1e7) - (k1 % 1e7)) : 0);
        vars.push(Math.max(v, 1e-6));
        edge(list[i - 1]!, list[i]!, 1 / Math.max(v, 1e-6));
        const pull = pcum[t]![b2]! - pcum[t]![b1]!;
        if (pull > 0) {
          edge(list[i]!, anchor, pull * precT);
          pulled.set(list[i]!, pull * precT);
        }
      }
      stepVar.push(vars);
    }
    for (let q = 0; q < m; q++) edge(P0 + q, -1, precP);
    if (o.tierPrior) for (let k = 0; k < K; k++) edge(T0 + k, -1, precM);
    else for (let k = 0; k < K; k++) edge(T0 + k, -1, 1);
    if (o.league)
      for (let l = 0; l < NL; l++)
        edge(L0 + l, o.tierPrior ? T0 + lTier[l]! : -1, 1 / o.league.sd ** 2);
    const EI = Int32Array.from(ei);
    const EJ = Int32Array.from(ej);
    const EP = Float64Array.from(ep);

    // Start from the last fit.
    const x = new Float64Array(size);
    for (let e = 0; e < E; e++) {
      const t = epochTeam[e]!;
      const w = this.warm.get(t);
      x[e] = w?.get(epochKeyOf[e]!) ?? (t < this.latest.length ? this.latest[t]! : 0);
    }
    x.set(this.beta.subarray(0, Math.min(m, this.beta.length)), P0);
    x.set(this.middle, T0);
    if (o.league) x.set(this.leagueMid.subarray(0, Math.min(NL, this.leagueMid.length)), L0);

    const sideOf = (v: Float64Array, e: number, l: Int32Array) => {
      let s = v[e]!;
      if (l.length) {
        let sum = 0;
        for (const q of l) sum += v[P0 + q]!;
        s += sum / l.length;
      }
      return s;
    };
    const curv = new Float64Array(R);

    const evaluate = (v: Float64Array, grad?: Float64Array): number => {
      let f = 0;
      grad?.fill(0);
      for (let k = 0; k < R; k++) {
        const r = recs[k]!;
        const w = weights[k]!;
        const d = sideOf(v, ea[k]!, r.la) - sideOf(v, eb[k]!, r.lb);
        const softA = d > 0 ? Math.log1p(Math.exp(-d)) : -d + Math.log1p(Math.exp(d));
        const softB = softA + d;
        f += w * (r.wa * softA + r.wb * softB);
        if (!grad) continue;
        const p = 1 / (1 + Math.exp(-d));
        const total = r.wa + r.wb;
        const res = w * (total * p - r.wa);
        curv[k] = w * total * p * (1 - p);
        grad[ea[k]!]! += res;
        grad[eb[k]!]! -= res;
        for (const q of r.la) grad[P0 + q]! += res / r.la.length;
        for (const q of r.lb) grad[P0 + q]! -= res / r.lb.length;
      }
      for (let k = 0; k < EI.length; k++) {
        const i = EI[k]!;
        const j = EJ[k]!;
        const gap = v[i]! - (j >= 0 ? v[j]! : 0);
        f += 0.5 * EP[k]! * gap * gap;
        if (grad) {
          grad[i]! += EP[k]! * gap;
          if (j >= 0) grad[j]! -= EP[k]! * gap;
        }
      }
      return f;
    };

    const timesH = (v: Float64Array, out: Float64Array) => {
      out.fill(0);
      for (let k = 0; k < R; k++) {
        const r = recs[k]!;
        const hs = curv[k]! * (sideOf(v, ea[k]!, r.la) - sideOf(v, eb[k]!, r.lb));
        out[ea[k]!]! += hs;
        out[eb[k]!]! -= hs;
        for (const q of r.la) out[P0 + q]! += hs / r.la.length;
        for (const q of r.lb) out[P0 + q]! -= hs / r.lb.length;
      }
      for (let k = 0; k < EI.length; k++) {
        const i = EI[k]!;
        const j = EJ[k]!;
        const gap = EP[k]! * (v[i]! - (j >= 0 ? v[j]! : 0));
        out[i]! += gap;
        if (j >= 0) out[j]! -= gap;
      }
    };

    const diagonal = () => {
      const dg = new Float64Array(size);
      const mm = new Float64Array(m);
      const hData = new Float64Array(E);
      for (let k = 0; k < R; k++) {
        const r = recs[k]!;
        const h = curv[k]!;
        dg[ea[k]!]! += h;
        dg[eb[k]!]! += h;
        hData[ea[k]!]! += h;
        hData[eb[k]!]! += h;
        const na = r.la.length;
        const nb = r.lb.length;
        for (const q of r.la) {
          dg[P0 + q]! += h / (na * na);
          mm[q]! += h / na;
        }
        for (const q of r.lb) {
          dg[P0 + q]! += h / (nb * nb);
          mm[q]! += h / nb;
        }
      }
      for (let k = 0; k < EI.length; k++) {
        dg[EI[k]!]! += EP[k]!;
        if (EJ[k]! >= 0) dg[EJ[k]!]! += EP[k]!;
      }
      for (let q = 0; q < m; q++) mm[q]! += precP;
      return { dg, mm, hData };
    };

    const pcg = (
      rhs: Float64Array,
      dg: Float64Array,
      out: Float64Array,
      iters: number,
      tol: number,
    ) => {
      const res = new Float64Array(size);
      const z = new Float64Array(size);
      const dir = new Float64Array(size);
      const hd = new Float64Array(size);
      out.fill(0);
      let rz = 0;
      let rr0 = 0;
      for (let i = 0; i < size; i++) {
        res[i] = rhs[i]!;
        z[i] = res[i]! / dg[i]!;
        dir[i] = z[i]!;
        rz += res[i]! * z[i]!;
        rr0 += res[i]! * res[i]!;
      }
      for (let cg = 0; cg < iters && rr0 > 0; cg++) {
        timesH(dir, hd);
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
        if (rr < tol * rr0) break;
        let rzNext = 0;
        for (let i = 0; i < size; i++) {
          z[i] = res[i]! / dg[i]!;
          rzNext += res[i]! * z[i]!;
        }
        const beta = rzNext / rz;
        rz = rzNext;
        for (let i = 0; i < size; i++) dir[i] = z[i]! + beta * dir[i]!;
      }
    };

    const grad = new Float64Array(size);
    const step = new Float64Array(size);
    const trial = new Float64Array(size);
    const neg = new Float64Array(size);
    let f = evaluate(x, grad);
    for (let iter = 0; iter < o.maxSteps; iter++) {
      const { dg } = diagonal();
      for (let i = 0; i < size; i++) neg[i] = -grad[i]!;
      pcg(neg, dg, step, 250, 1e-10);
      let slope = 0;
      for (let i = 0; i < size; i++) slope += grad[i]! * step[i]!;
      let t = 1;
      for (let tries = 0; tries < 30; tries++) {
        for (let i = 0; i < size; i++) trial[i] = x[i]! + t * step[i]!;
        if (evaluate(trial) <= f + 1e-4 * t * slope) break;
        t /= 2;
      }
      let biggest = 0;
      for (let i = 0; i < size; i++) biggest = Math.max(biggest, Math.abs(t * step[i]!));
      x.set(trial);
      f = evaluate(x, grad);
      if (biggest < o.tolerance) break;
    }

    const { dg, mm, hData } = diagonal();
    // Each team's latest part, and how sure it is: a Kalman filter along its chain.
    const latest = new Float64Array(n);
    const latestVar = new Float64Array(n);
    const extra = new Float64Array(n);
    const pending = new Float64Array(n);
    const anchorMean = new Float64Array(n);
    const lastBucket = new Float64Array(n);
    const warm = new Map<number, Map<number, number>>();
    for (let t = 0; t < n; t++) {
      const list = chains[t]!;
      if (!list.length) {
        latest[t] = this.latest[t] ?? 0;
        latestVar[t] = o.teamSd ** 2;
        continue;
      }
      let P = 1 / (precT + hData[list[0]!]!);
      for (let i = 1; i < list.length; i++)
        P = 1 / (1 / (P + stepVar[t]![i - 1]!) + hData[list[i]!]! + (pulled.get(list[i]!) ?? 0));
      const last = list.at(-1)!;
      latest[t] = x[last]!;
      latestVar[t] = P;
      const key = epochKeyOf[last]!;
      const b = Math.floor(key / 1e7);
      extra[t] = cum[t]!.at(-1)! - cum[t]![b]!;
      pending[t] = pcum[t]!.at(-1)! - pcum[t]![b]!;
      anchorMean[t] = anchorOf[t]! >= 0 ? x[anchorOf[t]!]! : 0;
      lastBucket[t] = key % 1e7;
      const w = new Map<number, number>();
      for (const e of list) w.set(epochKeyOf[e]!, x[e]!);
      warm.set(t, w);
    }
    this.latest = latest;
    this.latestVar = latestVar;
    this.extra = extra;
    this.pending = pending;
    this.anchorMean = anchorMean;
    this.lastBucket = lastBucket;
    this.warm = warm;
    this.beta = x.slice(P0, P0 + m);
    this.hBeta = mm;
    this.middle = x.slice(T0, T0 + K);
    this.leagueMid = o.league ? x.slice(L0, L0 + NL) : new Float64Array(0);
    this.wTeam = wTeam;
    this.home = home;
    this.homeLeague = homeLeague;
    this.fittedAt = now;
    this.solver = {
      size,
      tierAt: T0,
      leagueAt: L0,
      leagueInfo,
      solve: (i: number) => {
        const rhs = new Float64Array(size);
        rhs[i] = 1;
        const out = new Float64Array(size);
        pcg(rhs, dg, out, 2000, 1e-12);
        return out[i]!;
      },
      variance: (c: Map<number, number>) => {
        const rhs = new Float64Array(size);
        for (const [i, v] of c) rhs[i] = v;
        const out = new Float64Array(size);
        pcg(rhs, dg, out, 2000, 1e-12);
        let s = 0;
        for (const [i, v] of c) s += v * out[i]!;
        return s;
      },
    };
  }

  /** A side's strength and how unsure it is, on the logistic scale, as of `now`. */
  private side(team: string, now: number, lineup?: readonly string[], tier?: string) {
    const t = this.teams.get(team);
    const o = this.options;
    let base: { mean: number; variance: number };
    if (t === undefined || t >= this.latestVar.length || !this.latestVar[t]) {
      const k = TIERS.indexOf(tierOf(tier) ?? "d");
      base = { mean: o.tierPrior ? this.middle[k]! : 0, variance: o.teamSd * o.teamSd };
    } else {
      let variance = this.latestVar[t]! + this.extra[t]!;
      if (o.drift) {
        const gap = Math.floor(now / (o.drift.days * DAY)) - this.lastBucket[t]!;
        variance += o.drift.q ** 2 * Math.max(0, gap);
      }
      let pull = this.pending[t]!;
      if (o.breakJump && now - this.lastPlayed[t]! >= o.breakJump.gap * DAY) {
        variance += o.breakJump.q ** 2;
        pull += o.breakJump.pull ?? 0;
      }
      if (o.rosterJump && lineup?.length) {
        const ids = lineup.map((p) => this.players.get(p) ?? -1);
        if (changedShare(this.lastLineup[t]!, ids) >= o.rosterJump.share)
          variance += o.rosterJump.q ** 2;
      }
      let mean = this.latest[t]!;
      if (pull > 0) {
        // A break not yet followed by a map: the step towards the middle the fit would take.
        const prec = pull / (o.teamSd * o.teamSd);
        mean = (mean / variance + this.anchorMean[t]! * prec) / (1 / variance + prec);
        variance = 1 / (1 / variance + prec);
      }
      base = { mean, variance };
    }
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
    const k = players.length;
    return { mean: base.mean + mean / k, variance: base.variance + variance / (k * k) };
  }

  /** A side's strength as of the last fit, on the logistic scale, with the given line-up. */
  sideMean(team: string, now: number, lineup?: readonly string[]): number {
    return this.side(team, now, lineup).mean;
  }

  strength(team: string, now = this.fittedAt ?? 0): Strength | undefined {
    const t = this.teams.get(team);
    if (t === undefined || this.fittedAt === undefined) return undefined;
    const s = this.side(team, now);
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

  homeLeagueOf(team: string): string | undefined {
    const t = this.teams.get(team);
    const l = t === undefined ? -1 : (this.homeLeague[t] ?? -1);
    return l >= 0 ? this.leagueIds[l] : undefined;
  }

  homeTierOf(team: string): string | undefined {
    const t = this.teams.get(team);
    return t === undefined ? undefined : TIERS[this.home[t] ?? TIERS.length - 1];
  }

  /**
   * The deviation, in points, of part `i` less the average of the parts `group`: how sure its
   * gap to the others is. The whole scale can slide a little (only differences are seen in
   * results), so a part's own marginal deviation would overstate what a viewer cares about.
   */
  private contrastDeviation(i: number, group: readonly number[]): number {
    const s = this.solver!;
    const c = new Map<number, number>();
    for (const j of group) c.set(j, -1 / group.length);
    c.set(i, (c.get(i) ?? 0) + 1);
    return SCALE * Math.sqrt(Math.max(0, s.variance(c)));
  }

  /** How sure the gap between two leagues' middles is: one deviation, in points. */
  leagueGap(a: string, b: string): number {
    const s = this.solver;
    const i = this.leagues.get(a);
    const j = this.leagues.get(b);
    if (!s || i === undefined || j === undefined) return NaN;
    return this.contrastDeviation(s.leagueAt + i, [s.leagueAt + j]);
  }

  /** The tiers' middles, with how sure each one's gap to the tiers' average is. */
  middles(withDeviation = true): { tier: string; rating: number; deviation: number }[] {
    const s = this.solver;
    const group = TIERS.map((_, k) => (s?.tierAt ?? 0) + k);
    return TIERS.map((tier, k) => ({
      tier,
      rating: 1500 + SCALE * this.middle[k]!,
      deviation: withDeviation && s ? this.contrastDeviation(s.tierAt + k, group) : NaN,
    }));
  }

  /**
   * Every league's middle. The deviation is of its gap to the average of the closed leagues with
   * at least `minTeams` teams (one solve per league: weekly, not daily).
   */
  leagueStrengths(withDeviation = true, minTeams = 4): LeagueStrength[] {
    if (!this.options.league || !this.solver) return [];
    const s = this.solver;
    const group = this.leagueIds
      .map((_, l) => l)
      .filter((l) => !s.leagueInfo[l]!.open && s.leagueInfo[l]!.teams >= minTeams)
      .map((l) => s.leagueAt + l);
    return this.leagueIds.map((league, l) => ({
      league,
      rating: 1500 + SCALE * this.leagueMid[l]!,
      deviation:
        withDeviation && group.includes(s.leagueAt + l)
          ? this.contrastDeviation(s.leagueAt + l, group)
          : NaN,
      tier: TIERS[s.leagueInfo[l]!.tier]!,
      open: s.leagueInfo[l]!.open,
      share: s.leagueInfo[l]!.share,
      teams: s.leagueInfo[l]!.teams,
      inside: s.leagueInfo[l]!.inside,
      cross: s.leagueInfo[l]!.cross,
    }));
  }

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
    const sa = this.side(a, now, lineups?.[0], tier);
    const sb = this.side(b, now, lineups?.[1], tier);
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
