import { dateRange, type Match, type Round, type TreeRead } from "@bearing/domain";
import type { Board } from "~/view/board";
import { type Placed, plainCode } from "./bracket-feeds";

/**
 * A plate: a row for each side, with the same little room above the first as below the second.
 * A row is tall enough to be pressed: with that room and half the gap to the next plate, each
 * side's press reaches 44 points.
 */
export const PAD = 6;

export const ROW = 34;

const TILE = 2 * PAD + 2 * ROW;

const GAP = 10;

export const HEAD = 30;

export interface Part {
  rounds: { round: Round; matches: Match[] }[];
  placed: Placed[];
  height: number;
  /** The match for third place, which stands under the final with no lines to it. */
  third?: Placed;
}

/**
 * Lays one part of a bracket out. Each round is a column; a match sits level with the middle of
 * the two that feed it. Only a winner's way into the next column is a line; every other way in
 * (a loser dropping to the lower bracket or to the match for third place, a winner crossing from
 * the lower bracket, a team that skipped a round) is a mark at the side it fills.
 */
export function layOut(
  listed: Round[],
  part: number,
  tree: TreeRead,
  board: Board,
  tileW: number,
  gutter: number,
  third?: string,
): Part {
  const next = (m: Match) => tree.links[m.id]?.winner;
  const rounds = listed
    .map((round) => ({
      round,
      matches: round.matchIds.flatMap((id) => board.atlas.match(id) ?? []),
    }))
    .filter((r) => r.matches.length)
    .flatMap(apart(next));
  // The first round stands in the order its winners meet again, whatever order it was filed in:
  // walked back from the last match, each match after the ones that feed it.
  const every = rounds.flatMap((r) => r.matches);
  if (every.some(next)) {
    const met = new Set<string>();
    const seats: string[] = [];
    const visit = (m: Match) => {
      if (met.has(m.id)) return;
      met.add(m.id);
      for (const from of every) if (next(from) === m.id) visit(from);
      seats.push(m.id);
    };
    for (const r of [...rounds].reverse()) r.matches.forEach(visit);
    const seat = (m: Match) => seats.indexOf(m.id);
    rounds[0]!.matches = [...rounds[0]!.matches].sort((x, y) => seat(x) - seat(y));
  }
  const placed = new Map<string, Placed>();
  rounds.forEach((round, column) => {
    const before = rounds[column - 1]?.matches ?? [];
    // A round is read in the order of the matches that feed it, so that no two lines cross.
    const fedBy = (m: Match) => {
      const from = before.findIndex((b) => next(b) === m.id);
      return from < 0 ? undefined : (placed.get(before[from]!.id)?.y ?? from);
    };
    if (round.matches.every((m) => fedBy(m) !== undefined))
      round.matches = [...round.matches].sort((x, y) => fedBy(x)! - fedBy(y)!);
    const { matches } = round;
    matches.forEach((match, i) => {
      const fed = before.flatMap((m) => {
        const p = placed.get(m.id);
        return p && next(m) === match.id ? [p] : [];
      });
      // Without links from the source, a match is fed by the two above it in order; or, in a
      // round as long as the one before (a lower bracket taking in those who dropped), by one.
      const guess =
        before.length === matches.length ? [before[i]] : [before[i * 2], before[i * 2 + 1]];
      const feeders = fed.length ? fed : guess.flatMap((m) => (m ? (placed.get(m.id) ?? []) : []));
      const wanted = feeders.length
        ? feeders.reduce((sum, p) => sum + p.y, 0) / feeders.length
        : HEAD + i * (TILE + GAP);
      // Never on top of the match above it in the same round.
      const above = matches[i - 1] ? placed.get(matches[i - 1]!.id) : undefined;
      const y = above ? Math.max(wanted, above.y + TILE + GAP) : wanted;
      placed.set(match.id, {
        match,
        part,
        column,
        x: column * (tileW + gutter),
        y,
        code: "",
        title: "",
      });
    });
  });
  const all = [...placed.values()];
  let height = Math.max(...all.map((p) => p.y + TILE), HEAD + TILE);
  // The match for third place goes under the final, with room for its name and air above it:
  // level with the bottom of the bracket where there is room, never pressed against the final.
  const thirdMatch = third ? board.atlas.match(third) : undefined;
  const final = rounds.at(-1)?.matches.at(-1);
  const under = final ? placed.get(final.id) : undefined;
  let thirdAt: Placed | undefined;
  if (thirdMatch && under && !placed.has(thirdMatch.id)) {
    const y = Math.max(under.y + TILE + HEAD + 26, height - TILE);
    thirdAt = { match: thirdMatch, part, column: under.column, x: under.x, y, code: "", title: "" };
    height = Math.max(height, y + TILE);
  }
  return { rounds, placed: all, height, third: thirdAt };
}

/**
 * A source may file two rounds as one (a lower bracket's first two under "Round"), though the
 * winner of one match of it plays in another. Such a round comes apart into the rounds it is:
 * each match one column after the last match of the same round that leads into it.
 */
function apart(next: (m: Match) => string | undefined) {
  return (r: { round: Round; matches: Match[] }): { round: Round; matches: Match[] }[] => {
    const ids = new Set(r.matches.map((m) => m.id));
    const depth = new Map<string, number>();
    const depthOf = (m: Match, seen = new Set<string>()): number => {
      const known = depth.get(m.id);
      if (known !== undefined) return known;
      if (seen.has(m.id)) return 0;
      seen.add(m.id);
      const before = r.matches.filter((b) => b.id !== m.id && next(b) === m.id);
      const d = before.length ? Math.max(...before.map((b) => depthOf(b, seen))) + 1 : 0;
      depth.set(m.id, d);
      return d;
    };
    const deepest = Math.max(...r.matches.map((m) => depthOf(m)));
    // A lower bracket's first round is often filed as "Round" alone.
    if (!ids.size || deepest < 1)
      return [/^round$/i.test(r.round.name) ? { ...r, round: { ...r.round, name: "Round 1" } } : r];
    const bare = r.round.name.replace(/\s*\d+\s*$/, "");
    return Array.from({ length: deepest + 1 }, (_, d) => ({
      round: { ...r.round, id: `${r.round.id}:${d}`, name: `${bare} ${d + 1}` },
      matches: r.matches.filter((m) => depth.get(m.id) === d),
    }));
  };
}

/** The days a round was played on, by the viewer's clock: "12 Nov", "12 – 13 Nov". */
export function days(matches: Match[], board: Board): string {
  const all = matches.map((m) => board.times.dayKey(m.scheduledAt)).sort();
  return dateRange(all[0]!, all.at(-1)!);
}

/**
 * Names every match for the marks that point to it: the round's short name, and its number
 * where the round has more than one. Rounds that share a short name ("LBR" for each lower
 * round) take the number in their name, or their place among those that share it.
 */
export function nameAll(parts: Part[]): Map<string, string> {
  const named = new Map<string, string>();
  const rounds = parts.flatMap((p) => p.rounds.map((r) => ({ ...r, part: p })));
  const base = (r: Round) => plainCode(r.short) || r.name.slice(0, 3).toUpperCase();
  const count = new Map<string, number>();
  for (const r of rounds) count.set(base(r.round), (count.get(base(r.round)) ?? 0) + 1);
  const seen = new Map<string, number>();
  for (const r of rounds) {
    let code = base(r.round);
    // "R1·2" is the second match of round 1: a bare "R2" would be read as round 2.
    if ((count.get(code) ?? 0) > 1 || /\bR$/.test(code)) {
      const nth = (seen.get(code) ?? 0) + 1;
      seen.set(code, nth);
      code += /(\d+)\s*$/.exec(r.round.name)?.[1] ?? String(nth);
    }
    named.set(r.round.id, code);
    const many = r.matches.length > 1;
    r.matches.forEach((m, i) => {
      const p = r.part.placed.find((q) => q.match.id === m.id);
      if (!p) return;
      const n = many ? String(i + 1) : "";
      p.code = n ? `${code}${/\d$/.test(code) ? "·" : ""}${n}` : code;
      // One of the "Semifinals" is "Semifinal 2".
      p.title = n ? `${r.round.name.replace(/finals$/i, "final")} ${n}` : r.round.name;
    });
  }
  for (const p of parts)
    if (p.third) {
      p.third.code = "3rd";
      p.third.title = "Third place";
    }
  return named;
}
