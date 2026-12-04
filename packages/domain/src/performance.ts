import type { PlayerLine, Tournament } from "./model.ts";
import { positionIndex } from "./squad.ts";

/**
 * "How they played": per-role performance statistics of League and Dota 2 players, as
 * PLAYER-RATINGS.md §7.2 designs them and the owner chose (RATINGS-V2.md decision 11, D1/D2/D7).
 * Not a rating: no composite, no single number, no list across roles.
 *
 * - **The measures** are documented statistics with their usual names, the shares and lane
 *   differences of the study (`scripts/research/ratings/players/perf.ts`, `derive`): kill
 *   participation, share of the team's gold (Dota 2: net worth) and damage, deaths per 10 minutes,
 *   and the difference to the opponent in the same role in gold and farm a minute; Dota 2 also gold,
 *   experience and last hits at minute 10, where the map's record has them.
 * - **The scale** is a percentile among the players of the same role at the same competition level
 *   over the same 12 months, each measure on its own.
 * - **The sample**: a player's statistics are given from 30 maps in that role and level within the
 *   12 months (D7); a measure that only some maps carry (minute 10) needs 30 maps of its own. Fewer
 *   than `POOL` such players in a role and level: nothing is compared.
 * - **The range**: a band around the percentile whose half-width is how far players' percentiles
 *   typically move from one year to the next (`SPREAD`, §5.2): a year's statistics are reliable
 *   within the year (0.82–0.90), but players' levels drift between years by more than sampling
 *   noise, so an exact rank would claim more than the data holds.
 *
 * Roles. League's lines name the role. Dota 2's do not: a map's positions 1–5 come from each
 * player's lane and farm (`dotaPositions`, the study's rule), and a player's role over the window is
 * the position they played most (with five maps or more), as the study settles it per year.
 *
 * Identity. A line is the store's player where the source's name matched a roster (`playerId`),
 * else the name alone (`h:<name>`). A name that lines elsewhere tie to exactly one player is taken
 * as that player; a name tied to several stays apart.
 *
 * Nothing here reads or writes anything.
 */

export type PerfGame = "lol" | "dota2";
/** League: 1 for events of tiers S and A, 2 for tier B. Dota 2: always 1 (`LEVELS`). */
export type PerfLevel = 1 | 2;

export const WINDOW_DAYS = 365;
const DAY = 86_400_000;
/** Maps in a role and level before a player's statistics are shown (D7). */
export const MIN_MAPS = 30;
/** Players with `MIN_MAPS` in a role and level before anyone in it is compared. */
export const POOL = 10;
/** A Dota 2 player's role is the position played most once they have this many maps. */
const SETTLE = 5;

/** One player's line on one map, as the performance statistics need it. */
export interface PerfLine {
  /** The store's player id, or `h:<plain name>` for a line no roster matched. */
  who: string;
  /** The name the source gives, kept to tie name-only lines to a player. */
  handle?: string;
  side: 0 | 1;
  /** 0–4: League Top, Jungle, Mid, Bot, Support; Dota 2 the map's position 1–5. */
  role: number;
  k: number;
  d: number;
  a: number;
  /** League: gold earned; Dota 2: net worth at the end. */
  gold: number;
  /** League: minions killed; Dota 2: last hits. */
  cs: number;
  /** Damage to champions or heroes. */
  dmg: number;
  /** Dota 2, where the map was parsed: gold, experience and last hits at minute 10. */
  g10?: number;
  x10?: number;
  lh10?: number;
}

export interface PerfMap {
  /** `od-<match id>` for Dota 2; a fingerprint of the lines for League (`lolPerfKey`). */
  key: string;
  game: PerfGame;
  /** When it was played, in milliseconds. */
  at: number;
  level: PerfLevel;
  minutes: number;
  lines: PerfLine[];
}

export type MeasureKey =
  | "kp"
  | "goldShare"
  | "dmgShare"
  | "deaths10"
  | "goldDiff"
  | "csDiff"
  | "gold10Diff"
  | "xp10Diff"
  | "lh10Diff";

export interface Measure {
  key: MeasureKey;
  /** What the screens call it, per game. */
  label: Record<PerfGame, string>;
  /** How its value reads: a share as a percentage, a count with one decimal, a signed difference. */
  format: "share" | "rate" | "diff" | "diff1";
  games: readonly PerfGame[];
}

export const MEASURES: readonly Measure[] = [
  {
    key: "kp",
    label: { lol: "Kill participation", dota2: "Kill participation" },
    format: "share",
    games: ["lol", "dota2"],
  },
  {
    key: "goldShare",
    label: { lol: "Share of team gold", dota2: "Share of team net worth" },
    format: "share",
    games: ["lol", "dota2"],
  },
  {
    key: "dmgShare",
    label: { lol: "Share of team damage", dota2: "Share of team hero damage" },
    format: "share",
    games: ["lol", "dota2"],
  },
  {
    key: "deaths10",
    label: { lol: "Deaths per 10 minutes", dota2: "Deaths per 10 minutes" },
    format: "rate",
    games: ["lol", "dota2"],
  },
  {
    key: "goldDiff",
    label: { lol: "Gold a minute", dota2: "Net worth a minute" },
    format: "diff",
    games: ["lol", "dota2"],
  },
  {
    key: "csDiff",
    label: { lol: "CS a minute", dota2: "Last hits a minute" },
    format: "diff1",
    games: ["lol", "dota2"],
  },
  {
    key: "gold10Diff",
    label: { lol: "", dota2: "Gold at 10 minutes" },
    format: "diff",
    games: ["dota2"],
  },
  {
    key: "xp10Diff",
    label: { lol: "", dota2: "Experience at 10 minutes" },
    format: "diff",
    games: ["dota2"],
  },
  {
    key: "lh10Diff",
    label: { lol: "", dota2: "Last hits at 10 minutes" },
    format: "diff",
    games: ["dota2"],
  },
];

/** The measures that are differences to the opponent in the same role. */
export const isDifference = (key: MeasureKey) => key.endsWith("Diff");

export const measuresOf = (game: PerfGame) => MEASURES.filter((m) => m.games.includes(game));

/**
 * How far a player's percentile typically moves from one 12 months to the next, per measure: the
 * median absolute change among players with `MIN_MAPS` in the same role and level in two
 * consecutive windows (calendar years 2021–2025, then the 12 months to 2026-12-01), on the study's
 * data (`spread.ts` in scripts/research/ratings/players; 839 League and 2,742 Dota 2 player
 * pairs). The band is the percentile plus and minus this: half of all players stood inside such a
 * band a year later.
 */
export const SPREAD: Record<PerfGame, Partial<Record<MeasureKey, number>>> = {
  lol: { kp: 25, goldShare: 21, dmgShare: 19, deaths10: 16, goldDiff: 15, csDiff: 18 },
  dota2: {
    kp: 13,
    goldShare: 14,
    dmgShare: 16,
    deaths10: 9,
    goldDiff: 17,
    csDiff: 15,
    gold10Diff: 17,
    xp10Diff: 18,
    lh10Diff: 17,
  },
};

export const ROLES: Record<PerfGame, readonly { name: string; many: string }[]> = {
  lol: [
    { name: "Top", many: "top laners" },
    { name: "Jungle", many: "junglers" },
    { name: "Mid", many: "mid laners" },
    { name: "Bot", many: "bot laners" },
    { name: "Support", many: "supports" },
  ],
  dota2: [
    { name: "Position 1", many: "position 1 players" },
    { name: "Position 2", many: "position 2 players" },
    { name: "Position 3", many: "position 3 players" },
    { name: "Position 4", many: "position 4 players" },
    { name: "Position 5", many: "position 5 players" },
  ],
};

/**
 * What a level is called. League has two: tiers S–A and tier B. Dota 2 has one: OpenDota rates
 * too few of the year's leagues "premium" to make a top level of its own (147 of some 7,100 maps
 * from 2025-12 to 2026-11), so its "premium" and "professional" leagues, and Kiming's tiers S–B,
 * are one level, "professional leagues".
 */
export const LEVELS: Record<PerfGame, Partial<Record<PerfLevel, string>>> = {
  lol: { 1: "Tier S–A events", 2: "Tier B events" },
  dota2: { 1: "professional leagues" },
};

/** The competition level of an event's tier; tiers C and D are not compared. */
export function levelOf(tier: Tournament["tier"] | string | undefined): PerfLevel | undefined {
  const t = (tier ?? "").toUpperCase();
  return t === "S" || t === "A" ? 1 : t === "B" ? 2 : undefined;
}

/** A name as lines from different sources agree on it: "Bin (Chen Ze-Bin)" and "BIN" are "bin". */
export function plainHandle(handle: string): string {
  return handle
    .replace(/\s*\(.*\)\s*$/, "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}

/** Who a stored line is: the player, or the name alone. */
export function whoOf(line: Pick<PlayerLine, "playerId" | "handle">): string {
  if (line.playerId) return line.playerId;
  const plain = plainHandle(line.handle ?? "");
  return plain ? `h:${plain}` : "";
}

const n = (x: number | undefined): x is number => typeof x === "number" && Number.isFinite(x);

/**
 * League's maps have no shared id between the wiki's history and the store's matches, so a map is
 * known by its lines: the ten players' kills, deaths, assists, gold and minions by role, the two
 * sides in a fixed order whichever the store's match lists first (the wiki lists blue first).
 */
export function lolPerfKey(lines: readonly PerfLine[]): string {
  const sideText = (side: number) =>
    lines
      .filter((l) => l.side === side)
      .sort((x, y) => x.role - y.role)
      .map((l) => `${l.k}/${l.d}/${l.a}/${l.gold}/${l.cs}`)
      .join("|");
  const text = [sideText(0), sideText(1)].sort().join("||");
  // FNV-1a, twice over with different seeds: 64 bits are plenty for some ten thousand maps a year.
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x01000193 + 2);
  }
  const hex = (h: number) => (h >>> 0).toString(16).padStart(8, "0");
  return `lol-${hex(h1)}${hex(h2)}`;
}

/** Five lines of a side, ten of a map, every side with both. */
function whole(lines: readonly { side: number }[]): boolean {
  return (
    lines.length === 10 &&
    lines.filter((l) => l.side === 0).length === 5 &&
    lines.filter((l) => l.side === 1).length === 5
  );
}

/**
 * A League map from the lines the store keeps (Leaguepedia's): ten lines with a role each, five
 * different roles a side, gold, minions and damage on every line, and at least 10 minutes played.
 */
export function lolPerfMap(input: {
  at: number;
  level: PerfLevel;
  clock: number | undefined;
  lines: readonly PlayerLine[] | undefined;
}): PerfMap | undefined {
  const { lines, clock } = input;
  if (!lines || !whole(lines) || !n(clock) || clock < 600) return undefined;
  const out: PerfLine[] = [];
  for (const l of lines) {
    const role = positionIndex(l.role);
    const who = whoOf(l);
    if (role < 0 || !who || !n(l.gold) || !n(l.cs) || !n(l.damage)) return undefined;
    out.push({
      who,
      ...(l.handle && { handle: l.handle }),
      side: l.side as 0 | 1,
      role,
      k: l.kills,
      d: l.deaths,
      a: l.assists,
      gold: l.gold,
      cs: l.cs,
      dmg: l.damage,
    });
  }
  for (const side of [0, 1])
    if (new Set(out.filter((l) => l.side === side).map((l) => l.role)).size !== 5) return undefined;
  return {
    key: lolPerfKey(out),
    game: "lol",
    at: input.at,
    level: input.level,
    minutes: clock / 60,
    lines: out,
  };
}

/**
 * Positions 1–5 (as 0–4) of one Dota 2 side's lines, from the lane each player was in (OpenDota's
 * `lane_role`: 1 safe, 2 mid, 3 off) and farm: the most last hits in the safe lane is position 1,
 * in the off lane 3, in the middle 2; the rest are supports, the one with more farm position 4.
 * Positions still missing (odd lanes) are filled by farm. The study's rule (`load.ts`).
 */
export function dotaPositions(side: readonly { lane?: number | null; cs: number }[]): number[] {
  const out = new Array<number>(side.length).fill(-1);
  const byFarm = (ix: number[]) => [...ix].sort((a, b) => side[b]!.cs - side[a]!.cs);
  const lane = (l: number) => side.map((p, i) => (p.lane === l ? i : -1)).filter((i) => i >= 0);
  const mid = byFarm(lane(2));
  const safe = byFarm(lane(1));
  const off = byFarm(lane(3));
  if (mid[0] !== undefined) out[mid[0]] = 1;
  if (safe[0] !== undefined) out[safe[0]] = 0;
  if (off[0] !== undefined) out[off[0]] = 2;
  const taken = new Set(out.filter((x) => x >= 0));
  const rest = byFarm(side.map((_, i) => i).filter((i) => out[i] === -1));
  const free = [0, 1, 2, 3, 4].filter((p) => !taken.has(p));
  rest.forEach((i, k) => {
    out[i] = free[k] ?? 4;
  });
  return out;
}

/** A Dota 2 player's line with what OpenDota's record adds: the lane and the minute-10 values. */
export interface DotaPerfInput {
  who: string;
  handle?: string;
  side: 0 | 1;
  lane?: number | null;
  k: number;
  d: number;
  a: number;
  gold?: number | null;
  cs?: number | null;
  dmg?: number | null;
  g10?: number | null;
  x10?: number | null;
  lh10?: number | null;
}

/**
 * A Dota 2 map: ten lines with net worth, last hits and hero damage, a lane for most players (a
 * side where fewer than three have one is not placed), and at least 10 minutes played. Every
 * Dota 2 map is of the one level (`LEVELS`).
 */
export function dotaPerfMap(input: {
  matchId: number | string;
  at: number;
  seconds: number | undefined;
  players: readonly DotaPerfInput[];
}): PerfMap | undefined {
  const { players, seconds } = input;
  if (!whole(players) || !n(seconds) || seconds < 600) return undefined;
  if (players.some((p) => !p.who || !n(p.gold ?? undefined) || !n(p.cs ?? undefined)))
    return undefined;
  if (players.some((p) => !n(p.dmg ?? undefined))) return undefined;
  const lines: PerfLine[] = [];
  for (const side of [0, 1] as const) {
    const mine = players.filter((p) => p.side === side);
    if (mine.filter((p) => p.lane === 1 || p.lane === 2 || p.lane === 3).length < 3)
      return undefined;
    const pos = dotaPositions(mine.map((p) => ({ lane: p.lane, cs: p.cs! })));
    mine.forEach((p, i) => {
      const line: PerfLine = {
        who: p.who,
        ...(p.handle && { handle: p.handle }),
        side,
        role: pos[i]!,
        k: p.k,
        d: p.d,
        a: p.a,
        gold: p.gold!,
        cs: p.cs!,
        dmg: p.dmg!,
      };
      if (n(p.g10 ?? undefined) && n(p.x10 ?? undefined) && n(p.lh10 ?? undefined)) {
        line.g10 = p.g10!;
        line.x10 = p.x10!;
        line.lh10 = p.lh10!;
      }
      lines.push(line);
    });
  }
  return {
    key: `od-${input.matchId}`,
    game: "dota2",
    at: input.at,
    level: 1,
    minutes: seconds / 60,
    lines,
  };
}

/** Each line's measures on one map; a difference is absent where no opponent has the role. */
export function measuresOfMap(
  map: PerfMap,
  roles: readonly number[] = map.lines.map((l) => l.role),
): Partial<Record<MeasureKey, number>>[] {
  const team = [0, 1].map((side) => {
    const mine = map.lines.filter((l) => l.side === side);
    const sum = (f: (l: PerfLine) => number) => mine.reduce((s, l) => s + f(l), 0);
    return { k: sum((l) => l.k), gold: sum((l) => l.gold), dmg: sum((l) => l.dmg) };
  });
  // The study's shares: a side with nothing to share gives each of its five a fifth.
  const share = (x: number, total: number) => (total ? x / total : 0.2);
  return map.lines.map((l, i) => {
    const t = team[l.side]!;
    const out: Partial<Record<MeasureKey, number>> = {
      kp: share(l.k + l.a, t.k),
      goldShare: share(l.gold, t.gold),
      dmgShare: share(l.dmg, t.dmg),
      deaths10: (l.d / map.minutes) * 10,
    };
    const j = map.lines.findIndex((o, k) => o.side !== l.side && roles[k] === roles[i]);
    const o = j >= 0 ? map.lines[j]! : undefined;
    if (o) {
      out.goldDiff = (l.gold - o.gold) / map.minutes;
      out.csDiff = (l.cs - o.cs) / map.minutes;
      if (n(l.g10) && n(o.g10)) out.gold10Diff = l.g10 - o.g10;
      if (n(l.x10) && n(o.x10)) out.xp10Diff = l.x10 - o.x10;
      if (n(l.lh10) && n(o.lh10)) out.lh10Diff = l.lh10 - o.lh10;
    }
    return out;
  });
}

export interface MeasureResult {
  key: MeasureKey;
  /** The player's mean over their maps (a share as a fraction, a difference per minute or at 10). */
  value: number;
  /** Maps the mean is over. */
  maps: number;
  /** Percentile among the role's players at the level, 1–99, and the band around it. */
  pct: number;
  low: number;
  high: number;
}

/** One player's performance over the window: always the maps; the measures from `MIN_MAPS`. */
export interface PlayerPerformance {
  who: string;
  game: PerfGame;
  /** The role and level the player played most maps in over the window. */
  role: number;
  level: PerfLevel;
  /** Maps in that role and level, and in the window all told. */
  maps: number;
  total: number;
  /** Players of the role and level with `MIN_MAPS`, whom the percentiles are among. */
  pool: number;
  /** The window, as days (yyyy-mm-dd). */
  from: string;
  to: string;
  measures: MeasureResult[];
}

const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * Names tied to exactly one player by lines that carry both (the store linked them), so that lines
 * of the same name with no player (from the history, or a roster that did not match) join them.
 */
export function aliasesOf(maps: readonly PerfMap[]): Map<string, string> {
  const ids = new Map<string, Set<string>>();
  for (const m of maps)
    for (const l of m.lines) {
      if (l.who.startsWith("h:") || !l.handle) continue;
      const key = `h:${plainHandle(l.handle)}`;
      if (key === "h:") continue;
      const set = ids.get(key) ?? new Set<string>();
      set.add(l.who);
      ids.set(key, set);
    }
  const out = new Map<string, string>();
  for (const [key, set] of ids) if (set.size === 1) out.set(key, [...set][0]!);
  return out;
}

/** Percentile of `x` among `sorted` (ascending), by mid-rank, 1–99. */
export function percentileOf(sorted: readonly number[], x: number): number {
  let below = 0;
  let same = 0;
  for (const v of sorted) {
    if (v < x) below++;
    else if (v === x) same++;
    else break;
  }
  const p = (100 * (below + same / 2)) / sorted.length;
  return Math.min(99, Math.max(1, Math.round(p)));
}

const round = (x: number, places = 4) => Math.round(x * 10 ** places) / 10 ** places;

/**
 * Every player's performance over the 12 months up to `now`, from the maps of one game (maps of
 * other games and outside the window are left out). Players with no map in the window are absent.
 */
export function performanceOf(
  maps: readonly PerfMap[],
  game: PerfGame,
  now: number,
): PlayerPerformance[] {
  const fromMs = now - WINDOW_DAYS * DAY;
  const inWindow = maps.filter((m) => m.game === game && m.at >= fromMs && m.at < now);
  const alias = aliasesOf(inWindow);
  const whoIs = (l: PerfLine) => alias.get(l.who) ?? l.who;

  // Dota 2: each player's role over the window is the position played most, from five maps.
  const settled = new Map<string, number>();
  if (game === "dota2") {
    const counts = new Map<string, number[]>();
    for (const m of inWindow)
      for (const l of m.lines) {
        const c = counts.get(whoIs(l)) ?? [0, 0, 0, 0, 0];
        c[l.role]!++;
        counts.set(whoIs(l), c);
      }
    for (const [who, c] of counts) {
      const total = c.reduce((s, x) => s + x, 0);
      if (total >= SETTLE) settled.set(who, c.indexOf(Math.max(...c)));
    }
  }

  // Each player's sums per role and level.
  interface Cell {
    maps: number;
    sum: Partial<Record<MeasureKey, number>>;
    count: Partial<Record<MeasureKey, number>>;
  }
  const cells = new Map<string, Map<string, Cell>>();
  const totals = new Map<string, number>();
  for (const m of inWindow) {
    const roles = m.lines.map((l) => settled.get(whoIs(l)) ?? l.role);
    const measures = measuresOfMap(m, roles);
    m.lines.forEach((l, i) => {
      const who = whoIs(l);
      totals.set(who, (totals.get(who) ?? 0) + 1);
      const key = `${roles[i]}|${m.level}`;
      const mine = cells.get(who) ?? new Map<string, Cell>();
      const cell = mine.get(key) ?? { maps: 0, sum: {}, count: {} };
      cell.maps++;
      for (const [k, v] of Object.entries(measures[i]!) as [MeasureKey, number][]) {
        cell.sum[k] = (cell.sum[k] ?? 0) + v;
        cell.count[k] = (cell.count[k] ?? 0) + 1;
      }
      mine.set(key, cell);
      cells.set(who, mine);
    });
  }

  // A player's own cell: the role and level with the most maps (the higher level on a tie).
  const main = new Map<string, { key: string; cell: Cell }>();
  for (const [who, mine] of cells) {
    let best: { key: string; cell: Cell } | undefined;
    for (const [key, cell] of mine) {
      if (
        !best ||
        cell.maps > best.cell.maps ||
        (cell.maps === best.cell.maps && key.split("|")[1]! < best.key.split("|")[1]!)
      )
        best = { key, cell };
    }
    if (best) main.set(who, best);
  }

  // The pools: per role and level, every player's mean of each measure over `MIN_MAPS` maps.
  const pools = new Map<string, Partial<Record<MeasureKey, number[]>>>();
  const sizes = new Map<string, number>();
  for (const mine of cells.values())
    for (const [key, cell] of mine) {
      if (cell.maps < MIN_MAPS) continue;
      sizes.set(key, (sizes.get(key) ?? 0) + 1);
      const pool = pools.get(key) ?? {};
      for (const k of Object.keys(cell.sum) as MeasureKey[]) {
        if ((cell.count[k] ?? 0) < MIN_MAPS) continue;
        (pool[k] ??= []).push(cell.sum[k]! / cell.count[k]!);
      }
      pools.set(key, pool);
    }
  for (const pool of pools.values())
    for (const list of Object.values(pool)) list!.sort((a, b) => a - b);

  const out: PlayerPerformance[] = [];
  for (const [who, { key, cell }] of main) {
    const [role, level] = key.split("|").map(Number) as [number, PerfLevel];
    const pool = pools.get(key) ?? {};
    const size = sizes.get(key) ?? 0;
    const measures: MeasureResult[] = [];
    if (cell.maps >= MIN_MAPS && size >= POOL)
      for (const m of measuresOf(game)) {
        const count = cell.count[m.key] ?? 0;
        const list = pool[m.key];
        if (count < MIN_MAPS || !list || list.length < POOL) continue;
        const value = cell.sum[m.key]! / count;
        const pct = percentileOf(list, value);
        const spread = SPREAD[game][m.key] ?? 15;
        measures.push({
          key: m.key,
          value: round(value),
          maps: count,
          pct,
          low: Math.max(1, pct - spread),
          high: Math.min(99, pct + spread),
        });
      }
    out.push({
      who,
      game,
      role,
      level,
      maps: cell.maps,
      total: totals.get(who) ?? cell.maps,
      pool: size,
      from: dayOf(fromMs),
      to: dayOf(now - DAY),
      measures,
    });
  }
  return out.sort((a, b) => a.who.localeCompare(b.who));
}

/** A measure's value as the screens write it: "68%", "2.1", "+23", "−0.4". */
export function formatMeasure(key: MeasureKey, value: number): string {
  const m = MEASURES.find((x) => x.key === key);
  const sign = (x: string, v: number) => (v > 0 ? `+${x}` : v < 0 ? `−${x}` : x);
  switch (m?.format) {
    case "share":
      return `${Math.round(value * 100)}%`;
    case "rate":
      return value.toFixed(1);
    case "diff1": {
      const r = Math.round(value * 10) / 10;
      return sign(Math.abs(r).toFixed(1), r);
    }
    default: {
      const r = Math.round(value);
      return sign(String(Math.abs(r)), r);
    }
  }
}
