import { type Match, type Pool, type TreeRead, treeWinner } from "@bearing/domain";
import type { Board } from "~/view/board";
import { decided, feedsOf, type Placed } from "./feeds";
import { layOut, nameAll, type Part } from "./layout";
import type { Size } from "./size";

/** Every match a part of the bracket draws. */
export const drawnIn = (part: Part): Placed[] =>
  part.third ? [...part.placed, part.third] : part.placed;

/** How many rounds stand side by side: a first laying out, at no width, counts them as drawn. */
export const roundsIn = (tree: TreeRead, board: Board): number =>
  Math.max(
    1,
    ...[tree.upper, tree.mid ?? [], tree.lower].map(
      (rounds, i) => layOut(rounds, Math.min(i, 1), tree, board, 0, 0).rounds.length,
    ),
  );

/** A bracket laid out, with what its plates and lines are told by. */
export function readBracket(pool: Pool, tree: TreeRead, board: Board, { tileW, gutter }: Size) {
  const double = tree.lower.length > 0;
  const parts = [layOut(tree.upper, 0, tree, board, tileW, gutter, tree.third)];
  if (tree.mid?.length) parts.push(layOut(tree.mid, 1, tree, board, tileW, gutter));
  if (double) parts.push(layOut(tree.lower, parts.length, tree, board, tileW, gutter));
  const codes = nameAll(parts);
  const placed = parts.flatMap(drawnIn);
  const matches = placed.map((p) => p.match);
  const { into: feeds, flipped } = feedsOf(placed, tree, tree.third);
  // The champion: whoever won the last match of the main bracket, which leads nowhere further.
  const final = parts[0]!.rounds.at(-1)?.matches.at(-1);
  const w =
    final && decided(final) && !tree.links[final.id]?.winner ? treeWinner(tree, final) : undefined;
  const opening = parts[0]!.rounds[0];
  // A group of four played as a bracket has an elimination match, not a bracket, below.
  // Where both halves end in a "Final", which is which has to be said all the same.
  const upper = new Set(parts[0]!.rounds.map((r) => r.round.name));
  const group =
    pool.kind === "Group" &&
    !parts.slice(1).some((p) => p.rounds.some((r) => upper.has(r.round.name)));
  const starts = matches.map((m) => m.scheduledAt).sort()[0];
  return {
    pool,
    tree,
    parts,
    codes,
    matches,
    feeds,
    final,
    double,
    bottom: double ? parts.length - 1 : -1,
    nameOf: (part: number) =>
      !double || group
        ? undefined
        : part === 0
          ? "Upper bracket"
          : part === parts.length - 1
            ? "Lower bracket"
            : "Middle bracket",
    champ: typeof w === "number" ? final?.sides[w]?.competitorId : undefined,
    closed: matches.every((m) => m.status === "finished"),
    month: starts ? board.times.month(starts) : "",
    rowOf: (m: Match, side: number) => (flipped.has(m.id) ? 1 - side : side),
    dropped:
      double && opening?.matches.every((m) => !tree.links[m.id]?.loser)
        ? opening.round.name
        : undefined,
    awaited: new Set(
      [...feeds.values()].flat().flatMap((f) => (decided(f.from.match) ? [] : [f.from.match.id])),
    ),
  };
}

export type Bracket = ReturnType<typeof readBracket>;

/** What a match decided: the side that won, whether the loser is out with it, and whether the
    winner is through to the next stage though it is not the bracket's last match. */
export function outcomeOf(
  { tree, pool, final, closed, bottom, matches }: Bracket,
  { match, part }: Placed,
) {
  const w = decided(match) ? treeWinner(tree, match) : undefined;
  const link = tree.links[match.id];
  // A source may link winners alone, so a match of theirs after this one counts as a way on.
  const playsOn = (id: string | null | undefined) =>
    matches.some(
      (m) => m.scheduledAt > match.scheduledAt && m.sides.some((s) => s.competitorId === id),
    );
  const [winner, beaten] =
    typeof w === "number"
      ? [match.sides[w]?.competitorId, match.sides[1 - w]?.competitorId]
      : [undefined, undefined];
  const last = match.id === final?.id;
  return {
    won: typeof w === "number" ? w : undefined,
    // No way on for the loser, and no place to play for. Whoever loses in the main bracket drops
    // to the lower one, unless the stage is over without.
    ends:
      !link?.loser &&
      !last &&
      match.id !== tree.third &&
      (closed || part === bottom) &&
      !playsOn(beaten),
    onward:
      !!winner &&
      !last &&
      !link?.winner &&
      pool.fates[winner]?.state === "through" &&
      !playsOn(winner),
  };
}

/** Where the bracket is read from on a narrow screen: the round of the latest match of whoever is
    followed, else the round being played. Once it is over, its first round: the final alone would
    stand in a nearly empty column, and who won is said over it already. */
export function restOf({ parts }: Bracket, focus: string | undefined) {
  const current = Math.min(
    ...parts.map((p) => {
      const at = p.rounds.findIndex((r) => r.matches.some((m) => m.status !== "finished"));
      return at < 0 ? Infinity : at;
    }),
  );
  const over = !Number.isFinite(current);
  const followed = focus
    ? Math.max(
        -1,
        ...parts.map((p) =>
          p.rounds.findLastIndex((r) =>
            r.matches.some((m) => m.sides.some((s) => s.competitorId === focus)),
          ),
        ),
      )
    : -1;
  return { over, column: followed >= 0 ? followed : over ? 0 : current };
}
