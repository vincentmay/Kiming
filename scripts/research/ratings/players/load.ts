/**
 * PLAYER-RATINGS.md §5: the per-map player lines of Dota 2 (OpenDota) and League (Leaguepedia),
 * read from the copies `pull-opendota.mjs` and `pull-leaguepedia.mjs` make, in one shape: a map,
 * its two teams, who won, and each player's line with a role (0–4) and per-minute statistics.
 *
 * Roles. League's lines name the role (Top, Jungle, Mid, Bot, Support). Dota 2's do not; a
 * map's positions are read from the lane each player was in (OpenDota's `lane_role`: 1 safe,
 * 2 mid, 3 off) and who farmed most in it (the "position 1–5" convention: Demediuk et al. 2019
 * cluster roles from such signals), and a player's role in a calendar year is then the position
 * they played most often that year (professionals rarely change position within a year).
 */

import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const DATA = join(resolve(process.env.RATINGS_DATA ?? ".local/ux/ratings"), "players");
export const DAY = 24 * 60 * 60 * 1000;
export type PGame = "dota2" | "lol";

export interface Line {
  player: string;
  side: 0 | 1;
  /** 0–4: Dota 2 positions 1–5; League Top, Jungle, Mid, Bot, Support. */
  role: number;
  champ: string;
  /** Raw per-map statistics (per minute where the name ends in "pm"). */
  s: Record<string, number>;
}

export interface PMap {
  id: string;
  game: PGame;
  at: number;
  day: number;
  minutes: number;
  teams: [string, string];
  winner: 0 | 1;
  tier: string;
  event: string;
  lines: Line[];
}

const dayOf = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY);
/** The windows of RATINGS-V2.md §2.2, so that player and team studies line up. */
export const TUNE_FROM = dayOf("2022-01-01");
export const TEST_FROM = dayOf("2025-01-01");
export const TEST_TO = dayOf("2026-12-01");
export const yearOf = (day: number) => new Date(day * DAY).getUTCFullYear();

interface OdLine {
  account_id: number | null;
  player_slot: number;
  hero_id: number;
  kills: number;
  deaths: number;
  assists: number;
  gold_per_min: number;
  xp_per_min: number;
  last_hits: number;
  denies: number;
  hero_damage: number | null;
  tower_damage: number | null;
  hero_healing: number | null;
  lane_role: number | null;
  net_worth: number | null;
  obs_placed: number | null;
  sen_placed: number | null;
  stuns: number | null;
  teamfight_participation: number | null;
}

/** Positions 1–5 (as 0–4) of one side's five lines, from lane and farm. */
function positions(side: OdLine[]): number[] {
  const out = new Array<number>(side.length).fill(-1);
  const byLh = (ix: number[]) => [...ix].sort((a, b) => side[b]!.last_hits - side[a]!.last_hits);
  const lane = (l: number) =>
    side.map((p, i) => (p.lane_role === l ? i : -1)).filter((i) => i >= 0);
  const mid = byLh(lane(2));
  const safe = byLh(lane(1));
  const off = byLh(lane(3));
  if (mid[0] !== undefined) out[mid[0]] = 1;
  if (safe[0] !== undefined) out[safe[0]] = 0;
  if (off[0] !== undefined) out[off[0]] = 2;
  // The rest: supports; the one with more farm is position 4, the other 5. Positions still
  // missing (odd lanes) are filled by farm.
  const taken = new Set(out.filter((x) => x >= 0));
  const rest = byLh(side.map((_, i) => i).filter((i) => out[i] === -1));
  const free = [0, 1, 2, 3, 4].filter((p) => !taken.has(p));
  rest.forEach((i, k) => {
    out[i] = free[k] ?? 4;
  });
  return out;
}

let dotaCache: PMap[] | undefined;
export function loadDota(): PMap[] {
  if (dotaCache) return dotaCache;
  const leagues = new Map<number, string>(
    (
      JSON.parse(readFileSync(join(DATA, "dota-leagues.json"), "utf8")) as {
        leagueid: number;
        name: string;
      }[]
    ).map((l) => [l.leagueid, l.name]),
  );
  // Minute-10 gold, experience and last hits per slot (`pull-opendota-lane.mjs`), where pulled.
  const laneFile = join(DATA, "dota-lane.json");
  const lane: Record<string, (number | null)[][]> = existsSync(laneFile)
    ? JSON.parse(readFileSync(laneFile, "utf8"))
    : {};
  const out: PMap[] = [];
  for (const text of readFileSync(join(DATA, "dota-maps.jsonl"), "utf8").split("\n")) {
    if (!text.trim()) continue;
    const m = JSON.parse(text) as {
      id: number;
      at: number;
      duration: number;
      league: number;
      tier: string;
      teams: [number | null, number | null];
      winner: 0 | 1 | null;
      players: OdLine[];
    };
    if (m.winner === null || !m.teams[0] || !m.teams[1] || m.teams[0] === m.teams[1]) continue;
    if (m.players.length !== 10 || m.duration < 600) continue;
    if (m.players.some((p) => !p.account_id)) continue;
    const minutes = m.duration / 60;
    const sides = [
      m.players.filter((p) => p.player_slot < 128),
      m.players.filter((p) => p.player_slot >= 128),
    ];
    if (sides[0]!.length !== 5 || sides[1]!.length !== 5) continue;
    const at10 = new Map((lane[String(m.id)] ?? []).map((r) => [r[0], r] as const));
    const lines: Line[] = [];
    sides.forEach((side, s) => {
      const pos = positions(side);
      side.forEach((p, i) =>
        lines.push({
          player: `od-${p.account_id}`,
          side: s as 0 | 1,
          role: pos[i]!,
          champ: String(p.hero_id),
          s: {
            k: p.kills,
            d: p.deaths,
            a: p.assists,
            goldpm: p.gold_per_min,
            xppm: p.xp_per_min,
            cspm: p.last_hits / minutes,
            dnpm: p.denies / minutes,
            dmgpm: (p.hero_damage ?? 0) / minutes,
            towerpm: (p.tower_damage ?? 0) / minutes,
            healpm: (p.hero_healing ?? 0) / minutes,
            wardpm: ((p.obs_placed ?? 0) + (p.sen_placed ?? 0)) / minutes,
            stunpm: (p.stuns ?? 0) / minutes,
            nw: p.net_worth ?? p.gold_per_min * minutes,
            g10: at10.get(p.player_slot)?.[1] ?? Number.NaN,
            x10: at10.get(p.player_slot)?.[2] ?? Number.NaN,
            lh10: at10.get(p.player_slot)?.[3] ?? Number.NaN,
          },
        }),
      );
    });
    out.push({
      id: `od-${m.id}`,
      game: "dota2",
      at: m.at,
      day: Math.floor(m.at / DAY),
      minutes,
      teams: [`odt-${m.teams[0]}`, `odt-${m.teams[1]}`],
      winner: m.winner,
      tier: m.tier,
      event: leagues.get(m.league) ?? String(m.league),
      lines,
    });
  }
  out.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  dotaCache = out;
  return out;
}

/** League regions kept (as `pull-leaguepedia.mjs` reads them): the major leagues and internationals. */
const MAJOR = new Set([
  "Korea",
  "China",
  "Europe",
  "EMEA",
  "North America",
  "Americas",
  "International",
]);

const LOL_ROLE: Record<string, number> = { Top: 0, Jungle: 1, Mid: 2, Bot: 3, Support: 4 };

let lolCache: PMap[] | undefined;
export function loadLol(): PMap[] {
  if (lolCache) return lolCache;
  const games = new Map<string, { rows: Record<string, string>[] }>();
  for (const text of readFileSync(join(DATA, "lol-lines.jsonl"), "utf8").split("\n")) {
    if (!text.trim()) continue;
    const r = JSON.parse(text) as Record<string, string>;
    if (!MAJOR.has(r.region ?? "")) continue;
    const g = games.get(r.g!) ?? { rows: [] };
    g.rows.push(r);
    games.set(r.g!, g);
  }
  const out: PMap[] = [];
  for (const [id, { rows }] of games) {
    if (rows.length !== 10) continue;
    const r0 = rows[0]!;
    const minutes = Number(r0.len);
    if (!(minutes >= 10)) continue;
    const sideOf = (r: Record<string, string>) => (r.side === "1" ? 0 : 1) as 0 | 1;
    const team = [rows.find((r) => sideOf(r) === 0)?.team, rows.find((r) => sideOf(r) === 1)?.team];
    if (!team[0] || !team[1] || team[0] === team[1]) continue;
    const winRow = rows.find((r) => r.win === "Yes");
    if (!winRow) continue;
    const winner = sideOf(winRow);
    const lines: Line[] = [];
    let ok = true;
    for (const r of rows) {
      const role = LOL_ROLE[r.role ?? ""];
      if (role === undefined || !r.p) ok = false;
      lines.push({
        player: `lp-${(r.p ?? "").toLowerCase()}`,
        side: sideOf(r),
        role: role ?? -1,
        champ: r.champ ?? "",
        s: {
          k: Number(r.k),
          d: Number(r.d),
          a: Number(r.a),
          goldpm: Number(r.gold) / minutes,
          cspm: Number(r.cs) / minutes,
          dmgpm: Number(r.dmg) / minutes,
          vspm: Number(r.vs) / minutes,
          nw: Number(r.gold),
        },
      });
    }
    const roles = (s: number) =>
      lines
        .filter((l) => l.side === s)
        .map((l) => l.role)
        .sort()
        .join("");
    if (!ok || roles(0) !== "01234" || roles(1) !== "01234") continue;
    const at = Date.parse(`${r0.at!.replace(" ", "T")}Z`);
    out.push({
      id: `lp-${id}`,
      game: "lol",
      at,
      day: Math.floor(at / DAY),
      minutes,
      teams: [`lpt-${team[0]}`, `lpt-${team[1]}`],
      winner,
      tier: "primary",
      event: r0.tour ?? "",
      lines,
    });
  }
  out.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  lolCache = out;
  return out;
}

export const loadGame = (g: PGame) => (g === "dota2" ? loadDota() : loadLol());

/**
 * Dota 2: each player's role in a calendar year is the position played most that year; the
 * map's own guess is kept where the player has fewer than 5 maps that year. Changes lines in place.
 */
export function settleRoles(maps: PMap[]): void {
  if (maps[0]?.game !== "dota2") return;
  const counts = new Map<string, number[]>();
  for (const m of maps)
    for (const l of m.lines) {
      const k = `${l.player}|${yearOf(m.day)}`;
      const c = counts.get(k) ?? [0, 0, 0, 0, 0];
      c[l.role]!++;
      counts.set(k, c);
    }
  for (const m of maps)
    for (const l of m.lines) {
      const c = counts.get(`${l.player}|${yearOf(m.day)}`)!;
      const n = c.reduce((s, x) => s + x, 0);
      if (n >= 5) l.role = c.indexOf(Math.max(...c));
    }
}

/** Team-level sums of a map, used for shares. */
export function teamSums(m: PMap): [Record<string, number>, Record<string, number>] {
  const sums: [Record<string, number>, Record<string, number>] = [{}, {}];
  for (const l of m.lines)
    for (const [k, v] of Object.entries(l.s)) sums[l.side][k] = (sums[l.side][k] ?? 0) + v;
  return sums;
}
