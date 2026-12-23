import type { Pool, TableResult, TableRow } from "@bearing/domain";

/** The width one result takes in a row's strip. */
export const CELL = 22;

/** How many rows of a long table are shown before the rest is asked for. */
const TOP = 12;

type Table = NonNullable<Pool["table"]>;

/** How many games of a row are on record. */
const gamesOf = (row: TableRow) => row.results.filter((x) => x.result !== "next").length;

/**
 * Whether games are missing in a Swiss, as in an open of which only the top boards are broadcast:
 * points added up from those are nobody's standing. Of such an event only those are listed whose
 * every game is known, and no places are given. One game fewer is a bye or a game not played, as
 * every Swiss has them.
 */
export function boardsMissing(pool: Pool): boolean {
  const { table, stage, tournament } = pool;
  if (tournament.discipline !== "chess" || table?.kind !== "swiss" || table.by === "wins")
    return false;
  const rounds = new Set(stage.rounds.flatMap((r) => r.matchIds));
  if (stage.rounds.length < table.rounds) return false;
  if (table.rows.some((r) => r.results.some((x) => !rounds.has(x.matchId)))) return false;
  const most = Math.max(0, ...table.rows.map(gamesOf));
  return table.rows.filter((r) => gamesOf(r) >= most - 1).length < table.rows.length * 0.8;
}

/**
 * How much of a row's strip fits. The name comes first: the strip of results takes the room that
 * is left. Every result where they fit, in smaller dots if need be; else the latest few. On a
 * phone the name has its row to itself, and the strip goes under it, as wide as the name.
 */
export function stripSize(width: number, rounds: number, each: boolean) {
  const wide = width >= 560;
  const room = wide
    ? width - (30 + 130 + 48 + 76 + (each ? 100 : 30) + 72)
    : width - (24 + 8 + 20 + (each ? 100 : 0));
  const cell = rounds * CELL <= room ? CELL : rounds * 18 <= room ? 18 : wide ? CELL : 19;
  const cells = Math.max(3, Math.min(rounds, Math.floor(room / cell) || 5));
  return { wide, cell, cells };
}

/** One place in a row's strip. */
export interface Slot {
  /** Nothing: a round still to be played, or one this row sat out. */
  result?: TableResult;
  /** A round played with no game of this row on record: not broadcast, a bye, a late start. */
  unseen?: boolean;
}

/**
 * The last results of each row, as many as its strip holds. In a Swiss of an open, of whose
 * boards only the top ones are broadcast, each result stands in its own round, and a round played
 * whose game the source did not carry is marked so, rather than the next result moving up into
 * its place.
 */
export function stripsOf(pool: Pool, table: Table, cells: number): (row: TableRow) => Slot[] {
  const slot = new Map(
    pool.stage.rounds.flatMap((round, i) => round.matchIds.map((id) => [id, i] as const)),
  );
  const byRound =
    table.by !== "wins" &&
    pool.stage.rounds.length >= table.rounds &&
    table.rows.every((r) => r.results.every((x) => slot.has(x.matchId)));
  if (!byRound) return (row) => row.results.slice(-cells).map((result) => ({ result }));
  const results = table.rows.flatMap((r) => r.results);
  const begun = new Set(
    results.filter((x) => x.result !== "next").map((x) => slot.get(x.matchId)!),
  );
  const reached = Math.max(-1, ...results.map((x) => slot.get(x.matchId)!));
  return (row) => {
    const out: Slot[] = Array.from({ length: table.rounds }, (_, i) => ({ unseen: begun.has(i) }));
    for (const result of row.results) out[slot.get(result.matchId)!] = { result };
    // The latest rounds paired, not rounds still to be: the same for every row, as columns.
    return out.slice(0, reached + 1).slice(-cells);
  };
}

/**
 * The rows to list, with where each stands: all of them or, of a long table, the first and
 * whoever is `kept` in sight. Where boards are missing only those whose every game is known.
 */
export function rowsOf(
  table: Table,
  partial: boolean,
  all: boolean,
  kept: (id: string) => boolean,
) {
  const most = Math.max(0, ...table.rows.map(gamesOf));
  const long = !partial && table.rows.length > TOP + 4;
  const rows = (partial ? table.rows.filter((row) => gamesOf(row) >= most) : table.rows)
    .map((row, index) => ({ row, index }))
    .filter(({ row, index }) => !long || all || index < TOP || kept(row.competitorId));
  return { rows, long };
}
