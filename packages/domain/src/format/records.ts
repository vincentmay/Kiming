import type { Match } from "../model.ts";
import type { Bucket, RecordLine, RecordsColumn, RecordsRead } from "./types.ts";
import { byTime, paired, sidesOf, type Unit, wonBy } from "./units.ts";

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
export function sends(n: number, wins: number, losses: number): number {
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

export function recordsOf(unit: Unit, like?: RecordsRead): RecordsRead | undefined {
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
export function looksSwiss(unit: Unit): boolean {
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
export function swissRounds(unit: Unit): number | undefined {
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
