import type { Champion, GameResult, PlayerLine } from "../model.ts";
import { type DotaPerfInput, whoOf } from "../performance.ts";
import { isTeam } from "./leaguepedia.ts";
import { HOUR } from "../days.ts";

/**
 * Dota 2's professional games as OpenDota records them (api.opendota.com): who picked and
 * banned which heroes, every player's line, the kills and the length of each game. Nothing here
 * fetches anything.
 *
 * OpenDota is an open-source project (MIT) that parses Valve's match data. Its API asks for no
 * key up to 60 requests a minute and 3,000 a day ([docs](https://docs.opendota.com/)); no terms
 * were found beyond that page, so it is credited wherever what it gave is shown.
 *
 * Its list of professional games (`/proMatches`) holds every map of a league Valve's client
 * knows, amateur leagues without teams included, a hundred at a time, newest first. A map is
 * matched to a series PandaScore gave by the two teams, the day and who won each map, as
 * Leaguepedia's games are matched to League series (`leaguepedia.ts`); a series whose maps do
 * not agree with what the store has is left alone. The heroes' pictures stay on Valve's own
 * servers: only a hero's name, and the name its picture is filed under, are kept.
 */

export const OPENDOTA = "https://api.opendota.com/api";
const HOURS = HOUR;
/** How long before the series' scheduled start its first map may begin: a start moved forward. */
const EARLY = 2 * HOURS;
/** How long after it the first map may begin: a day's schedule running late. */
const LATE = 8 * HOURS;

/** One map as `/proMatches` lists it. */
export interface OdPro {
  match_id: number;
  /** Seconds since 1970. */
  start_time: number;
  /** Seconds the game lasted. */
  duration?: number | null;
  radiant_team_id?: number | null;
  radiant_name?: string | null;
  dire_team_id?: number | null;
  dire_name?: string | null;
  leagueid?: number | null;
  league_name?: string | null;
  /** The series the organiser's lobby said it belonged to; absent or 0 for some. */
  series_id?: number | null;
  radiant_score?: number | null;
  dire_score?: number | null;
  radiant_win?: boolean | null;
}

/** A hero as `/heroes` lists it: "npc_dota_hero_antimage", "Anti-Mage". */
export interface OdHero {
  id: number;
  name: string;
  localized_name: string;
}

export interface OdPlayer {
  player_slot?: number | null;
  isRadiant?: boolean | null;
  account_id?: number | null;
  /** The professional's name, where OpenDota knows the account; else the Steam name. */
  name?: string | null;
  personaname?: string | null;
  hero_id: number;
  kills?: number | null;
  deaths?: number | null;
  assists?: number | null;
  net_worth?: number | null;
  last_hits?: number | null;
  hero_damage?: number | null;
  /** The lane OpenDota placed the player in (1 safe, 2 mid, 3 off, 4 jungle); parsed maps only. */
  lane_role?: number | null;
  /** Gold, experience and last hits at the end of each minute, from 0; parsed maps only. */
  gold_t?: number[] | null;
  xp_t?: number[] | null;
  lh_t?: number[] | null;
}

/** One map as `/matches/{id}` gives it: only what Kiming reads. */
export interface OdMatch extends OdPro {
  /** In the order they were made; `team` 0 is Radiant. */
  picks_bans?: { is_pick: boolean; hero_id: number; team: number; order: number }[] | null;
  players?: OdPlayer[] | null;
}

/** The newest hundred professional maps, or the hundred before a map. */
export const proMatchesUrl = (before?: number) =>
  `${OPENDOTA}/proMatches${before ? `?less_than_match_id=${before}` : ""}`;
export const matchUrl = (id: number) => `${OPENDOTA}/matches/${id}`;
export const heroesUrl = () => `${OPENDOTA}/heroes`;
/** The page of a map on OpenDota's own site, for a reader who wants more. */
export const matchPage = (id: number | string) => `https://www.opendota.com/matches/${id}`;

/** A series' sides as the store has them. */
export interface OdSide {
  name: string;
  short: string;
}

/**
 * Which of the series' two sides played Radiant in a map: 0 or 1, or undefined where the map's
 * two teams are not the series' two, or could be either way round.
 */
export function radiantSide(map: OdPro, [a, b]: readonly OdSide[]): 0 | 1 | undefined {
  const radiant = map.radiant_name?.trim();
  const dire = map.dire_name?.trim();
  if (!a || !b || !radiant || !dire) return undefined;
  const straight = isTeam(radiant, a) && isTeam(dire, b);
  const crossed = isTeam(radiant, b) && isTeam(dire, a);
  if (straight === crossed) return undefined;
  return straight ? 0 : 1;
}

/** Which side won a map, in the series' order. */
function winnerOf(map: OdPro, radiant: 0 | 1): number | undefined {
  if (typeof map.radiant_win !== "boolean") return undefined;
  return map.radiant_win ? radiant : 1 - radiant;
}

/**
 * The maps of one series, in the order they were played: the two teams, a first map within a
 * few hours of when the series was due, and a winner for every map that agrees with the store's
 * (`winners`, one for each game the store has finished, in order). Undefined where no such run
 * of maps is found, or where they disagree: then the series is not this one, or one of the two
 * sources is wrong, and nothing is written.
 */
export function findMaps(
  pro: readonly OdPro[],
  sides: readonly OdSide[],
  scheduledAt: string,
  winners: readonly (number | undefined)[],
): { map: OdPro; radiant: 0 | 1 }[] | undefined {
  const at = Date.parse(scheduledAt);
  if (!Number.isFinite(at) || sides.length !== 2 || !winners.length) return undefined;
  const theirs = pro.flatMap((map) => {
    const radiant = radiantSide(map, sides);
    const start = map.start_time * 1000;
    return radiant !== undefined && start >= at - EARLY && start <= at + LATE + 6 * HOURS
      ? [{ map, radiant }]
      : [];
  });
  // The maps of one series share its id where the lobby gave one; where it did not, the maps
  // of the two teams that day are taken together.
  const bySeries = new Map<string, typeof theirs>();
  for (const x of theirs) {
    const key = x.map.series_id ? String(x.map.series_id) : "none";
    bySeries.set(key, [...(bySeries.get(key) ?? []), x]);
  }
  let best: typeof theirs | undefined;
  let off = Infinity;
  for (const list of bySeries.values()) {
    list.sort((x, y) => x.map.start_time - y.map.start_time);
    const first = list[0]!.map.start_time * 1000;
    if (first > at + LATE) continue;
    const distance = Math.abs(first - at);
    if (distance < off) [best, off] = [list, distance];
  }
  if (!best || best.length !== winners.length) return undefined;
  const agree = best.every(
    (x, i) => winners[i] !== undefined && winnerOf(x.map, x.radiant) === winners[i],
  );
  return agree ? best : undefined;
}

/** A hero by its id: its name, and the name its picture is filed under ("antimage"). */
export function heroesOf(list: readonly OdHero[]): Map<number, Champion> {
  return new Map(
    list.map((h) => [h.id, { name: h.localized_name, key: h.name.replace(/^npc_dota_hero_/, "") }]),
  );
}

const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * One map as the series' own sides see it: who played Radiant, the kills of each side, its
 * length, the draft and a line for every player. `radiant` is the side that played Radiant
 * (`findMaps`); `rosters` are the players the store knows on each side, by whom a line is linked
 * to its player's page where the names agree.
 */
export function readMatch(
  match: OdMatch,
  radiant: 0 | 1,
  heroes: ReadonlyMap<number, Champion>,
  rosters: readonly (readonly { id: string; handle: string }[])[] = [],
): Pick<GameResult, "firstSide" | "scores" | "clock" | "draft" | "lines" | "winner" | "ref"> {
  const dire = (1 - radiant) as 0 | 1;
  const hero = (id: number): Champion => heroes.get(id) ?? { name: `Hero ${id}` };
  const sideOf = (p: OdPlayer) => ((p.isRadiant ?? (p.player_slot ?? 0) < 128) ? radiant : dire);
  const players = match.players ?? [];
  const lines: PlayerLine[] = players.map((p) => {
    const side = sideOf(p);
    const handle = (p.name || p.personaname || "").trim();
    const known = handle
      ? rosters[side]?.find((r) => plain(r.handle) === plain(handle))
      : undefined;
    const line: PlayerLine = {
      playerId: known?.id ?? "",
      side,
      kills: p.kills ?? 0,
      deaths: p.deaths ?? 0,
      assists: p.assists ?? 0,
      champion: hero(p.hero_id).name,
    };
    if (handle) line.handle = handle;
    if (typeof p.net_worth === "number") line.gold = p.net_worth;
    if (typeof p.last_hits === "number") line.cs = p.last_hits;
    if (typeof p.hero_damage === "number") line.damage = p.hero_damage;
    return line;
  });
  const bySide = <T>(forRadiant: T, forDire: T): T[] =>
    radiant === 0 ? [forRadiant, forDire] : [forDire, forRadiant];
  const order = [...(match.picks_bans ?? [])].sort((x, y) => x.order - y.order);
  const of = (pick: boolean, team: number) =>
    order.filter((x) => x.is_pick === pick && x.team === team).map((x) => hero(x.hero_id));
  // Without a draft, the heroes played are the picks.
  const played = (side: number) =>
    players.filter((p) => sideOf(p) === side).map((p) => hero(p.hero_id));
  const picks = order.length ? bySide(of(true, 0), of(true, 1)) : [played(0), played(1)];
  const bans = order.length ? bySide(of(false, 0), of(false, 1)) : [[], []];
  const scores =
    typeof match.radiant_score === "number" && typeof match.dire_score === "number"
      ? bySide(match.radiant_score, match.dire_score)
      : undefined;
  return {
    firstSide: radiant,
    ...(scores && { scores }),
    ...(match.duration ? { clock: match.duration } : {}),
    draft: { picks, bans },
    lines,
    ...(typeof match.radiant_win === "boolean" && {
      winner: match.radiant_win ? radiant : dire,
    }),
    ref: String(match.match_id),
  };
}

/**
 * What the performance statistics read of a map beyond the stored lines (`performance.ts`): each
 * player's lane, and gold, experience and last hits at minute 10, where OpenDota parsed the map.
 * `lines` are `readMatch`'s, in the same order as the players.
 */
export function perfPlayersOf(match: OdMatch, lines: readonly PlayerLine[]): DotaPerfInput[] {
  const players = match.players ?? [];
  if (players.length !== lines.length) return [];
  const at10 = (series: number[] | null | undefined) =>
    Array.isArray(series) && typeof series[10] === "number" ? series[10] : null;
  return players.map((p, i) => {
    const line = lines[i]!;
    return {
      who: whoOf(line),
      ...(line.handle && { handle: line.handle }),
      side: line.side as 0 | 1,
      lane: p.lane_role ?? null,
      k: line.kills,
      d: line.deaths,
      a: line.assists,
      gold: line.gold ?? null,
      cs: line.cs ?? null,
      dmg: line.damage ?? null,
      g10: at10(p.gold_t),
      x10: at10(p.xp_t),
      lh10: at10(p.lh_t),
    };
  });
}
