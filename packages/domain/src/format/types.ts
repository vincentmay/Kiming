import type { Match, Round, Stage, Tournament } from "../model.ts";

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
