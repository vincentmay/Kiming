import { fieldPlaces, winnerOf } from "../derive.ts";
import { ordinal } from "../words.ts";
import { roundsOf, treeWinner } from "./tree.ts";
import type { Fate, Pool, Step } from "./types.ts";
import { paired, sidesOf, wonBy } from "./units.ts";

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
export function whereIn(next: Step, id: string): string {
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
export function within(pool: Pool, last: boolean): Record<string, Fate> {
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
export function filled(pools: Pool[]): boolean {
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
