import { type Atlas, fieldPlaces, seriesScore, winnerOf } from "./derive.ts";
import type { Match, OfficialStanding, Round, Stage, Tournament } from "./model.ts";
import { DAY } from "./days.ts";

/**
 * How a competition is played, read from what is known of it.
 *
 * A source seldom says "this is a Swiss stage" or "these four broadcasts are one event". The
 * matches do: who met whom, in what order, at what record, and who turned up in the stage after.
 * This file reads an event into the few shapes every competition is made of, so that a screen
 * can draw any of them the same way, whatever the game:
 *
 * - `tree`: elimination. Lose and you are out, or down a bracket. Single and double
 *   elimination, a group of four played as a small bracket, a match for third place, several
 *   brackets side by side that play for places.
 * - `records`: Swiss by record. Teams with the same record meet; so many wins go through, so
 *   many losses go out.
 * - `table`: standings. Everyone plays everyone, a league season, a Swiss counted in points.
 * - `duel`: one match between two, however many games it has.
 * - `heats`: more than two in a match, the first few of each go on.
 * - `list`: rounds and their pairings, where nothing more can be said.
 *
 * An event is `steps` in the order they are played. A step has one `pool` or several side by
 * side (groups). What happened to each competitor in a pool is its `fate`: through, out, or
 * still in it. Nothing here is guessed: a fate is said only where the matches show it.
 */

export type Shape = "tree" | "records" | "table" | "duel" | "heats" | "list";

export interface Fate {
  state: "through" | "out" | "in" | "won";
  /** Where a competitor that is through goes: "Stage 2", "Semifinals". */
  to?: string;
  /** The place it finished in, where the matches say: "2nd", "3rd–4th". */
  place?: string;
}

export interface TreeRead {
  /** The rounds of the main tree, in the order they are played. */
  upper: Round[];
  /** The rounds between the two of a triple elimination, for whoever has lost once. */
  mid?: Round[];
  /** The rounds of the lower bracket, where one defeat is not the end. */
  lower: Round[];
  /** The match for third place, which stands apart from the tree. */
  third?: string;
  /** Where the winner and the loser of a match go next, by match id. */
  links: Record<string, { winner?: string; loser?: string }>;
  /**
   * Who went on from a match where the score alone does not say (level on points, settled
   * by a tie-break that is not on record): the side that played in the round after.
   */
  winners: Record<string, number>;
  /** Several trees in one pool play for places; what this one is. */
  title?: string;
}

export interface Bucket {
  wins: number;
  losses: number;
  matchIds: string[];
  /** Matches of this record still to be drawn. */
  open: number;
  /** Who is already at this record and waits to be drawn against someone. */
  waiting: string[];
  /** What a match at this record decides. */
  says: "" | "through" | "out" | "both";
}

export interface RecordsColumn {
  /** 1-based. The column after the last round holds only those who finished in it. */
  round: number;
  /** When the round's first match is due. */
  at?: string;
  /** Who finished with the wins to go through, or the losses to go out, in the round before. */
  through: string[];
  out: string[];
  buckets: Bucket[];
}

export interface RecordLine {
  competitorId: string;
  wins: number;
  losses: number;
  /** In order: won or lost, against whom, in which match. */
  path: { won: boolean; other: string; matchId: string }[];
}

export interface RecordsRead {
  wins: number;
  losses: number;
  columns: RecordsColumn[];
  lines: RecordLine[];
}

export interface TableResult {
  matchId: string;
  opponent: string;
  /** "hidden": over, with a result the viewer keeps back to watch later. */
  result: "W" | "D" | "L" | "live" | "next" | "hidden";
  /** What it added to the row's points, once it is over. */
  points?: number;
}

export interface TableRow {
  competitorId: string;
  /** Shared by rows level on everything the table counts. */
  rank: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  /** Points as chess counts them, or matches won. */
  points: number;
  /** Games (maps, boards) won and lost over all matches. */
  gamesFor: number;
  gamesAgainst: number;
  /** In the order they were or will be played. */
  results: TableResult[];
}

export interface TableRead {
  kind: "round-robin" | "league" | "swiss";
  /** How often everyone meets everyone, in a round robin. */
  times: number;
  /** Counted in points with halves for draws, or in matches won and lost. */
  by: "points" | "wins";
  rows: TableRow[];
  /** How many results a full row has. */
  rounds: number;
  /** The points and places are the organiser's own, not counted from the games. */
  official?: boolean;
  /** Which of its groups each plays in, where one table stands over several: "Legend". */
  groups?: Record<string, string>;
}

export interface Pool {
  key: string;
  tournament: Tournament;
  stage: Stage;
  /** The part of the event this is: "Group A", "Stage 2", "Semifinals". Empty where it has none. */
  name: string;
  shape: Shape;
  matches: Match[];
  /** Everyone known to play in it. */
  field: string[];
  /** How many play in it, as far as can be told. */
  size: number;
  trees: TreeRead[];
  records?: RecordsRead;
  table?: TableRead;
  state: "later" | "now" | "done";
  fates: Record<string, Fate>;
  /** One word for the way it is played: "Swiss", "Bracket", "Round robin". */
  kind: string;
  /** A few words on the way it is played. */
  how: string;
  /** Not every match of it is on hand, so nothing is counted from it. */
  partial: boolean;
  /** Its matches are the boards of team matches: the teams themselves are not known. */
  opaque?: boolean;
}

export interface Step {
  key: string;
  name: string;
  pools: Pool[];
  start: string;
  end: string;
  state: "later" | "now" | "done";
  /** How many play in it. */
  size: number;
  /** How many go on to the next step, once that is known. */
  through?: number;
  /** How many come into the next step from elsewhere. */
  joins?: number;
  /** Its winner is in no step after it: what follows is played beside it, not decided by it. */
  whole?: boolean;
}

export interface EventRead {
  /** Competitions under one name that are played side by side: Masters, Challengers. */
  sections: {
    key: string;
    name: string;
    tournamentId: string;
    current: boolean;
    start: string;
    end: string;
  }[];
  /** The name of the whole section the steps belong to. */
  name: string;
  steps: Step[];
  /** The step the asked-for tournament belongs to. */
  at: number;
}

// ---------------------------------------------------------------------------------------------
// Small things

const sidesOf = (m: Match): string[] =>
  m.sides.map((s) => s.competitorId).filter((id): id is string => !!id);
const paired = (m: Match) => m.sides.length === 2 && m.sides.every((s) => s.competitorId);
const byTime = (a: Match, b: Match) => a.scheduledAt.localeCompare(b.scheduledAt);
const COUNT = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight"];
const count = (n: number) => COUNT[n] ?? String(n);
const ORDINAL = ["", "1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th"];
export const ordinal = (n: number) =>
  ORDINAL[n] ??
  `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

/** Words that name a stage of an event, not a competition of its own. */
const STAGE_WORD =
  /\b(groups?|stage|rounds?|round.robin|swiss|qualif\w*|play.?ins?|play.?offs?|knock.?outs?|quarter\w*|semi\w*|finals?|tie.?breaks?|bracket|regular season|deciders?)\b/i;
const GROUP_WORD = /\b(group|pool|gruppe)\b/i;

/** How late in an event a part of this name is played: a semifinal before a final. */
function late(name: string): number {
  if (/semi/i.test(name)) return 3;
  if (/quarter/i.test(name)) return 2;
  if (/\bfinals?\b/i.test(name)) return 4;
  if (/knock.?out|play.?off|bracket|round of/i.test(name)) return 1;
  return 0;
}

/** A chess event played by teams, told by its name or by its own description. */
const TEAM_WORD =
  /\b(teams?|equipos|[ée]quipes|mannschaft\w*|league|liga|bundesliga|meesterklasse|olympiad|nations)\b/i;

/** The tempo a part of a chess event names: a rapid and a blitz of one event are two competitions. */
const tempoOf = (name: string) => /\b(rapid|blitz|bullet|classical|chess960)\b/i.exec(name)?.[1];
const sameTempo = (a: string, b: string) => {
  const [x, y] = [tempoOf(a)?.toLowerCase(), tempoOf(b)?.toLowerCase()];
  return !x || !y || x === y;
};

/** What a part of an event is called once the event's own name is taken off it. */
export function partName(part: Tournament): string {
  const series = part.series ?? "";
  const rest = series && part.name.startsWith(series) ? part.name.slice(series.length) : part.name;
  return rest.replace(/^[\s:|–-]+/, "").trim() || part.name;
}

/** The winner of a finished match, where the score says so. */
function wonBy(m: Match): number | undefined {
  const w = winnerOf(m);
  return typeof w === "number" ? w : undefined;
}

// ---------------------------------------------------------------------------------------------
// One stage of one tournament, with what is on hand of it

interface Unit {
  tournament: Tournament;
  stage: Stage;
  name: string;
  matches: Match[];
  /** How many matches the stage lists, on hand or not. */
  listed: number;
  field: string[];
}

function unitOf(atlas: Atlas, tournament: Tournament, stage: Stage, alone: boolean): Unit {
  const matches = atlas.stageMatches(stage).sort(byTime);
  const field = [...new Set(matches.flatMap(sidesOf))];
  // A broadcast that is one part of an event is known by the part's name, not by "Rounds".
  const name = tournament.stages.length === 1 && !alone ? partName(tournament) : stage.name;
  return {
    tournament,
    stage,
    name,
    matches,
    listed: stage.rounds.reduce((n, r) => n + r.matchIds.length, 0),
    field,
  };
}

const overlap = (a: Unit, b: Unit) => a.stage.start <= b.stage.end && b.stage.start <= a.stage.end;
const shared = (a: string[], b: Set<string>) => a.filter((id) => b.has(id)).length;

/** A part that only repeats what its sister parts hold ("Group Stage: Combined") is left out. */
function withoutCopies(units: Unit[]): Unit[] {
  return units.filter((u) => {
    if (u.field.length < 4) return true;
    const sisters = units.filter(
      (o) =>
        o !== u &&
        overlap(o, u) &&
        o.field.length < u.field.length &&
        o.field.length > 0 &&
        shared(o.field, new Set(u.field)) === o.field.length,
    );
    if (sisters.length < 2) return true;
    const together = new Set(sisters.flatMap((o) => o.field));
    const games = sisters.reduce((n, o) => n + o.matches.length, 0);
    return !(together.size === u.field.length && games === u.matches.length);
  });
}

/**
 * The parts of an event sorted into competitions (`sections`), each a run of steps, each step
 * one part or several side by side.
 */
function chain(units: Unit[]): Unit[][][] {
  // A part with no match yet is not told apart by time.
  const firstOf = (u: Unit) =>
    units.every((o) => o.matches.length) ? u.matches[0]!.scheduledAt : "";
  const inOrder = [...units].sort(
    (a, b) =>
      a.stage.start.localeCompare(b.stage.start) ||
      late(a.name) - late(b.name) ||
      // Two parts of one day: the one whose first match comes first.
      firstOf(a).localeCompare(firstOf(b)) ||
      a.stage.end.localeCompare(b.stage.end) ||
      a.name.localeCompare(b.name, undefined, { numeric: true }),
  );
  const sections: Unit[][][] = [];
  // The stages of one tournament are one competition, whatever they are called.
  const whole = new Map<string, Unit[][]>();
  for (const u of inOrder) {
    if (u.tournament.stages.length > 1) {
      const steps = whole.get(u.tournament.id) ?? [];
      if (!whole.has(u.tournament.id)) {
        whole.set(u.tournament.id, steps);
        sections.push(steps);
      }
      const last = steps.at(-1);
      const known = new Set(last?.flatMap((o) => o.field));
      const beside =
        last?.every((o) => overlap(o, u)) &&
        (GROUP_WORD.test(u.name) || (u.field.length > 0 && shared(u.field, known) === 0)) &&
        last.every((o) => GROUP_WORD.test(o.name) === GROUP_WORD.test(u.name));
      if (last && beside) last.push(u);
      else steps.push([u]);
      continue;
    }
    // A broadcast of its own: one more group of a step, the step after one, or a new competition.
    let placed = false;
    for (const steps of sections) {
      if (steps[0]?.[0]?.tournament.stages.length !== 1) continue;
      const last = steps.at(-1)!;
      const groups =
        GROUP_WORD.test(u.name) &&
        last.every(
          (o) =>
            GROUP_WORD.test(o.name) &&
            overlap(o, u) &&
            shared(u.field, new Set(o.field)) === 0 &&
            o.tournament.id !== u.tournament.id,
        );
      if (groups) {
        last.push(u);
        placed = true;
        break;
      }
      const before = new Set(steps.flatMap((step) => step.flatMap((o) => o.field)));
      const gap = (Date.parse(u.stage.start) - Date.parse(last[0]!.stage.end)) / DAY;
      const staged = STAGE_WORD.test(u.name) || last.some((o) => STAGE_WORD.test(o.name));
      const from = u.field.length
        ? shared(u.field, before) >= 0.6 * u.field.length
        : STAGE_WORD.test(u.name);
      const after = last.every((o) => u.stage.start >= o.stage.start) && gap <= 45;
      if (staged && from && after && last.every((o) => sameTempo(o.name, u.name))) {
        steps.push([u]);
        placed = true;
        break;
      }
    }
    if (!placed) sections.push([[u]]);
  }
  return sections;
}

// ---------------------------------------------------------------------------------------------
// Elimination

function emptyTree(): TreeRead {
  return { upper: [], lower: [], links: {}, winners: {} };
}

const lowerName = (name: string) =>
  /lower|loser|elimination|decider/i.test(name) && !/3rd|third|bronze|place/i.test(name);
/** "Upper Bracket Semifinals" is "Semifinals" under a heading that says which bracket it is. */
/** Every round of a tree: the upper bracket's, the middle one's, the lower one's. */
export const roundsOf = (tree: TreeRead): Round[] => [
  ...tree.upper,
  ...(tree.mid ?? []),
  ...tree.lower,
];

function plainRound(name: string): string {
  const rest = name
    .replace(/^(upper|mid(?:dle)?|lower|winners?'?|losers?'?)\s+bracket\s*/i, "")
    .replace(/\s+match(es)?$/i, "")
    .trim();
  return rest ? rest[0]!.toUpperCase() + rest.slice(1) : name;
}

/** A bracket as its source links it: which match feeds which. */
function treeFromLinks(stage: Stage, matches: Match[]): TreeRead {
  const tree = emptyTree();
  const byId = new Map(matches.map((m) => [m.id, m]));
  const feeders = new Map<string, { from: string; type: "winner" | "loser" }[]>();
  const named = new Map<string, string>();
  for (const r of stage.rounds) for (const id of r.matchIds) named.set(id, r.name);
  for (const m of matches) {
    if (!m.next) continue;
    tree.links[m.id] = { ...m.next };
    for (const type of ["winner", "loser"] as const) {
      const to = m.next[type];
      if (to && byId.has(to)) feeders.set(to, [...(feeders.get(to) ?? []), { from: m.id, type }]);
    }
  }
  // A link the source left out is known once it is played: whoever came out of a match goes on
  // to the next one they play here.
  if (feeders.size) {
    const played = matches.filter(paired).sort(byTime);
    played.forEach((m, i) => {
      const w = m.status === "finished" ? wonBy(m) : undefined;
      if (w === undefined) return;
      for (const type of ["winner", "loser"] as const) {
        const id = m.sides[type === "winner" ? w : 1 - w]?.competitorId;
        if (!id || tree.links[m.id]?.[type]) continue;
        const to = played.slice(i + 1).find((n) => n.sides.some((s) => s.competitorId === id));
        if (!to || (feeders.get(to.id)?.length ?? 0) > 1) continue;
        tree.links[m.id] = { ...tree.links[m.id], [type]: to.id };
        feeders.set(to.id, [...(feeders.get(to.id) ?? []), { from: m.id, type }]);
      }
    });
  }
  // The match for third place: fed only by losers, leading nowhere, beside a final fed by the
  // winners of the same matches.
  for (const m of matches) {
    const fed = feeders.get(m.id) ?? [];
    if (fed.length < 2 || tree.links[m.id] || !fed.every((f) => f.type === "loser")) continue;
    const finals = fed.map((f) => tree.links[f.from]?.winner);
    // In a group played as a bracket the same shape is the elimination match; its name says so.
    if (finals[0] && finals.every((id) => id === finals[0]) && !lowerName(named.get(m.id) ?? ""))
      tree.third = m.id;
  }
  // Below the line: a match that takes in a loser, or is fed only by such matches.
  const lower = new Set<string>();
  for (const m of matches) {
    if (m.id === tree.third) continue;
    const fed = feeders.get(m.id) ?? [];
    if (fed.some((f) => f.type === "loser" && f.from !== tree.third)) lower.add(m.id);
    // Where the source links nothing, the round's name is all there is to go on.
    else if (!fed.length && !tree.links[m.id] && /lower/i.test(named.get(m.id) ?? ""))
      lower.add(m.id);
  }
  // And a match whose winner goes on below the line: the winner of an upper match never does.
  // RLCS starts its lower bracket with teams from the groups, in rounds that take in no loser
  // ("Lower bracket round 1", "round 2"), before the upper bracket's losers drop in.
  for (let grew = true; grew;) {
    grew = false;
    for (const m of matches) {
      if (lower.has(m.id) || m.id === tree.third) continue;
      const fed = feeders.get(m.id) ?? [];
      const on = tree.links[m.id]?.winner;
      if ((fed.length && fed.every((f) => lower.has(f.from))) || (on && lower.has(on))) {
        lower.add(m.id);
        grew = true;
      }
    }
  }
  // An unlinked match in a round named for the lower bracket belongs there too.
  for (const m of matches)
    if (!feeders.has(m.id) && !tree.links[m.id] && lowerName(named.get(m.id) ?? "") && lower.size)
      lower.add(m.id);

  // Triple elimination: between the two stands a bracket for whoever has lost once. Its rounds
  // are told by their name, as nothing in the links sets them apart from the lower one's.
  const middle = new Set([...lower].filter((id) => /^mid(dle)?\b/i.test(named.get(id) ?? "")));
  const halfOf = (id: string) => (middle.has(id) ? "mid" : lower.has(id) ? "lower" : "upper");

  const depth = new Map<string, number>();
  const depthOf = (id: string): number => {
    const known = depth.get(id);
    if (known !== undefined) return known;
    depth.set(id, 0);
    const fed = (feeders.get(id) ?? []).filter((f) => halfOf(f.from) === halfOf(id));
    const d = fed.length ? 1 + Math.max(...fed.map((f) => depthOf(f.from))) : 0;
    depth.set(id, d);
    return d;
  };
  const half = (which: "upper" | "mid" | "lower"): Round[] => {
    const rounds = stage.rounds
      .map((r, index) => {
        const ids = r.matchIds.filter(
          (id) => byId.has(id) && halfOf(id) === which && id !== tree.third,
        );
        return { r, ids, index, depth: Math.min(...ids.map(depthOf)) };
      })
      .filter((x) => x.ids.length)
      .sort((x, y) => x.depth - y.depth || x.index - y.index);
    return rounds.map(({ r, ids }) => ({
      ...r,
      name: lower.size ? plainRound(r.name) : r.name.replace(/\s+match(es)?$/i, ""),
      matchIds: ids,
    }));
  };
  tree.upper = half("upper");
  if (middle.size) tree.mid = half("mid");
  tree.lower = half("lower");
  return tree;
}

const ROUND_FROM_END = ["Final", "Semifinals", "Quarterfinals", "Round of 16", "Round of 32"];
const SHORT_FROM_END = ["F", "SF", "QF", "R16", "R32"];

/**
 * Brackets read from the pairings alone, where no source links the matches: whoever meets after
 * each has played an earlier match came through those matches. Undefined where the pairings are
 * not a knockout (someone who lost plays on against the field, or a pair meets twice).
 */
function treesFromPairings(matches: Match[], name: string): TreeRead[] | undefined {
  const games = matches.filter(paired).sort(byTime);
  if (!games.length) return undefined;
  const last = new Map<string, Match>();
  const prev = new Map<string, (Match | undefined)[]>();
  const depth = new Map<string, number>();
  const pairs = new Set<string>();
  for (const m of games) {
    const ids = sidesOf(m);
    const key = [...ids].sort().join("|");
    if (pairs.has(key)) return undefined;
    pairs.add(key);
    const before = ids.map((id) => last.get(id));
    if (before[0] && before[0] === before[1]) return undefined;
    prev.set(m.id, before);
    depth.set(m.id, 1 + Math.max(0, ...before.map((b) => (b ? depth.get(b.id)! : 0))));
    for (const id of ids) last.set(id, m);
  }
  const deepest = Math.max(...depth.values());
  const at = (d: number) => games.filter((m) => depth.get(m.id) === d);
  // Everyone plays at most once in a round, and a round is never longer than the one before.
  for (let d = 1; d <= deepest; d++) {
    const seen = new Set<string>();
    for (const m of at(d))
      for (const id of sidesOf(m)) {
        if (seen.has(id)) return undefined;
        seen.add(id);
      }
    if (d === 1) continue;
    const twins = at(d).every((m) => (prev.get(m.id) ?? []).every(Boolean));
    const halves = at(d).length <= Math.ceil(at(d - 1).length / 2);
    if (!halves && !(twins && at(d).length === at(d - 1).length)) return undefined;
  }

  const links: TreeRead["links"] = {};
  const winners: TreeRead["winners"] = {};
  const thirds = new Set<string>();
  const sideIn = (m: Match, id: string) => m.sides.findIndex((s) => s.competitorId === id);
  const link = (from: Match, to: Match, type: "winner" | "loser") => {
    links[from.id] = { ...links[from.id], [type]: to.id };
  };
  const done = new Set<string>();
  for (const m of games) {
    if (done.has(m.id)) continue;
    const [p, q] = prev.get(m.id) ?? [];
    if (!p || !q) {
      // One side came through a match, the other was waiting: the winner of that match.
      for (const b of [p, q]) {
        if (!b) continue;
        link(b, m, "winner");
        const who = sidesOf(m).find((id) => sideIn(b, id) >= 0)!;
        winners[b.id] = sideIn(b, who);
      }
      continue;
    }
    // Two matches that feed two: one is played by their winners, the other by their losers.
    const twin = games.find((o) => {
      if (o === m || done.has(o.id)) return false;
      const [a, b] = prev.get(o.id) ?? [];
      return !!a && !!b && ((a === p && b === q) || (a === q && b === p));
    });
    const agree = (x: Match) =>
      sidesOf(x).reduce((n, id) => {
        const from = sideIn(p, id) >= 0 ? p : q;
        const w = from.status === "finished" ? wonBy(from) : undefined;
        return n + (w === undefined ? 0 : w === sideIn(from, id) ? 1 : -1);
      }, 0);
    const top = !twin || agree(m) >= agree(twin) ? m : twin;
    const bottom = twin ? (top === m ? twin : m) : undefined;
    // With nothing to tell the two apart, neither is called the match for third place.
    const told = !twin || agree(m) !== agree(twin);
    for (const from of [p, q]) {
      link(from, top, "winner");
      const who = sidesOf(top).find((id) => sideIn(from, id) >= 0)!;
      if (told) winners[from.id] = sideIn(from, who);
      if (bottom && told) link(from, bottom, "loser");
    }
    if (bottom && told) thirds.add(bottom.id);
    done.add(m.id);
    if (twin) done.add(twin.id);
  }

  // The trees: matches joined by their links.
  const root = new Map<string, string>(games.map((m) => [m.id, m.id]));
  const find = (id: string): string => {
    let r = id;
    while (root.get(r) !== r) r = root.get(r)!;
    root.set(id, r);
    return r;
  };
  for (const [from, next] of Object.entries(links))
    for (const to of [next.winner, next.loser]) if (to) root.set(find(from), find(to));
  const groups = new Map<string, Match[]>();
  for (const m of games) groups.set(find(m.id), [...(groups.get(find(m.id)) ?? []), m]);
  // Brackets that play for places: every first-round match has a twin round after it. Anything
  // else is one bracket, even while its later rounds are still to be paired.
  const places =
    thirds.size > 0 && [...groups.values()].every((g) => g.some((m) => thirds.has(m.id)));
  const sets = places && groups.size > 1 ? [...groups.values()] : [games];

  return sets.map((set) => {
    const main = set.filter((m) => !thirds.has(m.id));
    const depths = [...new Set(main.map((m) => depth.get(m.id)!))].sort((a, b) => a - b);
    const tops = depths.at(-1) ?? 1;
    const ends = main.filter((m) => depth.get(m.id) === tops).length === 1;
    const upper = depths.map((d, i): Round => {
      const ids = main.filter((m) => depth.get(m.id) === d).map((m) => m.id);
      const fromEnd = depths.length - 1 - i;
      const title =
        ends && depths.length > 1
          ? (ROUND_FROM_END[fromEnd] ?? `Round ${i + 1}`)
          : depths.length > 1
            ? `Round ${i + 1}`
            : name || "Matches";
      const short =
        ends && depths.length > 1 ? (SHORT_FROM_END[fromEnd] ?? `R${i + 1}`) : `R${i + 1}`;
      return { id: `depth-${d}`, name: title, short, matchIds: ids };
    });
    const third = set.find((m) => thirds.has(m.id))?.id;
    const own = new Set(set.map((m) => m.id));
    return {
      upper,
      lower: [],
      third,
      links: Object.fromEntries(Object.entries(links).filter(([id]) => own.has(id))),
      winners: Object.fromEntries(Object.entries(winners).filter(([id]) => own.has(id))),
    };
  });
}

/** Who a tree's match was won by: by the score, or by who played on. */
export function treeWinner(tree: TreeRead, m: Match): number | undefined {
  const told = tree.winners[m.id];
  if (told !== undefined && m.status === "finished") return told;
  return wonBy(m);
}

// ---------------------------------------------------------------------------------------------
// Swiss by record

/** How many matches each record has, for a field of `n` that halves at every record. */
function expected(n: number, wins: number, losses: number): Map<string, number> {
  const at = new Map<string, number>([["0-0", n]]);
  const out = new Map<string, number>();
  for (let round = 0; round < wins + losses - 1; round++) {
    for (let w = Math.min(round, wins - 1); w >= 0; w--) {
      const l = round - w;
      if (l < 0 || l >= losses) continue;
      const here = at.get(`${w}-${l}`) ?? 0;
      const games = Math.floor(here / 2);
      out.set(`${w}-${l}`, games);
      at.set(`${w + 1}-${l}`, (at.get(`${w + 1}-${l}`) ?? 0) + games);
      at.set(`${w}-${l + 1}`, (at.get(`${w}-${l + 1}`) ?? 0) + games);
    }
  }
  return out;
}
const total = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);

/** How many of a field of `n` end with the wins to go through. */
function sends(n: number, wins: number, losses: number): number {
  let at = new Map<string, number>([["0-0", n]]);
  let through = 0;
  for (let round = 0; round < wins + losses - 1; round++) {
    const next = new Map<string, number>();
    for (const [key, here] of at) {
      const [w, l] = key.split("-").map(Number) as [number, number];
      const half = Math.floor(here / 2);
      if (w + 1 >= wins) through += half;
      else next.set(`${w + 1}-${l}`, (next.get(`${w + 1}-${l}`) ?? 0) + half);
      if (l + 1 < losses) next.set(`${w}-${l + 1}`, (next.get(`${w}-${l + 1}`) ?? 0) + half);
    }
    at = next;
  }
  return through;
}

interface Walk {
  /** The record both sides had when each match was drawn, by match id. */
  at: Map<string, { wins: number; losses: number; level: boolean }>;
  lines: Map<string, RecordLine>;
  level: number;
  counted: number;
}

/** The matches in the order they were played, each with the records its sides brought to it. */
function walk(matches: Match[], field: string[]): Walk {
  const lines = new Map<string, RecordLine>(
    field.map((id) => [id, { competitorId: id, wins: 0, losses: 0, path: [] }]),
  );
  const at: Walk["at"] = new Map();
  let level = 0;
  let counted = 0;
  for (const m of matches.filter(paired).sort(byTime)) {
    const [a, b] = sidesOf(m).map((id) => lines.get(id)!);
    if (!a || !b) continue;
    const same = a.wins === b.wins && a.losses === b.losses;
    at.set(m.id, { wins: a.wins, losses: a.losses, level: same });
    counted++;
    if (same) level++;
    const w = m.status === "finished" ? wonBy(m) : undefined;
    if (w === undefined) continue;
    const [won, lost] = w === 0 ? [a, b] : [b, a];
    won.wins++;
    lost.losses++;
    won.path.push({ won: true, other: lost.competitorId, matchId: m.id });
    lost.path.push({ won: false, other: won.competitorId, matchId: m.id });
  }
  return { at, lines, level, counted };
}

const SWISS_RULES: [number, number][] = [
  [3, 3],
  [2, 2],
  [3, 2],
  [2, 3],
  [4, 4],
  [4, 3],
  [3, 4],
  [5, 5],
];

function recordsOf(unit: Unit, like?: RecordsRead): RecordsRead | undefined {
  const { matches, stage, field } = unit;
  const seen = walk(matches, field);
  const open = matches.filter((m) => !paired(m)).sort(byTime);
  const said = stage.rules?.winsToAdvance && stage.rules.lossesToExit;
  const n = field.length || (like ? like.lines.length : 0);
  if (!n) return undefined;
  let wins = stage.rules?.winsToAdvance ?? 0;
  let losses = stage.rules?.lossesToExit ?? 0;
  if (!said) {
    const fit = SWISS_RULES.find(([w, l]) => total(expected(n, w, l)) === unit.listed);
    const lines = [...seen.lines.values()];
    const over = matches.length > 0 && matches.every((m) => m.status === "finished");
    if (fit) [wins, losses] = fit;
    else if (like) [wins, losses] = [like.wins, like.losses];
    else if (over) {
      wins = Math.max(...lines.map((l) => l.wins));
      losses = Math.max(...lines.map((l) => l.losses));
      // Everyone stopped at the most wins or the most losses, or it was not this kind of stage.
      if (!lines.every((l) => l.wins === wins || l.losses === losses)) return undefined;
    } else return undefined;
  }
  const plan = expected(n, wins, losses);
  // Matches not yet drawn fall to the rounds in the order they are due.
  const due = [...open];
  const columns: RecordsColumn[] = [];
  const lines = [...seen.lines.values()];
  for (let round = 1; round <= wins + losses; round++) {
    const buckets: Bucket[] = [];
    let at: string | undefined;
    for (let w = Math.min(round - 1, wins - 1); w >= 0; w--) {
      const l = round - 1 - w;
      if (l >= losses) continue;
      const ids = matches
        .filter((m) => {
          const r = seen.at.get(m.id);
          return r && r.wins === w && r.losses === l;
        })
        .sort(byTime);
      const want = plan.get(`${w}-${l}`) ?? 0;
      const missing = Math.max(0, want - ids.length);
      for (const m of [...ids, ...due.splice(0, missing)])
        if (!at || m.scheduledAt < at) at = m.scheduledAt;
      const up = w === wins - 1;
      const down = l === losses - 1;
      const drawn = new Set(ids.flatMap(sidesOf));
      buckets.push({
        wins: w,
        losses: l,
        matchIds: ids.map((m) => m.id),
        open: missing,
        waiting: lines
          .filter((x) => x.wins === w && x.losses === l && !drawn.has(x.competitorId))
          .map((x) => x.competitorId),
        says: up && down ? "both" : up ? "through" : down ? "out" : "",
      });
    }
    const finished = (l: RecordLine) => l.wins + l.losses === round - 1;
    columns.push({
      round,
      at,
      through: lines.filter((l) => l.wins === wins && finished(l)).map((l) => l.competitorId),
      out: lines.filter((l) => l.losses === losses && finished(l)).map((l) => l.competitorId),
      buckets,
    });
  }
  return { wins, losses, columns, lines };
}

/** Whether the matches on hand are those of a Swiss by record. */
function looksSwiss(unit: Unit): boolean {
  const seen = walk(unit.matches, unit.field);
  const open = unit.matches.some((m) => !paired(m));
  if (seen.counted < 4) return false;
  if (seen.level < 0.9 * seen.counted) return false;
  // Nobody plays on with the wins to go through or the losses to go out, and not everyone
  // plays as many matches: that is what tells it from a league.
  const lines = [...seen.lines.values()];
  const played = lines.map((l) => l.wins + l.losses);
  const over = unit.matches.every((m) => m.status === "finished");
  if (over) return Math.min(...played) < Math.max(...played);
  // Under way: later matches wait for the results before they are drawn.
  return open;
}

/**
 * The rounds of a Swiss counted in wins, where nobody goes through or out early: everyone plays
 * as many matches, far fewer than a round robin would take, and nearly every match is between
 * two of the same record (DreamLeague's group stage: 24 teams, six rounds). Undefined otherwise.
 */
function swissRounds(unit: Unit): number | undefined {
  if (!unit.matches.length || !unit.matches.every(paired)) return undefined;
  const seen = walk(unit.matches, unit.field);
  const played = new Map<string, number>();
  for (const id of unit.matches.flatMap(sidesOf)) played.set(id, (played.get(id) ?? 0) + 1);
  const counts = new Set(played.values());
  const rounds = [...counts][0] ?? 0;
  if (counts.size !== 1 || played.size !== unit.field.length || rounds < 3) return undefined;
  if (rounds >= unit.field.length - 1) return undefined;
  return seen.level >= 0.85 * seen.counted ? rounds : undefined;
}

// ---------------------------------------------------------------------------------------------
// Standings

function tableOf(matches: Match[], field: string[], team: boolean): TableRow[] {
  const rows = new Map<string, TableRow>(
    field.map((id) => [
      id,
      {
        competitorId: id,
        rank: 0,
        played: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        points: 0,
        gamesFor: 0,
        gamesAgainst: 0,
        results: [],
      },
    ]),
  );
  for (const m of matches.filter(paired).sort(byTime)) {
    const [a, b] = sidesOf(m).map((id) => rows.get(id)!);
    if (!a || !b) continue;
    if (m.status !== "finished" || m.veiled) {
      const result =
        m.veiled && m.status === "finished" ? "hidden" : m.status === "live" ? "live" : "next";
      a.results.push({ matchId: m.id, opponent: b.competitorId, result });
      b.results.push({ matchId: m.id, opponent: a.competitorId, result });
      continue;
    }
    const [sa = 0, sb = 0] = seriesScore(m);
    for (const [row, other, mine, theirs] of [
      [a, b, sa, sb],
      [b, a, sb, sa],
    ] as const) {
      row.played++;
      row.gamesFor += mine;
      row.gamesAgainst += theirs;
      const result = mine > theirs ? "W" : mine < theirs ? "L" : "D";
      if (result === "W") row.wins++;
      else if (result === "L") row.losses++;
      else row.draws++;
      // A single game counts what it gave; a match of several counts as won, drawn or lost.
      const points = team
        ? result === "W"
          ? 1
          : 0
        : m.bestOf === 1 || m.games.some((g) => g.points)
          ? mine
          : result === "W"
            ? 1
            : result === "D"
              ? 0.5
              : 0;
      row.points += points;
      row.results.push({ matchId: m.id, opponent: other.competitorId, result, points });
    }
  }
  const list = [...rows.values()];
  const diff = (r: TableRow) => r.gamesFor - r.gamesAgainst;
  // Level rows are told apart by what the matches between them say least about: for teams the
  // games won and lost; for players nothing more, and they share a place.
  const net = (r: TableRow) => (team ? r.wins - r.losses : r.points);
  const order = (x: TableRow, y: TableRow) =>
    net(y) - net(x) || (team ? y.wins - x.wins || diff(y) - diff(x) : 0);
  list.sort((x, y) => order(x, y) || y.wins - x.wins);
  list.forEach((r, i) => {
    const above = list[i - 1];
    r.rank = above && order(above, r) === 0 ? above.rank : i + 1;
  });
  return list;
}

/**
 * The rows of a table with the organiser's points, games played and places put in, in the
 * organiser's order. Only where the table is the organiser's whole field: a group of a larger
 * event is not ranked by the event's table.
 */
function officialRows(
  rows: TableRow[],
  standings: OfficialStanding[] | undefined,
  over: boolean,
): TableRow[] | undefined {
  if (!standings?.length) return undefined;
  const line = new Map(standings.map((s) => [s.competitorId, s]));
  if (!rows.every((r) => line.has(r.competitorId))) return undefined;
  // The table is read less often than the games: what was won since it was read counts on.
  let behind = false;
  const out = rows.map((r) => {
    const s = line.get(r.competitorId)!;
    const since = r.results
      .filter((x) => x.result === "W" || x.result === "D" || x.result === "L")
      .slice(s.played);
    if (since.length) behind = true;
    const points = since.reduce((sum, x) => sum + (x.points ?? 0), s.score);
    return { ...r, points, played: Math.max(s.played, r.played), rank: s.rank ?? 0 };
  });
  // Its places are of the round it was read after.
  if (behind) for (const r of out) r.rank = 0;
  out.sort((x, y) => (x.rank || Infinity) - (y.rank || Infinity) || y.points - x.points);
  // A source that gives no places yet: level on points share one.
  out.forEach((r, i) => {
    const above = out[i - 1];
    // While rounds are still to be played nothing has been decided on a tie-break either.
    if (r.rank && (over || above?.points !== r.points)) return;
    r.rank = above && above.points === r.points ? above.rank : i + 1;
  });
  return out;
}

/** Groups in which everyone meets everyone: the connected parts of who plays whom. */
function groupsOf(
  matches: Match[],
  field: string[],
): { field: string[]; times: number }[] | undefined {
  const games = matches.filter(paired);
  if (!games.length) return undefined;
  const root = new Map(field.map((id) => [id, id]));
  const find = (id: string): string => {
    let r = id;
    while (root.get(r) !== r) r = root.get(r)!;
    root.set(id, r);
    return r;
  };
  const met = new Map<string, number>();
  for (const m of games) {
    const [a, b] = sidesOf(m) as [string, string];
    root.set(find(a), find(b));
    const key = [a, b].sort().join("|");
    met.set(key, (met.get(key) ?? 0) + 1);
  }
  const groups = new Map<string, string[]>();
  for (const id of field) groups.set(find(id), [...(groups.get(find(id)) ?? []), id]);
  const out: { field: string[]; times: number }[] = [];
  for (const ids of groups.values()) {
    if (ids.length < 3) return undefined;
    const counts: number[] = [];
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++)
        counts.push(met.get([ids[i]!, ids[j]!].sort().join("|")) ?? 0);
    const times = counts[0] ?? 0;
    if (!times || counts.some((c) => c !== times)) return undefined;
    out.push({ field: ids, times });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// One pool

/** How long after its last day a stage still counts as being played, for games late to end. */
const LATE = 2 * DAY;
const HALF_DAY = 43_200_000;

function stateOf(matches: Match[], stage: Stage, now: number): Pool["state"] {
  // Days after its last day a stage is over, whatever its source last said of a game: one still
  // "being played" or "to come" then is one whose end the source never told.
  // After its last day, a game still "to come" is one that was never played.
  const end = Date.parse(`${stage.end}T23:59:59Z`);
  // Unless its source moved a game past the stage's last day: the stage then goes on with it.
  const moved = matches.some((m) => Date.parse(m.scheduledAt) > end);
  if (matches.length && !moved && now > end + LATE) return "done";
  if (matches.some((m) => m.status === "live")) return "now";
  // Half a day after it, a game late to begin would have begun.
  if (
    matches.length &&
    now > end + HALF_DAY &&
    !matches.some((m) => Date.parse(m.scheduledAt) > now)
  )
    return "done";
  // Rounds that are listed with nothing in them yet are still to be played.
  const more =
    stage.rounds.some((r) => !r.matchIds.length) && now <= Date.parse(`${stage.end}T23:59:59Z`);
  if (matches.length && matches.every((m) => m.status === "finished")) return more ? "now" : "done";
  if (matches.some((m) => m.status === "finished")) return "now";
  if (!matches.length && now > Date.parse(`${stage.end}T23:59:59Z`)) return "done";
  return now >= Date.parse(`${stage.start}T00:00:00Z`) && matches.length ? "now" : "later";
}

function basePool(unit: Unit, now: number): Pool {
  return {
    key: `${unit.tournament.id}/${unit.stage.id}`,
    tournament: unit.tournament,
    stage: unit.stage,
    name: unit.name,
    shape: "list",
    matches: unit.matches,
    field: unit.field,
    size: unit.field.length,
    trees: [],
    state: stateOf(unit.matches, unit.stage, now),
    fates: {},
    kind: "Rounds",
    how: unit.stage.rounds.length > 1 ? `${unit.stage.rounds.length} rounds` : "",
    partial: unit.matches.length < unit.listed * 0.95,
  };
}

function asTree(pool: Pool, trees: TreeRead[], team: boolean): Pool {
  const double = trees.some((t) => t.lower.length);
  const first = trees.reduce((n, t) => n + (t.upper[0]?.matchIds.length ?? 0), 0);
  const size = pool.field.length || first * 2;
  const who = team ? "teams" : "players";
  // A group of four played as a bracket, five matches: two go on, two go out. With a grand
  // final it is a bracket like any other.
  const small =
    double && size <= 4 && trees.every((t) => roundsOf(t).flatMap((r) => r.matchIds).length <= 5);
  return {
    ...pool,
    shape: "tree",
    trees,
    size,
    kind: trees.length > 1 ? "Brackets" : small ? "Group" : "Bracket",
    how:
      trees.length > 1
        ? `${trees.length} brackets of ${count(Math.round(size / trees.length))}`
        : double
          ? trees[0]?.mid
            ? "triple elimination, out after three defeats"
            : "double elimination"
          : trees[0]?.upper.length === 1 && first > 1
            ? `${first} matches, the winners go on`
            : size
              ? `${size} ${who}, single elimination`
              : "single elimination",
  };
}

/** The days from the first of some matches to the last. */
function spanOf(matches: Match[]): number {
  const at = matches.map((m) => Date.parse(m.scheduledAt));
  return at.length ? (Math.max(...at) - Math.min(...at)) / DAY : 0;
}

function asTable(
  pool: Pool,
  kind: TableRead["kind"],
  times: number,
  team: boolean,
  field = pool.field,
): Pool {
  const matches = pool.matches.filter((m) => sidesOf(m).every((id) => field.includes(id)));
  const counted = tableOf(matches, field, team);
  // Where the organiser publishes a table, its points and places are the ones that stand: it
  // decides what a game is worth and how level players are told apart.
  const official = !team
    ? officialRows(counted, pool.tournament.standings, pool.state === "done")
    : undefined;
  const rows = official ?? counted;
  const rounds = Math.max(
    ...rows.map((r) => r.results.length),
    // A play-off the source keeps ready for a tie is no round until it is needed.
    kind === "round-robin"
      ? (field.length - 1) * times
      : pool.stage.rounds.filter((r) => r.matchIds.length || !/play.?off|tie.?break/i.test(r.name))
          .length,
  );
  const who = team ? "teams" : "players";
  return {
    ...pool,
    shape: "table",
    matches,
    field,
    size: field.length,
    table: { kind, times, by: team ? "wins" : "points", rows, rounds, official: !!official },
    kind:
      kind === "round-robin"
        ? "Round robin"
        : kind === "swiss"
          ? "Swiss"
          : // A Swiss is told by its results where the source does not say it is one: with them
            // kept back a few days of rounds are no more than that.
            matches.some((m) => m.veiled) && spanOf(matches) < 14
            ? "Rounds"
            : "League",
    how:
      kind === "round-robin"
        ? `${field.length} ${who}, everyone plays everyone${times === 2 ? " twice" : times > 2 ? ` ${count(times)} times` : ""}`
        : kind === "swiss"
          ? `${field.length} ${who}, ${pool.stage.rounds.length} rounds`
          : `${field.length} ${who}`,
  };
}

/**
 * Groups whose results count on from an earlier stage, as one table: the LCK's Rounds 3–4 are
 * played in two groups, but every team keeps its record of Rounds 1–2 and all ten are placed in
 * one order. The records are of both stages; the results shown are the groups' own.
 */
function carriedOn(pools: Pool[], units: Unit[], from: Unit[], team: boolean): Pool {
  const first = pools[0]!;
  const field = [...new Set(pools.flatMap((p) => p.field))];
  const own = pools.flatMap((p) => p.matches).sort(byTime);
  const earlier = from.flatMap((u) => u.matches);
  const results = new Map(tableOf(own, field, team).map((r) => [r.competitorId, r.results]));
  const rows = tableOf([...earlier, ...own], field, team).map((r) => ({
    ...r,
    results: results.get(r.competitorId) ?? [],
  }));
  // Groups of one long round each are one long round.
  const all = pools.flatMap((p) => p.stage.rounds);
  const rounds =
    all.length === pools.length ? [{ ...all[0]!, matchIds: own.map((m) => m.id) }] : all;
  const groups = pools.length > 1 ? `, in ${count(pools.length)} groups` : "";
  const name = commonName(units.map((u) => u.name)) || first.name;
  // "Round 3-4 Rise Group" beside "Round 3-4 Legend Group": what is left of each is its group.
  const called = (p: Pool) =>
    p.stage.name
      .slice(p.stage.name.startsWith(name) ? name.length : 0)
      .replace(/\bgroup\b/i, "")
      .trim();
  return {
    ...first,
    key: pools.map((p) => p.key).join(","),
    name,
    stage: { ...first.stage, rounds },
    matches: own,
    field,
    size: field.length,
    table: {
      kind: "league",
      times: 1,
      by: team ? "wins" : "points",
      rows,
      rounds: Math.max(...rows.map((r) => r.results.length)),
      ...(pools.length > 1 && pools.every(called)
        ? {
            groups: Object.fromEntries(pools.flatMap((p) => p.field.map((id) => [id, called(p)]))),
          }
        : {}),
    },
    kind: "League",
    how: `${field.length} ${team ? "teams" : "players"}${groups}, with the results of ${from[0]!.name}`,
  };
}

/**
 * One stage read into the shape it is played in; several pools where it is really groups.
 * `last`: the stage is the last step of its competition, alone in it.
 */
function readUnit(unit: Unit, team: boolean, now: number, like?: Pool, last = false): Pool[] {
  const pool = basePool(unit, now);
  const { stage, matches } = unit;
  const who = team ? "teams" : "players";
  if (stage.format === "cup" || matches.some((m) => m.sides.length > 2)) {
    const through = stage.rules?.advancePerMatch ?? 1;
    const race = stage.rules?.race;
    const field = Math.max(0, ...matches.map((m) => m.sides.length));
    // The competition's last step, one match: whoever wins it wins the event, and nobody goes
    // on. Not the last stage of one part of several: the part after it decides.
    const final = matches.length === 1 && last;
    return [
      {
        ...pool,
        shape: "heats",
        kind: race === "time-attack" ? "Time attack" : race === "knockout" ? "Knockout" : "Heats",
        how:
          race === "time-attack"
            ? `the ${count(through)} fastest go through`
            : race === "knockout"
              ? `${count(field)} ${who}, the slowest out after each round`
              : final
                ? `${count(field)} ${who}, the winner takes the event`
                : through === 1
                  ? "the winner of each match goes through"
                  : `the top ${count(through)} of each match go through`,
      },
    ];
  }
  const swiss = (records: RecordsRead): Pool => ({
    ...pool,
    shape: "records",
    records,
    size: records.lines.length,
    kind: "Swiss",
    how: `${records.lines.length} ${who}, ${count(records.wins)} wins go through, ${count(records.losses)} losses go out`,
  });
  if (stage.format === "swiss") {
    const records = recordsOf({
      ...unit,
      field: unit.field.length ? unit.field : unit.tournament.participantIds,
    });
    if (records) return [swiss(records)];
  }
  const linked = matches.some((m) => m.next);
  if (linked || stage.format === "single-elim" || stage.format === "double-elim") {
    return [asTree(pool, [treeFromLinks(stage, matches)], team)];
  }
  if (!matches.some(paired)) {
    // Nothing drawn yet: a stage named like the one before it, with as many matches, is
    // played the same way.
    if (like?.records && unit.listed === like.matches.length) {
      const records = recordsOf(unit, like.records);
      if (records) return [{ ...swiss(records), size: like.size }];
    }
    return [pool];
  }
  if (matches.length === 1 && paired(matches[0]!)) {
    const games = Math.max(matches[0]!.bestOf, matches[0]!.games.length);
    return [
      {
        ...pool,
        shape: "duel",
        kind: "Match",
        how: games > 1 ? `a match of ${games} ${team ? "games" : "games"}` : "one game",
      },
    ];
  }
  // A chess event played by teams is known here only by its boards: who sat at them is not
  // who was competing, so nothing is counted from them.
  // Its teams' table, most of its boards' teams, or its name say so; never one that says
  // "individual" (club tags on the boards of a national championship make no team match).
  const named = `${stage.explainer} ${unit.tournament.name}`;
  const boards =
    !team &&
    !/\bindividual\b/i.test(named) &&
    (!!unit.tournament.teams?.length ||
      matches.filter((m) => m.teams?.length).length * 2 > matches.length ||
      TEAM_WORD.test(named));
  if (boards) pool.opaque = true;
  // Matches of several games each, with nothing to link them: a knockout, if they read as one.
  const series = stage.id === "matches" || (team && stage.format === "rounds");
  const everyoneOnce =
    matches.every(paired) && new Set(matches.flatMap(sidesOf)).size === matches.length * 2;
  if (!pool.partial && !boards && (stage.id === "matches" || everyoneOnce)) {
    const trees = series ? treesFromPairings(matches, unit.name) : undefined;
    if (trees) return [asTree(pool, trees, team)];
  }
  if (pool.partial) return [pool];
  const groups = groupsOf(matches, unit.field);
  if (groups && (team || stage.format === "round-robin" || groups.length > 1)) {
    return groups.map((g, i) => ({
      ...asTable(pool, "round-robin", g.times, team, g.field),
      key: groups.length > 1 ? `${pool.key}#${i}` : pool.key,
      name: groups.length > 1 ? "" : pool.name,
    }));
  }
  if (team) {
    if (looksSwiss(unit)) {
      const records = recordsOf(unit, like?.records);
      if (records) return [swiss(records)];
    }
    const rounds = swissRounds(unit);
    if (rounds)
      return [
        {
          ...asTable(pool, "swiss", 1, team),
          how: `${unit.field.length} ${who}, ${rounds} rounds`,
        },
      ];
    return [asTable(pool, "league", 1, team)];
  }
  // Players, a game a round. A round robin has a round fewer than players (or twice that);
  // with more players than that it is a Swiss, whatever its description says.
  const n = unit.field.length;
  const rounds = stage.rounds.length;
  if (boards) return [pool];
  const every = [n - 1, n, 2 * (n - 1), 2 * n].includes(rounds);
  // Every round up to the latest one played has to be on hand, or the points are not the points.
  const played = stage.rounds.map((r) => r.matchIds.length > 0);
  const whole = played.lastIndexOf(true) === played.filter(Boolean).length - 1;
  // With rounds missing the points are not the points, unless the organiser's table gives them.
  if (!whole && !unit.tournament.standings?.length) return [pool];
  if (stage.format === "round-robin" && every)
    return [asTable(pool, "round-robin", rounds >= 2 * (n - 1) ? 2 : 1, team)];
  if (matches.every((m) => m.bestOf === 1) && rounds > 1) return [asTable(pool, "swiss", 1, team)];
  return [pool];
}

// ---------------------------------------------------------------------------------------------
// The whole event

/** The round a competitor comes into a pool at, where it is a bracket and not its first round. */
function entry(pool: Pool, id: string): string | undefined {
  if (pool.shape !== "tree") return undefined;
  const first = pool.matches.find((m) => sidesOf(m).includes(id));
  for (const tree of pool.trees)
    for (const round of roundsOf(tree))
      if (first && round.matchIds.includes(first.id)) return round.name;
  return undefined;
}

/** Where in the next step a competitor goes: the bracket or the round it comes in at, or the step. */
function whereIn(next: Step, id: string): string {
  for (const pool of next.pools) {
    if (!pool.field.includes(id)) continue;
    if (pool.trees.length > 1) {
      const mine = new Set(pool.matches.filter((m) => sidesOf(m).includes(id)).map((m) => m.id));
      const tree = pool.trees.find((t) =>
        roundsOf(t).some((r) => r.matchIds.some((mid) => mine.has(mid))),
      );
      if (tree?.title) return tree.title;
    }
    const at = entry(pool, id);
    const all = new Set(pool.field.map((other) => entry(pool, other)));
    if (at && all.size > 1) return at;
  }
  return next.name;
}

const PLACES = ["2nd", "3rd–4th", "5th–8th", "9th–16th", "17th–32nd"];

/** What the matches of a pool alone say about each competitor in it. */
function within(pool: Pool, last: boolean): Record<string, Fate> {
  const fates: Record<string, Fate> = {};
  for (const id of pool.field) fates[id] = { state: "in" };
  if (pool.records) {
    const { wins, losses } = pool.records;
    for (const line of pool.records.lines) {
      if (line.wins >= wins) fates[line.competitorId] = { state: "through" };
      else if (line.losses >= losses) fates[line.competitorId] = { state: "out" };
    }
  }
  // Brackets side by side play for places one after the other: the second for fifth and on.
  let base = 0;
  for (const tree of pool.trees) {
    const byId = new Map(pool.matches.map((m) => [m.id, m]));
    const lower = new Set([...(tree.mid ?? []), ...tree.lower].flatMap((r) => r.matchIds));
    const own = new Set(roundsOf(tree).flatMap((r) => r.matchIds));
    if (tree.third) own.add(tree.third);
    const before = base;
    base += new Set(pool.matches.filter((m) => own.has(m.id)).flatMap(sidesOf)).size;
    const single = !tree.lower.length;
    const lowerEnd = tree.lower.at(-1)?.matchIds.at(-1);
    const joins = !lowerEnd || !!tree.links[lowerEnd]?.winner;
    const ends = tree.upper.at(-1)?.matchIds.length === 1 && tree.upper.length > 1 && joins;
    tree.upper.forEach((round, column) => {
      const fromEnd = tree.upper.length - 1 - column;
      for (const mid of round.matchIds) {
        const m = byId.get(mid);
        const w = m && m.status === "finished" ? treeWinner(tree, m) : undefined;
        if (!m || w === undefined) continue;
        const [won, lost] = [m.sides[w]?.competitorId, m.sides[1 - w]?.competitorId];
        const next = tree.links[mid];
        if (won && !next?.winner && (fromEnd === 0 || single))
          fates[won] =
            last && ends
              ? { state: before ? "out" : "won", place: ordinal(before + 1) }
              : { state: "through" };
        if (lost && !next?.loser && single)
          fates[lost] = {
            state: "out",
            place:
              last && ends
                ? fromEnd === 0
                  ? ordinal(before + 2)
                  : before
                    ? undefined
                    : PLACES[fromEnd]
                : undefined,
          };
        // A final lost is second place, in a bracket of any kind.
        if (lost && !next?.loser && !single && fromEnd === 0 && last)
          fates[lost] = { state: "out", place: "2nd" };
      }
    });
    // Out of the lower bracket goes a place a round, from the third up: its final's loser is
    // third, the two of the round before fourth and fifth or, as they never meet, both.
    const placeOf = new Map<string, string>();
    if (last && ends && !single) {
      let next = before + 3;
      for (const round of [...tree.lower].reverse()) {
        const gone = round.matchIds.filter((id) => !tree.links[id]?.loser);
        const to = next + gone.length - 1;
        const place = to > next ? `${ordinal(next)}–${ordinal(to)}` : ordinal(next);
        for (const id of gone) placeOf.set(id, place);
        next += gone.length;
      }
      // Only where they add up to everyone in it: a team out some other way has a place too.
      if (next !== base + 1) placeOf.clear();
    }
    for (const mid of lower) {
      const m = byId.get(mid);
      const w = m && m.status === "finished" ? treeWinner(tree, m) : undefined;
      if (!m || w === undefined) continue;
      const [won, lost] = [m.sides[w]?.competitorId, m.sides[1 - w]?.competitorId];
      if (lost && !tree.links[mid]?.loser) fates[lost] = { state: "out", place: placeOf.get(mid) };
      // The lower bracket's last match, leading nowhere: its winner is through as well.
      if (won && mid === lowerEnd && !joins) fates[won] = { state: "through" };
    }
    const third = tree.third ? byId.get(tree.third) : undefined;
    const w = third && third.status === "finished" ? treeWinner(tree, third) : undefined;
    if (third && w !== undefined && last) {
      const [won, lost] = [third.sides[w]?.competitorId, third.sides[1 - w]?.competitorId];
      if (won) fates[won] = { state: "out", place: ordinal(before + 3) };
      if (lost) fates[lost] = { state: "out", place: ordinal(before + 4) };
    }
  }
  if (pool.shape === "duel") {
    const m = pool.matches[0]!;
    const w = m.status === "finished" ? wonBy(m) : undefined;
    if (w !== undefined) {
      const [won, lost] = [m.sides[w]?.competitorId, m.sides[1 - w]?.competitorId];
      if (won) fates[won] = last ? { state: "won", place: "1st" } : { state: "through" };
      if (lost) fates[lost] = { state: "out" };
    }
  }
  // Heats that are over, in the order they finished: the first few of each go on. A field that
  // races alone as the event's last step (a Trackmania knockout) gives every place.
  if (pool.shape === "heats") {
    const through = pool.stage.rules?.advancePerMatch ?? 1;
    const alone = pool.matches.length === 1;
    for (const m of pool.matches) {
      if (m.status !== "finished" || !m.ranking?.length) continue;
      // The places known: where the source stopped before the last were placed, those it did
      // place keep their own places, and who won is said only when it is known.
      const placed = fieldPlaces(m);
      const won = winnerOf(m);
      if (typeof won === "number" && !placed.some((p) => p.index === won))
        placed.unshift({ index: won, place: 1 });
      for (const { index, place } of placed) {
        const id = m.sides[index]?.competitorId;
        if (!id) continue;
        if (last && alone)
          fates[id] =
            place === 1 ? { state: "won", place: "1st" } : { state: "out", place: ordinal(place) };
        else if (!last) fates[id] = place <= through ? { state: "through" } : { state: "out" };
      }
    }
  }
  if (pool.table && last && pool.state === "done" && pool.table.kind !== "league") {
    const top = pool.table.rows.filter((r) => r.rank === 1);
    if (top.length === 1) fates[top[0]!.competitorId] = { state: "won", place: "1st" };
  }
  return fates;
}

/** Whether a step's places are all taken, so that whoever is not in it did not get there. */
function filled(pools: Pool[]): boolean {
  if (!pools.some((p) => p.field.length)) return false;
  return pools.every((p) => {
    if (!p.matches.length) return false;
    if (p.shape === "tree") {
      const first = p.trees
        .flatMap((t) => [t.upper[0], t.lower[0]])
        .flatMap((r) => r?.matchIds ?? []);
      const byId = new Map(p.matches.map((m) => [m.id, m]));
      // Places that wait for a winner of this very stage are not places still to be given.
      const fed = new Set(
        p.trees.flatMap((t) => Object.values(t.links).flatMap((l) => [l.winner, l.loser])),
      );
      return (
        p.matches.every((m) => paired(m) || fed.has(m.id)) &&
        first.every((id) => paired(byId.get(id)!))
      );
    }
    if (p.records) return p.records.columns[0]?.buckets[0]?.open === 0;
    return p.matches.some(paired);
  });
}

/**
 * An event read whole: its competitions, the steps of the one asked for, and what became of
 * everyone in each. `now` in milliseconds.
 */
export function readEvent(
  atlas: Atlas,
  tournamentId: string,
  now: number,
  /** The stages whose results count on in another's table, by that other's id (`carriedInto`). */
  carried?: ReadonlyMap<string, readonly string[]>,
): EventRead | undefined {
  const asked = atlas.tournament(tournamentId);
  if (!asked) return undefined;
  const team = atlas.discipline(asked.discipline).competitor === "team";
  // In chess the series is the event itself, which its source keeps in parts. In a team game it
  // is the league: "VCT EMEA Kickoff 2027" is no part of one event with last year's Champions.
  const family =
    asked.series && !team
      ? atlas.world.tournaments.filter(
          (t) => t.series === asked.series && t.discipline === asked.discipline,
        )
      : [asked];
  const units = withoutCopies(
    family.flatMap((t) => t.stages.map((s) => unitOf(atlas, t, s, family.length === 1))),
  );
  const sections = chain(units);
  const holds = (steps: Unit[][], id: string) =>
    steps.some((step) => step.some((u) => u.tournament.id === id));
  // A part left out as a copy of its sisters is shown as the step its sisters are in.
  const mine =
    sections.find((steps) => holds(steps, asked.id)) ??
    sections.find((steps) =>
      steps.some((step) => step.some((u) => overlap(u, { stage: asked.stages[0]! } as Unit))),
    ) ??
    sections[0];
  if (!mine) return undefined;

  // Read every step; two steps of one round each, the second played by the first's field, are
  // one knockout that its source keeps in two parts.
  let readSteps: { units: Unit[]; pools: Pool[] }[] = [];
  for (const [i, step] of mine.entries()) {
    const like = readSteps.at(-1)?.pools[0];
    const last = i === mine.length - 1 && step.length === 1;
    readSteps.push({ units: step, pools: step.flatMap((u) => readUnit(u, team, now, like, last)) });
  }
  const merged: typeof readSteps = [];
  for (const step of readSteps) {
    const before = merged.at(-1);
    const [a, b] = [before?.pools[0], step.pools[0]];
    const one = (p?: Pool) => !!p && p.shape === "tree" && p.stage.id === "matches";
    const open = (p: Pool) =>
      p.trees.length > 0 &&
      p.trees.every((t) => (t.upper.at(-1)?.matchIds.length ?? 0) > 1 || t.upper.length === 1);
    if (
      before &&
      a &&
      b &&
      before.pools.length === 1 &&
      step.pools.length === 1 &&
      one(a) &&
      one(b) &&
      open(a) &&
      b.field.length > 0 &&
      shared(b.field, new Set(a.field)) === b.field.length
    ) {
      const both: Unit = {
        ...before.units[0]!,
        name: "Knockout",
        matches: [...a.matches, ...b.matches].sort(byTime),
        listed: a.matches.length + b.matches.length,
        field: a.field,
      };
      const trees = treesFromPairings(both.matches, both.name);
      if (trees) {
        const pool = asTree({ ...basePool(both, now), key: `${a.key}+${b.key}` }, trees, team);
        merged[merged.length - 1] = { units: [...before.units, ...step.units], pools: [pool] };
        continue;
      }
    }
    merged.push(step);
  }
  readSteps = merged;
  for (const step of readSteps) {
    const from = new Set(step.units.flatMap((u) => carried?.get(u.stage.id) ?? []));
    const before = mine.flat().filter((u) => from.has(u.stage.id) && u.matches.length);
    if (before.length && step.pools.every((p) => p.table))
      step.pools = [carriedOn(step.pools, step.units, before, team)];
  }

  // Brackets that play for places are named for where their players stood in the groups before.
  readSteps.forEach((step, i) => {
    const before = readSteps[i - 1];
    const pool = step.pools[0];
    if (!before || step.pools.length !== 1 || !pool || pool.trees.length < 2) return;
    const tables = before.pools.filter((p) => p.table);
    if (tables.length < 2) return;
    const rankOf = new Map<string, number>();
    for (const p of tables) for (const r of p.table!.rows) rankOf.set(r.competitorId, r.rank);
    const members = (tree: TreeRead) => {
      const ids = new Set([...tree.upper.flatMap((r) => r.matchIds), tree.third ?? ""]);
      return [...new Set(pool.matches.filter((m) => ids.has(m.id)).flatMap(sidesOf))];
    };
    const mean = (tree: TreeRead) => {
      const ranks = members(tree).map((id) => rankOf.get(id) ?? 99);
      return ranks.reduce((a, b) => a + b, 0) / Math.max(1, ranks.length);
    };
    pool.trees.sort((x, y) => mean(x) - mean(y));
    let place = 1;
    for (const tree of pool.trees) {
      const n = members(tree).length;
      tree.title = n > 1 ? `Places ${place} to ${place + n - 1}` : "";
      place += n;
    }
  });

  const steps: Step[] = readSteps.map(({ units: us, pools }, i) => {
    const names = [...new Set(us.map((u) => u.name))];
    // "Group A" and "Group B" together are "Groups"; "Group Stage: A" and its sisters "Group Stage".
    const name =
      us.length === 1 || pools.length === 1
        ? pools[0]?.name || names[0] || ""
        : names.every((n) => /^(group|pool)\s+\w+$/i.test(n))
          ? "Groups"
          : (names[0]?.replace(/[\s:|–-]+\w+$/, "") ?? "Groups");
    const state: Step["state"] = pools.some((p) => p.state === "now")
      ? "now"
      : pools.every((p) => p.state === "done")
        ? "done"
        : pools.some((p) => p.state === "done")
          ? "now"
          : "later";
    return {
      key: `${i}:${pools.map((p) => p.key).join(",")}`,
      name,
      pools,
      start: us.map((u) => u.stage.start).sort()[0]!,
      end: us
        .map((u) => u.stage.end)
        .sort()
        .at(-1)!,
      state,
      size: pools.reduce((n, p) => n + p.size, 0),
    };
  });

  // What became of everyone: said by the pool itself, and by who is in a step after.
  steps.forEach((step, i) => {
    const later = steps.slice(i + 1);
    const next = later[0];
    const last = !next;
    const where = (id: string) => later.find((s) => s.pools.some((p) => p.field.includes(id)));
    // Whoever is in no later step is out, once every later step has its field.
    const settled = later.length > 0 && later.every((s) => filled(s.pools));
    const here = step.pools.filter((p) => !p.opaque).flatMap((p) => p.field);
    const through = here.filter((id) => where(id)).length;
    // Chess broadcasts put a playoff beside an open (for a title, for a place): where the first of
    // a finished table is in no step after, the table was the decision, and nobody is out by it.
    if (asked.discipline === "chess" && settled && step.state === "done" && through > 0)
      step.whole = step.pools.some((p) => {
        const top = p.table?.rows.filter((r) => r.rank === p.table!.rows[0]!.rank) ?? [];
        return top.length > 0 && !top.some((r) => where(r.competitorId));
      });
    // The whole field in the step after is no selection: a stage played for seeding.
    const sifts = through < here.length && !step.whole;
    // Into steps of their own (the first six into one, the rest into another): the step is what
    // is said, not the round of it.
    const apart = new Set(here.map((id) => where(id)?.key).filter(Boolean)).size > 1;
    for (const pool of step.pools) {
      const own = within(pool, last);
      if (pool.opaque) {
        pool.fates = {};
        continue;
      }
      for (const id of pool.field) {
        const fate = own[id] ?? { state: "in" };
        const to = where(id);
        if (step.whole) own[id] = { state: "in" };
        else if (to) own[id] = { state: "through", to: apart ? to.name : whereIn(to, id) };
        else if (next && settled && pool.state === "done" && sifts)
          own[id] = { ...fate, state: "out" };
        else if (next && fate.state === "through") own[id] = { state: "through", to: next.name };
        else own[id] = fate;
      }
      pool.fates = own;
    }
    if (!next || !here.length || step.whole) return;
    const nextIds = new Set(next.pools.flatMap((p) => p.field));
    if (filled(next.pools) && step.state === "done" && sifts) {
      // Into the very next step; some may be seeded past it.
      const direct = here.filter((id) => nextIds.has(id)).length;
      if (direct) step.through = direct;
      if (nextIds.size > direct && direct > 0) step.joins = nextIds.size - direct;
    } else if (step.pools.every((p) => p.records)) {
      // Not known yet: a Swiss still says how many it sends on.
      step.through = step.pools.reduce(
        (n, p) => n + sends(p.size, p.records!.wins, p.records!.losses),
        0,
      );
    }
  });

  const at = Math.max(
    0,
    steps.findIndex((s) =>
      s.pools.some((p) => p.key.includes(asked.id) || p.tournament.id === asked.id),
    ),
  );
  return {
    sections: sections.map((s) => {
      const all = s.flat();
      const first = all[0]!;
      const tours = new Set(all.map((u) => u.tournament.id));
      return {
        key: first.tournament.id,
        name: nameOf(all, units.length, family.length),
        tournamentId: (tours.has(asked.id) ? asked : first.tournament).id,
        start: all.map((u) => u.tournament.start).sort()[0]!,
        end: all
          .map((u) => u.tournament.end)
          .sort()
          .at(-1)!,
        current: s === mine,
      };
    }),
    name: nameOf(mine.flat(), units.length, family.length),
    steps,
    at,
  };
}

/** What a competition is called: the event, or the part of it that it is. */
function nameOf(all: Unit[], parts: number, family: number): string {
  const first = all[0]!;
  const tours = new Set(all.map((u) => u.tournament.id));
  if (family === 1) return first.tournament.name;
  if (tours.size === 1) return partName(first.tournament);
  if (all.length === parts) return first.tournament.series ?? first.tournament.name;
  return commonName(all.map((u) => u.name)) || (first.tournament.series ?? first.tournament.name);
}

/** What a run of names starts with in common, cut at a word. */
function commonName(names: string[]): string {
  if (!names.length) return "";
  let head = names[0]!;
  for (const n of names) while (head && !n.startsWith(head)) head = head.slice(0, -1);
  return head.replace(/[\s:|–-]+\S*$/, "").trim();
}

// ---------------------------------------------------------------------------------------------
// What a match decides, and how a competitor came through

export interface Stakes {
  /** Where the match sits in its stage: "Round 3 of Stage 2, at 1–1". */
  where?: string;
  /** What the winner gets: "Through to Stage 3", "To the final". */
  win?: string;
  /** What becomes of the loser: "Out", "Plays on at 1–2". */
  lose?: string;
}

/** The pool a match is played in, and the step. */
export function poolOf(event: EventRead, matchId: string): { step: Step; pool: Pool } | undefined {
  for (const step of event.steps)
    for (const pool of step.pools)
      if (pool.matches.some((m) => m.id === matchId)) return { step, pool };
  return undefined;
}

/** What a match decides for its winner and its loser, where the stage says so. */
export function stakesOf(event: EventRead, matchId: string): Stakes {
  const found = poolOf(event, matchId);
  if (!found) return {};
  const { step, pool } = found;
  const next = event.steps[event.steps.indexOf(step) + 1];
  const on = next ? `Through to ${next.name}` : "Through";
  if (pool.records) {
    const { wins, losses, columns } = pool.records;
    const column = columns.find((c) => c.buckets.some((b) => b.matchIds.includes(matchId)));
    const bucket = column?.buckets.find((b) => b.matchIds.includes(matchId));
    // With results kept back nobody's record so far is known, nor what a win made of it.
    if (!column || !bucket || pool.matches.some((m) => m.veiled)) return {};
    return {
      where: `Round ${column.round} of ${step.name}, at ${bucket.wins}–${bucket.losses}`,
      win: bucket.wins + 1 >= wins ? on : `Moves to ${bucket.wins + 1}–${bucket.losses}`,
      lose: bucket.losses + 1 >= losses ? "Out" : `Plays on at ${bucket.wins}–${bucket.losses + 1}`,
    };
  }
  for (const tree of pool.trees) {
    const rounds = roundsOf(tree);
    const roundOf = (id?: string) => rounds.find((r) => id && r.matchIds.includes(id));
    if (tree.third === matchId)
      return next ? {} : { where: "For third place", win: "Third place", lose: "Fourth place" };
    const here = roundOf(matchId);
    if (!here) continue;
    const link = tree.links[matchId];
    const lowerIds = new Set(tree.lower.flatMap((r) => r.matchIds));
    const midIds = new Set(tree.mid?.flatMap((r) => r.matchIds));
    const to = roundOf(link?.winner);
    const last = tree.upper.at(-1);
    const final = !link?.winner && !!last?.matchIds.includes(matchId) && last.matchIds.length === 1;
    const down = !!link?.winner && lowerIds.has(link.winner) && !lowerIds.has(matchId);
    const win = to
      ? `To the ${to.name.toLowerCase().replace(/s$/, "")}${down ? " of the lower bracket" : ""}`
      : final && !next
        ? "Wins the event"
        : !link?.winner
          ? on
          : undefined;
    const lose = link?.loser
      ? link.loser === tree.third
        ? "Plays for third place"
        : `Drops to the ${midIds.has(link.loser) ? "middle" : "lower"} bracket`
      : final && !next
        ? "Second place"
        : tree.lower.length && !lowerIds.has(matchId)
          ? undefined
          : "Out";
    return { win, lose };
  }
  return {};
}

export interface Leg {
  step: Step;
  pool: Pool;
  fate: Fate;
  /** How it went, in a few characters: "3–1", "2nd", "Semifinals". */
  said: string;
}

/** A competitor's way through an event, step by step. */
export function routeOf(event: EventRead, competitorId: string): Leg[] {
  const legs: Leg[] = [];
  for (const step of event.steps) {
    for (const pool of step.pools) {
      if (!pool.field.includes(competitorId)) continue;
      const fate = pool.fates[competitorId] ?? { state: "in" };
      let said = "";
      const line = pool.records?.lines.find((l) => l.competitorId === competitorId);
      const row = pool.table?.rows.find((r) => r.competitorId === competitorId);
      if (line) said = `${line.wins}–${line.losses}`;
      else if (row) said = row.played ? ordinal(row.rank) : "";
      else if (pool.shape === "tree") {
        const mine = pool.matches.filter((m) => sidesOf(m).includes(competitorId)).sort(byTime);
        const lastOne = mine.at(-1);
        const round = pool.trees
          .flatMap(roundsOf)
          .find((r) => lastOne && r.matchIds.includes(lastOne.id));
        // A lower bracket's round is often only called "Round": said with which bracket it is of.
        const lower =
          !!round &&
          pool.trees.some((t) => t.lower.includes(round)) &&
          !/lower|loser/i.test(round.name);
        // Through by winning the last match there is here: that, and not the round it was.
        const won =
          !!lastOne &&
          fate.state === "through" &&
          lastOne.status === "finished" &&
          !pool.trees.some((t) => t.links[lastOne.id]?.winner) &&
          lastOne.sides[wonBy(lastOne) ?? -1]?.competitorId === competitorId;
        // Where several come through, each of their last matches is only the way out of it.
        const ends = pool.trees.reduce(
          (n, t) =>
            n +
            roundsOf(t)
              .flatMap((r) => r.matchIds)
              .filter((id) => id !== t.third && !t.links[id]?.winner).length,
          0,
        );
        said = won
          ? ends > 1
            ? "Through"
            : "Won"
          : (fate.place ?? (lower ? `Lower ${round.name.toLowerCase()}` : (round?.name ?? "")));
      }
      legs.push({ step, pool, fate, said });
    }
  }
  return legs;
}
