/**
 * PLAYER-RATINGS.md §5.2: per-map performance scores of each player, standardised within role.
 *
 * Every score is a z-score against the player's role, measured on the maps of the two quarters
 * before the map's quarter (so a score never uses the future, and drifts of the game, patches
 * and meta, are followed). Four kinds, each the mean of its signed z-scores:
 *
 * - `box`   per-minute statistics as they stand (HLTV/VLR/Oracle's Elixir style box scores).
 * - `share` the player's share of the team's kills+assists, deaths, gold, damage (and farm,
 *           vision): the team's own level cancels out (Oracle's Elixir's "shares").
 * - `opp`   the player's statistics minus those of the opponent in the same role (a lane
 *           matchup, "GD@15"-style but over the whole map): the opponent's level cancels out.
 * - `win`   the `box` z-scores weighted by how strongly each goes with winning in that role,
 *           weights fitted on 2021 only (PandaSkill / STRATZ IMP style; De Bois et al. 2025).
 *
 * - `lane`  Dota 2 only: gold, experience and last hits at minute 10 minus the opponent's in the
 *           same role (the laning phase, where a player depends least on the team; Oracle's
 *           Elixir's GD@15 is League's version). Maps without the minute-10 values score 0.
 *
 * `hero` variants standardise within role × hero (champion) where the hero has 30+ lines in the
 * reference, else within role (STRATZ's IMP is standardised per hero).
 */

import { type Line, type PGame, type PMap, teamSums } from "./load.ts";
import { logisticFit } from "./stats.ts";

/** Statistics used, with their sign (deaths count against). */
export const BOX: Record<PGame, [string, number][]> = {
  dota2: [
    ["kpm", 1],
    ["dpm", -1],
    ["apm", 1],
    ["goldpm", 1],
    ["xppm", 1],
    ["cspm", 1],
    ["dmgpm", 1],
    ["towerpm", 1],
    ["healpm", 1],
    ["wardpm", 1],
    ["stunpm", 1],
  ],
  lol: [
    ["kpm", 1],
    ["dpm", -1],
    ["apm", 1],
    ["goldpm", 1],
    ["cspm", 1],
    ["dmgpm", 1],
    ["vspm", 1],
  ],
};
const SHARE: Record<PGame, [string, number][]> = {
  dota2: [
    ["kp", 1],
    ["dshare", -1],
    ["goldshare", 1],
    ["dmgshare", 1],
    ["csshare", 1],
    ["wardshare", 1],
  ],
  lol: [
    ["kp", 1],
    ["dshare", -1],
    ["goldshare", 1],
    ["dmgshare", 1],
    ["csshare", 1],
    ["vsshare", 1],
  ],
};
const OPP: Record<PGame, [string, number][]> = {
  dota2: [
    ["goldpm_o", 1],
    ["xppm_o", 1],
    ["cspm_o", 1],
    ["dmgpm_o", 1],
    ["kd_o", 1],
  ],
  lol: [
    ["goldpm_o", 1],
    ["cspm_o", 1],
    ["dmgpm_o", 1],
    ["vspm_o", 1],
    ["kd_o", 1],
  ],
};
const LANE: [string, number][] = [
  ["g10_o", 1],
  ["x10_o", 1],
  ["lh10_o", 1],
];
export const KINDS = ["box", "share", "opp", "win", "boxhero", "lane"] as const;
export type Kind = (typeof KINDS)[number];
/** The kinds a game has: `lane` needs minute-10 values, which only Dota 2's source gives. */
export const kindsOf = (game: PGame): Kind[] =>
  KINDS.filter((k) => k !== "lane" || game === "dota2");

/** Adds the derived statistics (per minute, shares, against the opponent in the same role). */
export function derive(m: PMap): Record<string, number>[] {
  const sums = teamSums(m);
  const out = m.lines.map((l) => {
    const s = l.s;
    const t = sums[l.side];
    const per = (x: number) => x / m.minutes;
    const share = (x: number, tot: number | undefined) => (tot ? x / tot : 0.2);
    return {
      kpm: per(s.k!),
      dpm: per(s.d!),
      apm: per(s.a!),
      goldpm: s.goldpm!,
      xppm: s.xppm ?? 0,
      cspm: s.cspm!,
      dmgpm: s.dmgpm!,
      towerpm: s.towerpm ?? 0,
      healpm: s.healpm ?? 0,
      wardpm: s.wardpm ?? 0,
      stunpm: s.stunpm ?? 0,
      vspm: s.vspm ?? 0,
      kp: share(s.k! + s.a!, t.k),
      dshare: share(s.d!, t.d),
      goldshare: share(s.nw!, t.nw),
      dmgshare: share(s.dmgpm!, t.dmgpm),
      csshare: share(s.cspm!, t.cspm),
      wardshare: share(s.wardpm ?? 0, t.wardpm),
      vsshare: share(s.vspm ?? 0, t.vspm),
    } as Record<string, number>;
  });
  m.lines.forEach((l, i) => {
    const j = m.lines.findIndex((o) => o.side !== l.side && o.role === l.role);
    const o = j >= 0 ? out[j]! : undefined;
    const me = out[i]!;
    me.goldpm_o = o ? me.goldpm! - o.goldpm! : 0;
    me.xppm_o = o ? me.xppm! - o.xppm! : 0;
    me.cspm_o = o ? me.cspm! - o.cspm! : 0;
    me.dmgpm_o = o ? me.dmgpm! - o.dmgpm! : 0;
    me.vspm_o = o ? me.vspm! - o.vspm! : 0;
    me.kd_o = o ? me.kpm! - me.dpm! - (o.kpm! - o.dpm!) : 0;
    const ls = m.lines[i]!.s;
    const os = j >= 0 ? m.lines[j]!.s : undefined;
    const dif = (k: string) =>
      os && Number.isFinite(ls[k]) && Number.isFinite(os[k]) ? ls[k]! - os[k]! : 0;
    me.g10_o = dif("g10");
    me.x10_o = dif("x10");
    me.lh10_o = dif("lh10");
  });
  return out;
}

/** The roles of a map's lines (Dota 2: as settled per player and year by `settleRoles`). */
function rolesOf(m: PMap): number[] {
  return m.lines.map((l) => l.role);
}

interface Ref {
  n: number;
  mean: Record<string, number>;
  sd: Record<string, number>;
}
function refOf(rows: Record<string, number>[]): Ref {
  const mean: Record<string, number> = {};
  const sd: Record<string, number> = {};
  const keys = Object.keys(rows[0] ?? {});
  for (const k of keys) {
    let s = 0;
    for (const r of rows) s += r[k]!;
    const mu = s / rows.length;
    let v = 0;
    for (const r of rows) v += (r[k]! - mu) ** 2;
    mean[k] = mu;
    sd[k] = Math.sqrt(v / Math.max(1, rows.length - 1)) || 1;
  }
  return { n: rows.length, mean, sd };
}

export interface Scored {
  map: PMap;
  /** Per line (same order as map.lines): each kind's score. */
  score: Record<Kind, number>[];
  /** Per line: the box z-scores (for fitting weights). */
  zbox: number[][];
}

const quarterOf = (day: number) => {
  const d = new Date(day * 86400000);
  return d.getUTCFullYear() * 4 + Math.floor(d.getUTCMonth() / 3);
};

/** Scores every map; maps of the first two quarters are standardised on themselves. */
export function scoreAll(maps: PMap[]): Scored[] {
  const game = maps[0]!.game;
  const derived = maps.map(derive);
  const roles = maps.map(rolesOf);
  const quarters = maps.map((m) => quarterOf(m.day));
  const firstQ = quarters[0]!;
  // Reference per quarter: the two quarters before (the first two use the first two).
  const refs = new Map<number, { role: Ref[]; hero: Map<string, Ref> }>();
  const qs = [...new Set(quarters)];
  for (const q of qs) {
    const lo = q - firstQ < 2 ? firstQ : q - 2;
    const hi = q - firstQ < 2 ? firstQ + 2 : q;
    const byRole: Record<string, number>[][] = [[], [], [], [], []];
    const byHero = new Map<string, Record<string, number>[]>();
    for (let i = 0; i < maps.length; i++) {
      if (quarters[i]! < lo || quarters[i]! >= hi) continue;
      maps[i]!.lines.forEach((l, j) => {
        const r = roles[i]![j]!;
        byRole[r]!.push(derived[i]![j]!);
        const hk = `${r}|${l.champ}`;
        const list = byHero.get(hk) ?? [];
        list.push(derived[i]![j]!);
        byHero.set(hk, list);
      });
    }
    const hero = new Map<string, Ref>();
    for (const [k, rows] of byHero) if (rows.length >= 30) hero.set(k, refOf(rows));
    refs.set(q, { role: byRole.map(refOf), hero });
  }
  const zOf = (ref: Ref, x: Record<string, number>, list: [string, number][]) =>
    list.map(([k, sign]) => (sign * (x[k]! - ref.mean[k]!)) / ref.sd[k]!);
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

  const out: Scored[] = maps.map((m, i) => {
    const ref = refs.get(quarters[i]!)!;
    const zbox: number[][] = [];
    const score = m.lines.map((l: Line, j) => {
      const r = roles[i]![j]!;
      const x = derived[i]![j]!;
      const zb = zOf(ref.role[r]!, x, BOX[game]);
      zbox.push(zb);
      const href = ref.hero.get(`${r}|${l.champ}`) ?? ref.role[r]!;
      return {
        box: mean(zb),
        share: mean(zOf(ref.role[r]!, x, SHARE[game])),
        opp: mean(zOf(ref.role[r]!, x, OPP[game])),
        win: 0,
        boxhero: mean(zOf(href, x, BOX[game])),
        lane: game === "dota2" && Number.isFinite(l.s.g10) ? mean(zOf(ref.role[r]!, x, LANE)) : 0,
      };
    });
    return { map: m, score, zbox };
  });

  // `win`: per role, a logistic regression of the map's result on the line's box z-scores,
  // fitted on the first calendar year only (the warm-up), then applied everywhere.
  const firstYear = new Date(maps[0]!.day * 86400000).getUTCFullYear();
  const w: number[][] = [];
  for (let r = 0; r < 5; r++) {
    const X: number[][] = [];
    const y: number[] = [];
    for (const s of out) {
      if (new Date(s.map.day * 86400000).getUTCFullYear() !== firstYear) continue;
      s.map.lines.forEach((l, j) => {
        if (l.role !== r) return;
        X.push(s.zbox[j]!);
        y.push(l.side === s.map.winner ? 1 : 0);
      });
    }
    w.push(logisticFit(X, y, 1).beta);
  }
  for (const s of out)
    s.map.lines.forEach((l, j) => {
      const b = w[l.role]!;
      let v = 0;
      s.zbox[j]!.forEach((z, k) => {
        v += b[k + 1]! * z;
      });
      s.score[j]!.win = v;
    });
  WIN_WEIGHTS = w;
  return out;
}

/** The fitted `win` weights per role (intercept first), for the report. */
export let WIN_WEIGHTS: number[][] = [];
