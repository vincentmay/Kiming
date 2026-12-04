/**
 * RATINGS-V2.md round 2, §4.10: Elo with FIDE-style K schedules, on maps. Each side moves by its
 * own K (FIDE Rating Regulations 2024, art. 8.3.3: 40 for a newcomer's first 30 games, then 20,
 * 10 from 2400): K = k0 while the team has played fewer than n maps, then k1. Options:
 *  - ts=1: a newcomer starts at its tier's mean rating (of teams with n+ maps) instead of 1500,
 *    the analogue of FIDE's initial rating from a first event's performance;
 *  - cap=400: differences beyond `cap` points count as `cap` (FIDE's 400-point rule, art. 8.3.1);
 *  - is, ia: K multiplied for tier S and tier A maps; if, ip: for finals and playoffs (stage of
 *    the event, `stageOf`): importance weights in the manner of the World Football Elo ratings.
 */
import { seriesOutcome } from "../../../../packages/domain/src/predict/series.ts";
import type { Model } from "../models.ts";
import { type Res2, stageOf } from "./common.ts";

export interface Elo2Options {
  name: string;
  k0: number;
  k1: number;
  n: number;
  tierStart?: boolean;
  cap?: number;
  imp?: { s?: number; a?: number; final?: number; playoff?: number };
}

export function elo2(o: Elo2Options): Model {
  const rating = new Map<string, number>();
  const maps = new Map<string, number>();
  const tierSum = new Map<string, [number, number]>();
  const pOf = (d: number) =>
    1 / (1 + 10 ** (-(o.cap ? Math.max(-o.cap, Math.min(o.cap, d)) : d) / 400));
  const startOf = (tier: string) => {
    if (!o.tierStart) return 1500;
    const t = tierSum.get(tier);
    return t && t[1] >= 10 ? t[0] : 1500;
  };
  const get = (team: string, tier: string) => {
    let r = rating.get(team);
    if (r === undefined) {
      r = startOf(tier);
      rating.set(team, r);
    }
    return r;
  };
  return {
    name: o.name,
    predict(r) {
      const d = get(r.a, r.tier) - get(r.b, r.tier);
      const out = seriesOutcome(pOf(d), r.bestOf);
      return {
        p: out.draw ? out.win / (out.win + out.loss) : out.win,
        firm: true,
        d: (d * Math.LN10) / 400,
      };
    },
    add(day) {
      const moves = new Map<string, number>();
      for (const r of day as Res2[]) {
        const [sa, sb] = r.score;
        if (sa + sb === 0) continue;
        const ra = get(r.a, r.tier);
        const rb = get(r.b, r.tier);
        const e = pOf(ra - rb);
        const st = stageOf(r);
        const w =
          (r.tier === "s" ? (o.imp?.s ?? 1) : r.tier === "a" ? (o.imp?.a ?? 1) : 1) *
          (st === "final" ? (o.imp?.final ?? 1) : st === "playoff" ? (o.imp?.playoff ?? 1) : 1);
        const surprise = sa - (sa + sb) * e;
        const ka = (maps.get(r.a) ?? 0) < o.n ? o.k0 : o.k1;
        const kb = (maps.get(r.b) ?? 0) < o.n ? o.k0 : o.k1;
        moves.set(r.a, (moves.get(r.a) ?? 0) + ka * w * surprise);
        moves.set(r.b, (moves.get(r.b) ?? 0) - kb * w * surprise);
        maps.set(r.a, (maps.get(r.a) ?? 0) + sa + sb);
        maps.set(r.b, (maps.get(r.b) ?? 0) + sa + sb);
      }
      for (const [t, d] of moves) rating.set(t, rating.get(t)! + d);
      // Tier means of established teams (a slow running mean), for newcomers' starts.
      if (o.tierStart)
        for (const r of day as Res2[])
          for (const t of [r.a, r.b])
            if ((maps.get(t) ?? 0) >= o.n) {
              const s = tierSum.get(r.tier) ?? [1500, 0];
              s[0] =
                s[1] < 10
                  ? (s[0] * s[1] + rating.get(t)!) / (s[1] + 1)
                  : 0.99 * s[0] + 0.01 * rating.get(t)!;
              s[1]++;
              tierSum.set(r.tier, s);
            }
    },
  };
}
