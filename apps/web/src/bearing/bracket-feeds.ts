import { type Match, type TreeRead, treeWinner } from "@bearing/domain";

/** Where a match is drawn, and how it is called where another match points to it. */
export interface Placed {
  match: Match;
  part: number;
  column: number;
  x: number;
  y: number;
  /** Short, for a mark: "SF1", "LBR2·1". */
  code: string;
  /** In words, for a reader: "Semifinals 1". */
  title: string;
}

/** How a side got into a match: from which match, as its winner or its loser. */
export interface Feed {
  from: Placed;
  kind: "won" | "lost";
  /** The side's row in the match it went to; -1 while that is not known. */
  row: number;
  /** Who came this way, once the match it came from is decided. */
  team?: string;
  /** Drawn as a line from the match before; else said with a mark at the side. */
  drawn: boolean;
}

/** A match whose result may be shown. */
export const decided = (m: Match) => m.status === "finished" && !m.veiled;

/**
 * Every way into every match, and the row each fills. A side whose team is known takes the way
 * that team came; a side still to be filled takes, in order, what is left. A team already set
 * there that did not play in a match (seeded past the round) is never taken for its way in. A
 * line keeps the row on its own side of the plate: from above to the upper row, from below to
 * the lower.
 */
export function feedsOf(all: Placed[], tree: TreeRead, thirdId: string | undefined) {
  const at = new Map(all.map((p) => [p.match.id, p]));
  const into = new Map<string, Feed[]>();
  const flipped = new Set<string>();
  for (const from of all) {
    const link = tree.links[from.match.id];
    if (!link) continue;
    for (const kind of ["won", "lost"] as const) {
      const to = at.get((kind === "won" ? link.winner : link.loser) ?? "");
      if (!to || to === from) continue;
      const w = decided(from.match) ? treeWinner(tree, from.match) : undefined;
      const team =
        typeof w === "number"
          ? from.match.sides[kind === "won" ? w : 1 - w]?.competitorId
          : undefined;
      const drawn =
        kind === "won" &&
        to.part === from.part &&
        to.column === from.column + 1 &&
        to.match.id !== thirdId;
      const list = into.get(to.match.id) ?? [];
      list.push({ from, kind, row: -1, team: team ?? undefined, drawn });
      into.set(to.match.id, list);
    }
  }
  for (const [id, feeds] of into) {
    const to = at.get(id)!;
    const sides = to.match.sides;
    const taken = new Set<number>();
    const claim = (f: Feed, row: number) => {
      if (row < 0 || row > 1 || taken.has(row)) return;
      f.row = row;
      taken.add(row);
    };
    for (const f of feeds) {
      const byTeam = f.team ? sides.findIndex((s) => s.competitorId === f.team) : -1;
      const played = sides.findIndex(
        (s) =>
          !!s.competitorId && f.from.match.sides.some((o) => o.competitorId === s.competitorId),
      );
      claim(f, byTeam >= 0 ? byTeam : played);
    }
    // A row can be filled from a match only while it is open, or holds one who played there: a
    // team already set (seeded past the round) did not come that way.
    // Where the match it came from names nobody yet, there is no telling, and any row will do.
    const fits = (f: Feed, row: number) => {
      const c = sides[row]?.competitorId;
      const them = f.from.match.sides.flatMap((o) => o.competitorId ?? []);
      return !taken.has(row) && (!c || !them.length || them.includes(c));
    };
    const above = (f: Feed) => (f.from.y <= to.y ? 0 : 1);
    for (const f of feeds)
      if (f.row < 0 && f.drawn) {
        const want = above(f);
        claim(f, fits(f, want) ? want : fits(f, 1 - want) ? 1 - want : -1);
      }
    // Whoever is left takes an open row; with none, it is not drawn rather than drawn wrong.
    for (const f of feeds) if (f.row < 0) claim(f, fits(f, 0) ? 0 : fits(f, 1) ? 1 : -1);
    // Lines never cross: the line from higher up is drawn in the upper row, and a single line
    // from above or below meets the row on its own side. Where the source lists the sides the
    // other way round, the plate shows them turned over. A line level with the plate goes
    // straight to its row, and the plate keeps the source's order.
    const lines = feeds.filter((f) => f.drawn && f.row >= 0).sort((a, b) => a.from.y - b.from.y);
    const [top] = lines;
    const turned =
      !!top &&
      (lines.length > 1
        ? top.row !== 0
        : Math.abs(top.from.y - to.y) >= 1 && top.row !== above(top));
    if (turned) flipped.add(id);
  }
  return { into, flipped };
}

/** The code of a round of the upper bracket as anyone writes it: "QF", not "UBQ". */
const CODES: Record<string, string> = {
  UBR: "R",
  UBQ: "QF",
  UBS: "SF",
  UBF: "Final",
  MBR: "Mid R",
  MBQ: "Mid QF",
  MBS: "Mid SF",
  MBF: "Mid final",
  LBQ: "Lower QF",
  LBS: "Lower SF",
  LBF: "Lower final",
  LBR: "Lower R",
};
export const plainCode = (short: string) =>
  short.replace(/^([UML]B[RQSF])(?=\d|$)/, (code) => CODES[code] ?? code);
