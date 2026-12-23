import type { LiveView } from "@bearing/domain/predict";

/**
 * The ranking systems of a game, side by side: Kiming's own rating wherever Kiming rates the
 * game, and beside it the one somebody else keeps (Valve's ranking for Counter-Strike, FIDE's
 * ratings for chess). Every system is reduced to the same places, so that the screens draw them
 * all alike and need to know nothing about how any of them is worked out.
 */

/**
 * Kiming's own, or the one the game's makers or governing body keep. Chess has three that FIDE
 * keeps: standard (as `official`), rapid and blitz.
 */
export type SystemId =
  | "kiming"
  | "official"
  | "rapid"
  | "blitz"
  | "live"
  | "live-rapid"
  | "live-blitz"
  | "overall";

const SYSTEM_IDS: readonly SystemId[] = [
  "kiming",
  "official",
  "rapid",
  "blitz",
  "live",
  "live-rapid",
  "live-blitz",
  "overall",
];

/** Whether a value from an address names a system. */
export function isSystemId(value: unknown): value is SystemId {
  return SYSTEM_IDS.includes(value as SystemId);
}

export interface Place {
  /** The team or player, or "" for one Kiming does not know (`name` then says who). */
  id: string;
  name: string;
  /** Its number; 0 for a greyed place (`idle`), which is listed without one. */
  rank: number;
  /**
   * Kiming's (RATINGS-V2.md §11.3): listed in rating order but greyed and without a number, as it
   * has not played within its game's active window; `lastPlayed` says since when.
   */
  idle?: boolean;
  /** Kiming's: rated, but too unsurely to be given a number yet; `deviation` says by how much. */
  unsure?: boolean;
  /** Kiming's: its players have since played for another team, by this name: no place either. */
  gone?: string;
  /** Kiming's: a result of theirs is kept for later, so the figures are not said. */
  kept?: boolean;
  /** Kiming's, in one league's table: the place among all teams of the game. */
  overall?: number;
  /** Kiming's: it kept only a minority of its line-up, and is within its 10 series since. */
  rebuilt?: boolean;
  /** The rating or the points. */
  value: number;
  /** How far the rating may be off, either way, where the system says. */
  deviation?: number;
  /** Places gained since the system's last update, where it says. */
  change?: number;
  /** Series the rating is built on. */
  series?: number;
  /** When the team last finished a series, in milliseconds. */
  lastPlayed?: number;
  /** A word about who it is: a chess title. */
  note?: string;
  /** For one Kiming may not hold (a chess player in no event it has): what it is, so that its
   * page opens all the same, its picture, and its country, which a player's colour comes from. */
  kind?: "team" | "player";
  image?: string;
  country?: string;
  /** Kiming's: the group its strength is measured against (`tier:a`, `ps-league-293`), and its
   * name for a tag ("Tier A", "LCK"). */
  league?: string;
  leagueName?: string;
  /** Kiming's: the rating week by week over the last half year, oldest first. */
  trend?: number[];
  /** Kiming's live chess rating: FIDE's rating it rests on, and Kiming's change since. */
  fide?: number;
  delta?: number;
  /** Kiming's overall chess figure: the live ratings it is made of, where they are at hand. */
  parts?: Partial<Record<"standard" | "rapid" | "blitz", number>>;
}

export interface System {
  id: SystemId;
  /** Short, for a tab: "Kiming rating", "Valve ranking". */
  tab: string;
  /** In full, for the page's title: "Valve world ranking". */
  title: string;
  /** Who keeps it, where the tab does not say: "FIDE" for its lists, whose tabs are the speeds. */
  keeper?: string;
  /**
   * Chess: the time control the table is of, or Kiming's overall view. Tables of a control are
   * chosen by control first, then by who keeps them (FIDE, or Kiming live).
   */
  speed?: LiveView;
  /** What it is, in a line, where its name does not say. */
  about?: string;
  /** The day the system was last updated, where it says (YYYY-MM-DD). */
  day?: string;
  /** A live table: a day in the month of FIDE's list it counts on from. */
  since?: string;
  /** Ratings are figures; points are counted. */
  unit: "rating" | "points";
  /** Whether the system says how places moved. */
  moves: boolean;
  places: Place[];
}

/**
 * A system with its numbered places alone: what the pictures drawn from a table compare (how
 * close the top is, two systems side by side), which a greyed place without a number is not.
 */
export function placedOnly(system: System): System {
  return system.places.some((p) => p.idle || p.unsure)
    ? { ...system, places: system.places.filter((p) => !p.idle && !p.unsure) }
    : system;
}

/** What Kiming's own table is called wherever it is offered. */
export const KIMING_RATING = "Kiming rating";

export const NONE: string[] = [];

export const DAY_AT_END = /\s*·?\s*(\d{4}-\d{2}-\d{2})$/;
