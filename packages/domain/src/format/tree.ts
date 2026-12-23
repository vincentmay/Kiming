import type { Match, Round, Stage } from "../model.ts";
import type { TreeRead } from "./types.ts";
import { byTime, paired, sidesOf, wonBy } from "./units.ts";

function emptyTree(): TreeRead {
  return { upper: [], lower: [], links: {}, winners: {} };
}

const lowerName = (name: string) =>
  /lower|loser|elimination|decider/i.test(name) && !/3rd|third|bronze|place/i.test(name);

/** Every round of a tree: the upper bracket's, the middle one's, the lower one's. */
export const roundsOf = (tree: TreeRead): Round[] => [
  ...tree.upper,
  ...(tree.mid ?? []),
  ...tree.lower,
];

/** "Upper Bracket Semifinals" is "Semifinals" under a heading that says which bracket it is. */
function plainRound(name: string): string {
  const rest = name
    .replace(/^(upper|mid(?:dle)?|lower|winners?'?|losers?'?)\s+bracket\s*/i, "")
    .replace(/\s+match(es)?$/i, "")
    .trim();
  return rest ? rest[0]!.toUpperCase() + rest.slice(1) : name;
}

/** A bracket as its source links it: which match feeds which. */
export function treeFromLinks(stage: Stage, matches: Match[]): TreeRead {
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
export function treesFromPairings(matches: Match[], name: string): TreeRead[] | undefined {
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
