import type { GameResult, PlayerLine } from "../model.ts";

/**
 * Every player's line of a Rocket League game, from the replays fans and organisers upload to
 * ballchasing.com: goals, assists, saves, shots, the game's own score, boost and demolitions.
 * Nothing here fetches anything.
 *
 * API: https://ballchasing.com/doc/api. A key in the `Authorization` header; on a free account
 * two requests a second, five hundred lists an hour and a thousand single replays or groups.
 * Its terms ask that the archive is read through the API only and not copied in bulk, so only
 * the series Kiming shows are looked for, a group at a time, and only what the page shows is
 * kept: one line per player per game.
 *
 * Replays come in groups, a group a series: "KC vs M8", "Karmine Corp vs Gentle Mates". A
 * group is found by searching for the teams' names among the groups made around the day the
 * series was played, and its replays are taken only where they tell the same story as Kiming:
 * as many games, each won by the same team.
 */

export const API = "https://ballchasing.com/api";

export interface BcGroup {
  id: string;
  name: string;
  created?: string;
}

export interface BcPlayerRef {
  name: string;
}

/** One side of a replay as the lists give it. */
export interface BcSide {
  name?: string | null;
  goals?: number | null;
  players?: BcPlayerRef[] | null;
}

/** A replay as `/replays` lists it. */
export interface BcReplaySummary {
  id: string;
  rocket_league_id?: string;
  title?: string;
  /** When the game was played. */
  date?: string;
  duration?: number;
  overtime?: boolean;
  overtime_seconds?: number;
  blue?: BcSide | null;
  orange?: BcSide | null;
}

export interface BcPlayerStats extends BcPlayerRef {
  stats?: {
    core?: {
      goals?: number;
      assists?: number;
      saves?: number;
      shots?: number;
      score?: number;
    };
    /** Boost collected per minute, among much else. */
    boost?: { bpm?: number };
    demo?: { inflicted?: number; taken?: number };
  } | null;
}

/** One side of a replay read whole: its players' statistics, and the side's own. */
export interface BcTeam extends Omit<BcSide, "players"> {
  players?: BcPlayerStats[] | null;
  stats?: { core?: { goals?: number } } | null;
}

/** A replay as `/replays/{id}` gives it, with every player's statistics. */
export interface BcReplay extends Omit<BcReplaySummary, "blue" | "orange"> {
  /** "ok" once ballchasing has read it; "pending" before. */
  status?: string;
  blue?: BcTeam | null;
  orange?: BcTeam | null;
}

/** A side's goals in a replay read whole: its own count, or failing that its players'. */
function teamGoals(team: BcTeam | null | undefined): number {
  const own = team?.stats?.core?.goals ?? team?.goals;
  if (typeof own === "number") return own;
  return (team?.players ?? []).reduce((sum, p) => sum + (p.stats?.core?.goals ?? 0), 0);
}

/** One side of a match of Kiming's: the team's names, and the players it has had. */
export interface Lineup {
  name: string;
  short: string;
  players: { id: string; handle: string }[];
}

const stamp = (ms: number) => new Date(ms).toISOString().replace(/\.\d+Z$/, "Z");

/** Groups whose names hold `name`, made between two moments. One listing. */
export function groupsUrl(name: string, from: number, to: number): string {
  const query = new URLSearchParams({
    name,
    "created-after": stamp(from),
    "created-before": stamp(to),
    count: "50",
    "sort-by": "created",
    "sort-dir": "asc",
  });
  return `${API}/groups?${query.toString()}`;
}

/** The groups inside a group: a day of an event holds its series. One listing. */
export function childGroupsUrl(group: string): string {
  return `${API}/groups?${new URLSearchParams({ group, count: "50" }).toString()}`;
}

/** The replays of a group, in the order they were played. One listing. */
export function replaysUrl(group: string): string {
  const query = new URLSearchParams({
    group,
    count: "50",
    "sort-by": "replay-date",
    "sort-dir": "asc",
  });
  return `${API}/replays?${query.toString()}`;
}

/** One replay with every player's statistics. A single request, not a listing. */
export function replayUrl(id: string): string {
  return `${API}/replays/${encodeURIComponent(id)}`;
}

/** Letters and digits only, lower case, marks and words like "Team" left out. */
function plain(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\b(team|esports?|gaming|club)\b/g, "")
    .replace(/[^a-z0-9]/g, "");
}

/** Whether a text names a team: its whole name, or its short name as a word of its own. */
export function mentions(text: string, team: { name: string; short: string }): boolean {
  const name = plain(team.name);
  if (name.length >= 3 && plain(text).includes(name)) return true;
  const short = team.short.trim();
  if (short.length < 2) return false;
  const escaped = short.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9])${escaped}($|[^A-Za-z0-9])`, "i").test(text);
}

/** What to search the groups for, best first: the teams' names, then their short names. */
export function searchTerms(sides: { name: string; short: string }[]): string[] {
  const terms = [...sides.map((s) => s.name), ...sides.map((s) => s.short)]
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  return [...new Set(terms)];
}

/**
 * The group of one series: one that names both teams. Of several, the one made first, which is
 * usually the organiser's.
 */
export function seriesGroup(
  groups: BcGroup[],
  sides: { name: string; short: string }[],
): BcGroup | undefined {
  const [a, b] = sides;
  if (!a || !b) return undefined;
  return groups.find((g) => mentions(g.name, a) && mentions(g.name, b));
}

const handleKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/** How well a side of a replay fits one of Kiming's sides: its name, and players named alike. */
function fit(side: BcSide | null | undefined, team: Lineup): number {
  if (!side) return 0;
  const named = side.name && mentions(side.name, team) ? 2 : 0;
  const handles = new Set(team.players.map((p) => handleKey(p.handle)));
  const players = (side.players ?? []).filter((p) => handles.has(handleKey(p.name))).length;
  return named + players;
}

/**
 * Which of Kiming's sides played blue in a replay: 0 or 1, or undefined where neither the
 * teams' names nor their players tell.
 */
export function blueOf(replay: BcReplaySummary, sides: Lineup[]): number | undefined {
  const [a, b] = sides;
  if (!a || !b) return undefined;
  const straight = fit(replay.blue, a) + fit(replay.orange, b);
  const crossed = fit(replay.blue, b) + fit(replay.orange, a);
  if (straight === crossed) return undefined;
  return straight > crossed ? 0 : 1;
}

const goals = (side: BcSide | null | undefined) => side?.goals ?? 0;

/**
 * The replays of a series in the order of its games, each with the side that played blue. Null
 * unless they tell the same story as Kiming's games: as many of them, once replays uploaded
 * twice and games cut short are left out, and each won by the same team.
 */
export function alignReplays(
  replays: BcReplaySummary[],
  sides: Lineup[],
  games: { status: string; winner?: number }[],
): { index: number; id: string; blue: number }[] | null {
  const seen = new Set<string>();
  const kept = [...replays]
    .filter((r) => r.duration === undefined || r.duration >= 120)
    .filter((r) => {
      const key = r.rocket_league_id ?? r.id;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((x, y) => (x.date ?? "").localeCompare(y.date ?? ""));
  const finished = games.filter((g) => g.status === "finished");
  if (!finished.length || kept.length !== finished.length) return null;
  const out: { index: number; id: string; blue: number }[] = [];
  for (const [index, replay] of kept.entries()) {
    const blue = blueOf(replay, sides);
    if (blue === undefined) return null;
    const [b, o] = [goals(replay.blue), goals(replay.orange)];
    if (b === o) return null;
    const winner = b > o ? blue : 1 - blue;
    const ours = games[index];
    if (!ours || ours.status !== "finished") return null;
    if (ours.winner !== undefined && ours.winner !== winner) return null;
    out.push({ index, id: replay.id, blue });
  }
  return out;
}

const count = (n: number | undefined) => (typeof n === "number" && Number.isFinite(n) ? n : 0);

/**
 * One game as Kiming keeps it: the goals by side, the clock with any overtime, and a line for
 * every player. A player Kiming does not know keeps the name the replay gives and no link.
 */
export function readReplay(
  replay: BcReplay,
  blue: number,
  sides: Lineup[],
): Pick<GameResult, "scores" | "clock" | "detail" | "lines"> | null {
  if (replay.status && replay.status !== "ok") return null;
  const lines: PlayerLine[] = [];
  for (const [color, team] of [
    [0, replay.blue],
    [1, replay.orange],
  ] as const) {
    const side = color === 0 ? blue : 1 - blue;
    const roster = sides[side]?.players ?? [];
    for (const p of team?.players ?? []) {
      const core = p.stats?.core;
      if (!core) continue;
      const known = roster.find((r) => handleKey(r.handle) === handleKey(p.name));
      lines.push({
        playerId: known?.id ?? "",
        handle: p.name,
        side,
        kills: count(p.stats?.demo?.inflicted),
        deaths: count(p.stats?.demo?.taken),
        assists: count(core.assists),
        goals: count(core.goals),
        saves: count(core.saves),
        shots: count(core.shots),
        score: count(core.score),
        ...(typeof p.stats?.boost?.bpm === "number" && { boost: Math.round(p.stats.boost.bpm) }),
      });
    }
  }
  if (!lines.length) return null;
  const scores = [0, 0];
  scores[blue] = teamGoals(replay.blue);
  scores[1 - blue] = teamGoals(replay.orange);
  const extra = replay.overtime ? Math.round(replay.overtime_seconds ?? 0) : 0;
  return {
    scores,
    clock: 300 + extra,
    ...(replay.overtime && { detail: "Overtime" }),
    lines: lines.sort((x, y) => x.side - y.side || (y.score ?? 0) - (x.score ?? 0)),
  };
}
