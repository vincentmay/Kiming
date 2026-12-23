import type { World } from "../model.ts";
import {
  type PerfGame,
  type PerfLine,
  type PerfMap,
  type PlayerPerformance,
  performanceOf,
} from "../performance.ts";
import { positionIndex } from "../squad.ts";
import { rng } from "./kit.ts";
import { DAY } from "../days.ts";

/**
 * The sample's "How they played" (`performance.ts`): a year of made-up League and Dota 2 maps for
 * the sample's teams, with teams of made-up players beside them so that every role has enough
 * players to be compared with, worked out exactly as the store works out the real ones. Nothing
 * here is anyone's real statistics; it gives the block on a player's page something to show
 * without a backend. A team the sample does not field whole has its gaps filled, and its own
 * players come in for fewer maps: their pages show the count instead of the statistics.
 */

/** Teams in a game, the sample's and made-up ones together. */
const TEAMS = 14;
/** Maps each team plays in the year, about. */
const MAPS_PER_TEAM = 60;

interface Base {
  minutes: number;
  k: number[];
  d: number[];
  a: number[];
  gold: number[];
  cs: number[];
  dmg: number[];
  g10?: number[];
  x10?: number[];
  lh10?: number[];
}

const BASE: Record<PerfGame, Base> = {
  lol: {
    minutes: 31,
    k: [2.8, 3.1, 3.9, 5.2, 0.9],
    d: [2.7, 2.9, 2.4, 2.3, 3.1],
    a: [4.6, 7.4, 6.2, 5.6, 10.4],
    gold: [12_400, 10_900, 12_800, 13_900, 8_200],
    cs: [255, 185, 275, 300, 38],
    dmg: [17_800, 11_900, 21_400, 23_600, 6_900],
  },
  dota2: {
    minutes: 39,
    k: [7.1, 6.8, 5.0, 3.4, 2.1],
    d: [3.2, 4.1, 5.0, 6.6, 7.0],
    a: [8.9, 11.0, 13.2, 15.6, 16.3],
    gold: [26_000, 22_500, 18_400, 10_900, 7_600],
    cs: [410, 330, 215, 85, 42],
    dmg: [29_000, 31_500, 21_800, 15_400, 10_200],
    g10: [4_600, 4_900, 3_600, 2_300, 1_800],
    x10: [5_100, 6_600, 5_000, 3_100, 2_600],
    lh10: [62, 56, 36, 9, 4],
  },
};

const DOTA_ROLE: Record<string, number> = { carry: 0, mid: 1, offlane: 2 };

interface Seat {
  who: string;
  handle: string;
  role: number;
  /** How far above or below the role's middle the player tends to stand, per measure group. */
  edge: { farm: number; fight: number; deaths: number };
  /** The share of the team's maps the player was in; a stand-in fills the rest. */
  plays: number;
}

/** The sample's teams of a game, each as five seats; made-up teams fill the field. */
function teamsOf(world: World, game: PerfGame): Seat[][] {
  const r = rng(game === "lol" ? 71 : 72);
  const edge = () => ({
    farm: (r() - 0.5) * 0.3,
    fight: (r() - 0.5) * 0.3,
    deaths: (r() - 0.5) * 0.4,
  });
  const players = new Map(
    world.competitors
      .filter((c) => c.kind === "player" && c.discipline === game)
      .map((c) => [c.id, c.kind === "player" ? c.handle : c.id]),
  );
  const byTeam = new Map<string, { who: string; role: string }[]>();
  for (const s of world.stints) {
    if (s.to || !players.has(s.playerId)) continue;
    byTeam.set(s.teamId, [...(byTeam.get(s.teamId) ?? []), { who: s.playerId, role: s.role }]);
  }
  const teams: Seat[][] = [];
  for (const [team, list] of byTeam) {
    const seats: (Seat | undefined)[] = [undefined, undefined, undefined, undefined, undefined];
    let supports = 0;
    for (const p of list) {
      const role =
        game === "lol"
          ? positionIndex(p.role)
          : (DOTA_ROLE[p.role.toLowerCase()] ?? (/support/i.test(p.role) ? 3 + supports++ : -1));
      if (role < 0 || role > 4 || seats[role]) continue;
      seats[role] = { who: p.who, handle: players.get(p.who)!, role, edge: edge(), plays: 1 };
    }
    const whole = seats.every(Boolean);
    teams.push(
      seats.map(
        (s, role) =>
          // A team the sample does not field whole played with stand-ins; its own players
          // came in for some of its maps only.
          (s && { ...s, plays: whole ? 1 : 0.3 }) ?? {
            who: `h:${team}-${role}`,
            handle: `${team}-${role}`,
            role,
            edge: edge(),
            plays: 1,
          },
      ),
    );
  }
  for (let t = teams.length; t < TEAMS; t++)
    teams.push(
      [0, 1, 2, 3, 4].map((role) => ({
        who: `h:sample-${game}-${t}-${role}`,
        handle: `Sample ${t}-${role}`,
        role,
        edge: edge(),
        plays: 1,
      })),
    );
  return teams;
}

function mapsOf(world: World, game: PerfGame, now: number): PerfMap[] {
  const r = rng(game === "lol" ? 7 : 8);
  const teams = teamsOf(world, game);
  const base = BASE[game];
  const noise = (x: number, spread = 0.25) => x * (1 + (r() - 0.5) * 2 * spread);
  const maps: PerfMap[] = [];
  const count = Math.round((teams.length * MAPS_PER_TEAM) / 2);
  for (let i = 0; i < count; i++) {
    const a = Math.floor(r() * teams.length);
    const b = (a + 1 + Math.floor(r() * (teams.length - 1))) % teams.length;
    const minutes = noise(base.minutes, 0.2);
    const scale = minutes / base.minutes;
    const lines: PerfLine[] = [a, b].flatMap((team, side) =>
      teams[team]!.map((seat) => {
        const stood = r() < seat.plays;
        const who = stood ? seat.who : `h:standin-${team}-${seat.role}`;
        const e = stood ? seat.edge : { farm: -0.1, fight: -0.05, deaths: 0.1 };
        const role = seat.role;
        const line: PerfLine = {
          who,
          handle: stood ? seat.handle : `Stand-in ${team}-${role}`,
          side: side as 0 | 1,
          role,
          k: Math.round(noise(base.k[role]! * (1 + e.fight), 0.6)),
          d: Math.round(noise(base.d[role]! * (1 + e.deaths) * scale, 0.6)),
          a: Math.round(noise(base.a[role]! * (1 + e.fight), 0.5)),
          gold: Math.round(noise(base.gold[role]! * (1 + e.farm) * scale, 0.12)),
          cs: Math.round(noise(base.cs[role]! * (1 + e.farm) * scale, 0.12)),
          dmg: Math.round(noise(base.dmg[role]! * (1 + e.fight) * scale, 0.25)),
        };
        if (base.g10 && base.x10 && base.lh10) {
          line.g10 = Math.round(noise(base.g10[role]! * (1 + e.farm / 2), 0.15));
          line.x10 = Math.round(noise(base.x10[role]! * (1 + e.farm / 2), 0.12));
          line.lh10 = Math.round(noise(base.lh10[role]! * (1 + e.farm / 2), 0.2));
        }
        return line;
      }),
    );
    maps.push({
      key: `sample-${game}-${i}`,
      game,
      at: now - Math.floor(r() * 360 + 1) * DAY,
      level: 1,
      minutes,
      lines,
    });
  }
  return maps;
}

const kept = new WeakMap<World, Map<string, PlayerPerformance>>();

/** A sample player's "How they played", as the store's `performance.of` would answer. */
export function samplePerformance(
  world: World,
  player: string,
  game: string,
): PlayerPerformance | undefined {
  if (game !== "lol" && game !== "dota2") return undefined;
  let all = kept.get(world);
  if (!all) {
    const now = Date.parse(world.now);
    all = new Map();
    for (const g of ["lol", "dota2"] as const)
      for (const p of performanceOf(mapsOf(world, g, now), g, now)) all.set(`${g}|${p.who}`, p);
    kept.set(world, all);
  }
  return all.get(`${game}|${player}`);
}
