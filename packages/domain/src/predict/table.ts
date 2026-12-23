/**
 * Who the table places (Kiming Rating v2, docs/research/RATINGS-V2.md §5.5–5.7 and §11.3): rules
 * about the table, not about the forecast. None of them moves a strength or a chance.
 *
 * - **Active** (§5.6): a team is placed only with a series in the last 90 days (CS2, Dota 2,
 *   Rocket League) or 120 days (League, Valorant, Siege), each game's calendar. Up to 180 days it
 *   stays listed, greyed and without a number; after that it is not listed until it plays again.
 * - **Roster core** (§5.7): a team's core is a majority of its last line-up, 3 of 5 (2 of 3 in
 *   Rocket League). When the core has since played for another team and the team itself has not
 *   played since, it leaves the table at once, "roster left (to X)". A team that kept only a
 *   minority of its previous line-up is marked "rebuilt roster" for its next 10 series.
 * - **Successor ids** (§5.5): a team that carries on under a new id (a rename the source filed as
 *   a new team) is joined to it, so that it keeps its history and rating.
 * - **Chess** (§8.7): a player is on one of FIDE's three lists only with a game in that time control
 *   in the last 12 months, as FIDE counts it; the rating is kept.
 *
 * Nothing here reads or writes anything.
 */

import type { Rated } from "../rating.ts";
import type { SeriesPlayed } from "./strength.ts";
import { DAY } from "../days.ts";

/**
 * §5.6: days since its last series within which a team is placed, per game: 90 where breaks are
 * short or rosters dissolve quickly, 120 where the off-season is long. A setting, re-checked
 * yearly with `scripts/research/ratings/v2/activity.ts`.
 */
export const ACTIVE_DAYS: Readonly<Record<string, number>> = {
  cs2: 90,
  dota2: 90,
  "rocket-league": 90,
  lol: 120,
  valorant: 120,
  r6siege: 120,
};

/** The active window of a game, in days; 90 for a game not named. */
export const activeDaysOf = (game: string): number => ACTIVE_DAYS[game] ?? 90;

/** §5.6: after this many days without a series a team is no longer listed, in every game. */
export const LISTED_DAYS = 180;

/** §5.7: a rebuilt roster is marked for this many series, the one of the change included. */
export const REBUILT_SERIES = 10;

/** Players a side fields: three in Rocket League, five elsewhere. */
export const teamSizeOf = (game: string): number => (game === "rocket-league" ? 3 : 5);

/** §5.7: a team's core, a majority of its line-up: 3 of 5, 2 of 3. */
export const coreOf = (game: string): number => Math.floor(teamSizeOf(game) / 2) + 1;

/** What the roster rule says of one team as of a moment (`rosterMarksOf`). */
export interface RosterMark {
  /**
   * The core of its last line-up has since played for other teams, and it has not played since:
   * the team most of them play for now. Such a team is not placed.
   */
  left?: string;
  /** It kept only a minority of its previous line-up, and is within its 10 series since. */
  rebuilt?: boolean;
}

interface TeamRoster {
  /** Its last full line-up, sorted. */
  last?: readonly string[];
  /** When it last played. */
  lastAt: number;
  /** Its series since a rebuild, the one of the change counted; undefined without one. */
  sinceRebuild?: number;
}

const kept = (a: readonly string[], b: readonly string[]) => {
  const set = new Set(b);
  return a.filter((p) => set.has(p)).length;
};

/**
 * Every team's roster marks as of `now`, from its series before it with the line-ups that played
 * them (`SeriesPlayed.lineups`). A line-up counts only when it is full (five players, three in
 * Rocket League); a line-up with substitutes listed counts too. Results may come in any order.
 */
export function rosterMarksOf(
  game: string,
  series: Iterable<SeriesPlayed>,
  now: number,
): Map<string, RosterMark> {
  const size = teamSizeOf(game);
  const core = coreOf(game);
  const sorted = [...series].filter((r) => r.at < now).sort((x, y) => x.at - y.at);
  const teams = new Map<string, TeamRoster>();
  /** Each player's latest series: when, and for whom. */
  const latest = new Map<string, { at: number; team: string }>();
  /**
   * When each player left each team they played for: their first series for another team after
   * their last for it. Playing for the team again takes the entry out.
   */
  const left = new Map<string, Map<string, number>>();
  for (const r of sorted) {
    r.teams.forEach((team, i) => {
      const state = teams.get(team) ?? { lastAt: r.at };
      teams.set(team, state);
      state.lastAt = r.at;
      const lineup = r.lineups?.[i];
      if (lineup && lineup.length >= size) {
        const current = [...lineup].sort();
        if (state.last && current.join() !== state.last.join()) {
          // A minority of the previous line-up kept: rebuilt, counted from this series.
          if (Math.min(size, kept(current, state.last)) < core) state.sinceRebuild = 0;
        }
        state.last = current;
      }
      if (state.sinceRebuild !== undefined) state.sinceRebuild++;
      for (const p of lineup ?? []) {
        const was = latest.get(p);
        const moves = left.get(p) ?? new Map<string, number>();
        left.set(p, moves);
        moves.delete(team);
        if (was && was.team !== team) moves.set(was.team, r.at);
        latest.set(p, { at: r.at, team });
      }
    });
  }
  const out = new Map<string, RosterMark>();
  for (const [team, state] of teams) {
    const mark: RosterMark = {};
    // The players of its last line-up who left it after its last series, by the team each plays
    // for now. A team that played on after they left (with players Kiming was not told of) has
    // not lost them since: its last line-up is only the last one known.
    const gone = new Map<string, { count: number; at: number }>();
    for (const p of state.last ?? []) {
      const at = left.get(p)?.get(team);
      const seen = latest.get(p);
      if (at === undefined || at <= state.lastAt || !seen || seen.team === team) continue;
      const g = gone.get(seen.team) ?? { count: 0, at: 0 };
      g.count++;
      g.at = Math.max(g.at, seen.at);
      gone.set(seen.team, g);
    }
    const count = [...gone.values()].reduce((sum, g) => sum + g.count, 0);
    if (count >= core) {
      // Where most of them went; between equals, where one played last.
      mark.left = [...gone.entries()].sort(
        ([x, a], [y, b]) => b.count - a.count || b.at - a.at || x.localeCompare(y),
      )[0]![0];
    } else if (state.sinceRebuild !== undefined && state.sinceRebuild <= REBUILT_SERIES) {
      mark.rebuilt = true;
    }
    if (mark.left || mark.rebuilt) out.set(team, mark);
  }
  return out;
}

/**
 * §5.5: how soon after the old id's last series the new one's first must come for the two to be
 * one team. Long enough for an off-season rename (DWG KIA's last series to Dplus KIA's first was
 * 87 days), short enough that a line-up that sat out half a year is not taken for one that
 * carried on.
 */
export const SUCCESSOR_DAYS = 120;

/** A team's rename as Leaguepedia records it (`TeamRenames`). */
export interface TeamRename {
  /** YYYY-MM-DD. */
  day: string;
  oldName: string;
  newName: string;
  /** "rename", "rebrand", "acquire", …; only renames and rebrands join two ids. */
  verb?: string;
}

/**
 * The verbs of a rename that keeps the team: an organisation's new name. "acquire" (a roster
 * signed by another organisation) is left out, as are the wiki's rare others.
 */
const RENAME_VERBS = new Set(["rename", "rebrand", "reband"]);

/** A name as two sources may both write it: "Dplus Kia" and "Dplus KIA" are one. */
const nameKey = (name: string) =>
  name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/**
 * §5.5, League: the ids joined by Leaguepedia's renames. A rename joins an old id to a new one
 * only where the source's names say so without doubt: exactly one id played under the old name
 * and stopped within `SUCCESSOR_DAYS` before the rename (or a month after), and exactly one id
 * under the new name began within a month before it and `SUCCESSOR_DAYS` after, after the old
 * one's last series. Direct joins, chains not resolved.
 */
function renamedOf(
  renames: readonly TeamRename[],
  series: readonly (SeriesPlayed & { names?: readonly string[] })[],
): Map<string, string> {
  const byName = new Map<string, Set<string>>();
  const first = new Map<string, number>();
  const last = new Map<string, number>();
  for (const r of series)
    r.teams.forEach((team, i) => {
      if (!first.has(team) || r.at < first.get(team)!) first.set(team, r.at);
      if (!last.has(team) || r.at > last.get(team)!) last.set(team, r.at);
      const name = r.names?.[i];
      if (!name) return;
      const key = nameKey(name);
      const ids = byName.get(key) ?? new Set<string>();
      ids.add(team);
      byName.set(key, ids);
    });
  const out = new Map<string, string>();
  const slack = 30 * DAY;
  const reach = SUCCESSOR_DAYS * DAY;
  for (const rename of renames) {
    if (!RENAME_VERBS.has((rename.verb ?? "rename").toLowerCase())) continue;
    const day = Date.parse(`${rename.day.slice(0, 10)}T00:00:00Z`);
    if (!Number.isFinite(day) || nameKey(rename.oldName) === nameKey(rename.newName)) continue;
    const olds = [...(byName.get(nameKey(rename.oldName)) ?? [])].filter(
      (id) => last.get(id)! >= day - reach && last.get(id)! <= day + slack,
    );
    if (olds.length !== 1) continue;
    const old = olds[0]!;
    const news = [...(byName.get(nameKey(rename.newName)) ?? [])].filter(
      (id) =>
        id !== old &&
        first.get(id)! > last.get(old)! &&
        first.get(id)! >= day - slack &&
        first.get(id)! <= day + reach,
    );
    if (news.length === 1) out.set(old, news[0]!);
  }
  return out;
}

/**
 * §5.5: the ids that carry on as another (old → new), each chain resolved to its last id. A new
 * id is the old one's successor only where nothing else could be meant. From the line-ups (every
 * game):
 *
 * - the new id's first series comes after the old id's last, within `SUCCESSOR_DAYS`;
 * - both line-ups are known and full, and the new one keeps all but one of the old's players
 *   (4 of 5; in Rocket League all 3, since 2 of 3 is how a new team is often formed there);
 * - none of those players played for any third team in between;
 * - the old id has one such successor, and the new id one such predecessor.
 *
 * And from Leaguepedia's renames (`renames`, League only; `renamedOf`), which also join a rename
 * over an off-season with a new line-up (SK Telecom T1 → T1, DWG KIA → Dplus KIA), where the
 * line-ups alone cannot tell a rename from a roster that moved. Where the two disagree, the
 * rename wins.
 *
 * A wrong join is worse than a missed one: a missed rename leaves the old id unplaced anyway,
 * by the roster rule ("roster left (to X)"), once its core has played for the new id.
 */
export function successorsOf(
  game: string,
  series: Iterable<SeriesPlayed & { names?: readonly string[] }>,
  renames: readonly TeamRename[] = [],
): Map<string, string> {
  const list = [...series].sort((x, y) => x.at - y.at);
  const direct = carriedOf(game, list);
  for (const [old, next] of renamedOf(renames, list)) direct.set(old, next);
  // Each new id the successor of one old id only, after the two are put together.
  const claims = new Map<string, number>();
  for (const next of direct.values()) claims.set(next, (claims.get(next) ?? 0) + 1);
  for (const [old, next] of direct) if (claims.get(next)! > 1) direct.delete(old);
  // Chains (A → B → C) to their end; a chain only moves forward in time, so it ends.
  const out = new Map<string, string>();
  for (const old of direct.keys()) {
    let end = direct.get(old)!;
    const seen = new Set([old]);
    while (direct.has(end) && !seen.has(end)) {
      seen.add(end);
      end = direct.get(end)!;
    }
    out.set(old, end);
  }
  return out;
}

/** The direct joins the line-ups show (`successorsOf`), from series in the order played. */
function carriedOf(game: string, sorted: readonly SeriesPlayed[]): Map<string, string> {
  const size = teamSizeOf(game);
  const need = game === "rocket-league" ? size : size - 1;
  interface Span {
    first: number;
    last: number;
    firstLineup?: readonly string[];
    lastLineup?: readonly string[];
    firstFull: boolean;
    lastFull: boolean;
  }
  const spans = new Map<string, Span>();
  /** Every series a player played: when, and for whom. */
  const played = new Map<string, { at: number; team: string }[]>();
  for (const r of sorted) {
    r.teams.forEach((team, i) => {
      const lineup = r.lineups?.[i];
      const full = !!lineup && lineup.length >= size;
      let span = spans.get(team);
      if (!span) {
        span = { first: r.at, last: r.at, firstLineup: lineup, firstFull: full, lastFull: full };
        spans.set(team, span);
      }
      span.last = r.at;
      span.lastLineup = lineup;
      span.lastFull = full;
      for (const p of lineup ?? []) {
        const list = played.get(p) ?? [];
        list.push({ at: r.at, team });
        played.set(p, list);
      }
    });
  }
  const starts = [...spans.entries()]
    .filter(([, s]) => s.firstFull)
    .sort(([, x], [, y]) => x.first - y.first);
  const candidates = new Map<string, string>();
  for (const [old, a] of spans) {
    if (!a.lastFull || !a.lastLineup) continue;
    const before = new Set(a.lastLineup);
    const found: string[] = [];
    for (const [next, b] of starts) {
      if (b.first <= a.last) continue;
      if (b.first > a.last + SUCCESSOR_DAYS * DAY) break;
      const carried = b.firstLineup!.filter((p) => before.has(p));
      if (carried.length < need) continue;
      // Nobody carried over played for a third team in between.
      const elsewhere = carried.some((p) =>
        (played.get(p) ?? []).some(
          (x) => x.at > a.last && x.at < b.first && x.team !== old && x.team !== next,
        ),
      );
      if (!elsewhere) found.push(next);
    }
    if (found.length === 1) candidates.set(old, found[0]!);
  }
  return candidates;
}

/** Series with each old id put under the id it carries on as (`successorsOf`). */
export function joinSuccessors<T extends SeriesPlayed>(
  series: readonly T[],
  successors: ReadonlyMap<string, string>,
): T[] {
  if (!successors.size) return [...series];
  return series.flatMap((r) => {
    const a = successors.get(r.teams[0]) ?? r.teams[0];
    const b = successors.get(r.teams[1]) ?? r.teams[1];
    if (a === r.teams[0] && b === r.teams[1]) return [r];
    if (a === b) return [];
    return [{ ...r, teams: [a, b] as const }];
  });
}

/** What the table needs of a team's rating. */
export interface TableRow {
  team: string;
  rating: number;
  deviation: number;
  lastPlayed: number;
}

/** A team's place in the table, where it is listed (`tableOf`). */
export interface TablePlace {
  /** Its number: active teams only, 1 for the strongest. */
  rank?: number;
  /** Its position among the listed, active and greyed alike, in rating order. */
  listed: number;
  /** Greyed: no series within its game's active window, but within 180 days. */
  idle: boolean;
}

/**
 * §11.3: the table of one game. Listed: settled (deviation under `settled`), a series within 180
 * days, its roster core not gone (`marks`), and `placeable`. Numbered: the listed teams with a
 * series within the game's active window. Equal ratings go to the surer one first.
 */
export function tableOf(
  rows: readonly TableRow[],
  now: number,
  {
    game,
    settled,
    marks,
    placeable = () => true,
  }: {
    game: string;
    settled: number;
    marks?: ReadonlyMap<string, RosterMark>;
    placeable?: (team: string) => boolean;
  },
): Map<string, TablePlace> {
  const active = activeDaysOf(game) * DAY;
  const listed = rows
    .filter(
      (r) =>
        placeable(r.team) &&
        r.deviation < settled &&
        now - r.lastPlayed <= LISTED_DAYS * DAY &&
        !marks?.get(r.team)?.left,
    )
    .sort(
      (x, y) => y.rating - x.rating || x.deviation - y.deviation || x.team.localeCompare(y.team),
    );
  const out = new Map<string, TablePlace>();
  let rank = 0;
  listed.forEach((r, i) => {
    const idle = now - r.lastPlayed > active;
    out.set(r.team, { listed: i + 1, idle, ...(!idle && { rank: ++rank }) });
  });
  return out;
}

/**
 * Rows as the store keeps them, with the table's say on each (`tableOf`, `rosterMarksOf`): its
 * number, its position among the listed, greyed or not, and its roster marks. Whatever the rows
 * said of these before is replaced. `names` names the team a core went to.
 */
export function withTable(
  rows: readonly Rated[],
  now: number,
  options: {
    game: string;
    settled: number;
    marks?: ReadonlyMap<string, RosterMark>;
    placeable?: (team: string) => boolean;
    names?: ReadonlyMap<string, string>;
  },
): Rated[] {
  const table = tableOf(rows, now, options);
  return rows.map(({ rank, listed, idle, left, rebuilt, ...row }) => {
    const place = table.get(row.team);
    const mark = options.marks?.get(row.team);
    return {
      ...row,
      ...(place?.rank !== undefined && { rank: place.rank }),
      ...(place && { listed: place.listed }),
      ...(place?.idle && { idle: true }),
      ...(mark?.left && {
        left: { team: mark.left, name: options.names?.get(mark.left) ?? "" },
      }),
      ...(mark?.rebuilt && { rebuilt: true }),
    };
  });
}

/**
 * A row for each id that carries on as another (`successorsOf`): its successor's figures, no
 * place, and the id it carries on as. So that a page of the old id shows where the team went,
 * and a place it held before the join is taken away.
 */
export function successorRows(
  rows: readonly Rated[],
  successors: ReadonlyMap<string, string>,
  names: ReadonlyMap<string, string>,
): Rated[] {
  const byTeam = new Map(rows.map((r) => [r.team, r]));
  return [...successors].flatMap(([old, next]) => {
    const now = byTeam.get(next);
    if (!now) return [];
    const { rank, listed, idle, left, rebuilt, ...row } = now;
    return [
      {
        ...row,
        team: old,
        name: names.get(old) ?? "",
        into: { team: next, name: now.name },
      },
    ];
  });
}

/** §8.7: FIDE's three lists, classical first ("standard", as FIDE calls it). */
export type ChessList = "standard" | "rapid" | "blitz";

/** Each list's last game on record, as a day ("2026-03-21"); absent where none is. */
export type ChessLast = Partial<Record<ChessList, string>>;

/** §8.7: a player is active in a time control with a game in it within a year, as FIDE has it. */
export const CHESS_ACTIVE_DAYS = 365;

const LIST_OF_SPEED: Readonly<Record<string, ChessList>> = {
  s: "standard",
  r: "rapid",
  b: "blitz",
};

/**
 * A player's last game in each time control, from their games on record (`HistoryGame`s, in any
 * order). Games that do not count (an exhibition, a set position) and games of unknown speed are
 * left out; a game known only to its month counts as played on its first day, one known only to
 * its year not at all.
 */
export function chessLastOf(
  games: Iterable<{ day: string; speed: string; mark?: string }>,
): ChessLast {
  const out: ChessLast = {};
  for (const g of games) {
    const list = LIST_OF_SPEED[g.speed];
    if (!list || g.mark || g.day.length < 7) continue;
    const day = g.day.length >= 10 ? g.day.slice(0, 10) : `${g.day.slice(0, 7)}-01`;
    if (!out[list] || day > out[list]) out[list] = day;
  }
  return out;
}

/** Two sources' records of one player put together: the later day in each list. */
export function chessLastOfBoth(a: ChessLast, b: ChessLast): ChessLast {
  const out: ChessLast = { ...a };
  for (const [list, day] of Object.entries(b) as [ChessList, string][])
    if (!out[list] || day > out[list]) out[list] = day;
  return out;
}

/**
 * The moment a game must be at or after to count as active: a year before `now`, or before the
 * end of the month the record reaches to (`through`, "2026-10"), if that is earlier. The record
 * of games is built a month at a time, so a player is not called inactive for a month it does
 * not have yet.
 */
export function chessCutoff(now: number, through?: string): number {
  const [y, m] = (through ?? "").split("-").map(Number);
  const end = y && m ? Date.UTC(y, m, 1) : now;
  return Math.min(now, end) - CHESS_ACTIVE_DAYS * DAY;
}

/** Whether a player whose last game in a list was on `last` is active in it (`chessCutoff`). */
export function chessActive(last: string | undefined, cutoff: number): boolean {
  return !!last && Date.parse(`${last}T00:00:00Z`) >= cutoff;
}
