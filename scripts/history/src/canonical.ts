/**
 * The canonical archive: every game once, normalised, one JSON object a line, gzipped, one file
 * a source month (`canonical/<source>/<yyyy>/<yyyy-mm>.ndjson.gz`). It is the layer every served
 * file is built from, and the one a database would be loaded from later (Convex `import` takes
 * JSONL as it is; Postgres takes it through `COPY` into `jsonb`). A correction writes the month
 * again; nothing edits a line in place.
 */

/** Raised when a line's shape changes in a way an old reader would misread. */
export const SCHEMA = 1;

export type Source = "lichess-broadcast";

/** SPDX identifiers: the licence travels with every game. */
export type License = "CC-BY-SA-4.0" | "CC-BY-NC-4.0";

export const LICENSES: Record<Source, License> = { "lichess-broadcast": "CC-BY-SA-4.0" };

export interface Side {
  /** As the game writes it: "Carlsen, Magnus". */
  name: string;
  fide?: number;
  elo?: number;
  title?: string;
  /** The federation or country, where the game says it. */
  fed?: string;
  team?: string;
}

export interface CanonicalGame {
  /** Source and the source's own id: "lichess-broadcast:gET308sb". Never changes. */
  id: string;
  schema: typeof SCHEMA;
  license: License;
  source: Source;
  /** The source file the game came from: "2026-10". */
  month: string;
  /** The source's ids: Lichess's game (chapter), round and tournament (by its address). */
  game: string;
  round: string | null;
  tour: string | null;
  url: string | null;
  /** The broadcast's name, the event as the organiser named it, and the round as written. */
  broadcast: string | null;
  event: string | null;
  roundName: string | null;
  board: number | null;
  /** The day played, "2026-09-29", and the hour it began (UTC), where known. */
  date: string | null;
  time: string | null;
  white: Side;
  black: Side;
  result: "1-0" | "0-1" | "1/2-1/2" | "*";
  termination: string | null;
  eco: string | null;
  opening: string | null;
  timeControl: string | null;
  /** FIDE's class: standard, rapid, blitz, or "" where neither clock nor control tells. */
  speed: "s" | "r" | "b" | "";
  /** The moves in SAN, separated by spaces, every one legal. */
  moves: string;
  plies: number;
  /**
   * Moves the record had beyond the first illegal one, which were dropped. Boards that record
   * the arbiter setting the kings in the middle after a game write such moves.
   */
  dropped?: number;
  /** Seconds left after each move, -1 where not written; null where none was. */
  clocks: number[] | null;
  /** The engine's judgement after each move, in pawns, a mate as ±(1000 − moves); null unless every move has one. */
  evals: number[] | null;
}

/** Where a month of a source lives in the archive, relative to its root. */
export function canonicalPath(source: Source, month: string): string {
  return `canonical/${source}/${month.slice(0, 4)}/${month}.ndjson.gz`;
}

/** What `MANIFEST.json` says of each month file. */
export interface MonthEntry {
  source: Source;
  month: string;
  path: string;
  games: number;
  /** Games the month's file held that are not in the archive, by reason. */
  skipped: Record<string, number>;
  bytes: number;
  sha256: string;
  /** The raw file it was made from, and that file's checksum as the source publishes it. */
  raw: { name: string; sha256: string };
}

export interface Manifest {
  schema: typeof SCHEMA;
  updated: string;
  months: MonthEntry[];
}
