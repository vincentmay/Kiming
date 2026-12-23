import type { DisciplineId } from "../model.ts";

/**
 * What a season is made of, and what each place in it leads to.
 *
 * None of the sources Kiming reads says what a place earns: Leaguepedia's column for it is empty
 * for 2026, PandaScore has no such field, and Valve publishes the rules as prose. So the rules
 * are Kiming's own data, written down by hand from the organisers' rules and the wikis, one file
 * per game and year, with the address of what each rule was read from next to it. Where a rule
 * could not be confirmed it says so in `uncertain`, and the screens then say less.
 */

/** Where a rule was read, and how sure it is. */
export interface Sourced {
  /** The page the rule was read from. */
  source: string;
  /** Set where the rule could not be confirmed: what is unsure, in a few words. */
  uncertain?: string;
}

/** What a band of places in a step leads to. */
export interface Lead extends Sourced {
  /** The first and last place of the band, 1-based and inclusive. */
  from: number;
  to: number;
  /**
   * Where they go: a step of the same season by its key, or a step of another season as
   * `season/step` (an international event). Absent where a place leads to something that is
   * not a step of any season Kiming describes.
   */
  step?: string;
  /** What the place leads to, in the words of a tag: "Road to MSI", "Worlds". */
  label: string;
  /** A finer word on the place: "seed 1", "Play-In", "bye to round 2". */
  note?: string;
}

/** How a step is played, as far as the rules need to know. */
export type StepFormat = "table" | "bracket" | "swiss" | "groups" | "series" | "points" | "cut";

/** One step of a season: a split, a playoff, an international event, an invitation date. */
export interface StepRule extends Sourced {
  key: string;
  name: string;
  /** The step's game, in a season of several games (the Esports World Cup). */
  game?: DisciplineId;
  /** Kiming's own events that are this step, by id, where a name would not tell them apart. */
  events?: string[];
  /** Played abroad against other regions: drawn apart on the season's path. */
  international?: boolean;
  /**
   * Not drawn on the season's path: a list that decides places without being played, such as
   * one region's part of Valve's standings.
   */
  hidden?: boolean;
  /**
   * Where the international step is described in full, as `season/step`; the step here is the
   * league's view of it.
   */
  ref?: string;
  /** The days are not announced: only the month is said, and it is said as a guess. */
  roughly?: boolean;
  /** The days it is planned for: `YYYY-MM-DD`. Kiming's own event for it, once there, wins. */
  start: string;
  end: string;
  format: StepFormat;
  /** How many take part, where that is fixed. */
  size?: number;
  /**
   * How a Kiming event is known to be this step: by words in its name (any one of them, matched
   * without regard to case), and by its days falling within the step's.
   */
  names?: RegExp[];
  /** The wiki's page for the step, where Leaguepedia has one (its `OverviewPage`). */
  leaguepedia?: string;
  leads: Lead[];
  /**
   * Where whoever misses the places above goes, where the season goes on for them too: "Rounds
   * 3–4". Without it they are out.
   */
  others?: string;
  /** The step whose results count on in this one's table, by its key. */
  carries?: string;
}

/** One slot at an event, and how it is filled. */
export interface Slot extends Sourced {
  /** The region the slot belongs to, as the season's `region` names it. */
  region: string;
  /**
   * How the slot is filled: by a place in a step (`season/step` and the place), or by something
   * Kiming does not describe as a step, in words.
   */
  fill: { step: string; place: number } | { text: string };
  /** The stage the slot enters at, where an event has several: "Play-In", "Stage 2". */
  stage?: string;
  /** The words for the open slot, where `fill` alone would not say it well: "Playoffs 3rd". */
  label?: string;
  /** How many places the line stands for, where a path fills many at once (a chess World Cup). */
  count?: number;
}

/** Every region's slots at one event: "Road to Worlds". */
export interface Board {
  key: string;
  /** "Road to Worlds". */
  title: string;
  /** The event's step, as `season/step`. */
  step: string;
  /** The regions in the order they are drawn. */
  regions: { key: string; name: string }[];
  slots: Slot[];
  /**
   * Teams known to be in the event from the organiser's announcement, by name, where no feed
   * Kiming reads lists them yet.
   */
  entrants?: { region: string; name: string; source: string }[];
}

/**
 * A championship of clubs across games: points for each club's places in each game's event
 * (the Esports World Cup's Club Championship).
 */
export interface ClubRules extends Sourced {
  /** Points for 1st, 2nd and so on; places past the end earn none. */
  points: number[];
  /** What a club needs for its points to count, in a few words. */
  needs: string;
  /** Where the organiser publishes the championship's own standings. */
  standings: string;
  /** Every event of the championship, and whether Kiming follows its game. */
  events: { name: string; game?: DisciplineId }[];
  /** The final order as published where it may be read (rank, club, prize in US dollars). */
  final?: { rank: number; club: string; prize: number }[];
  finalSource?: string;
}

export interface Season {
  /** `lol-lck-2026`, `cs2-major-singapore-2026`. */
  id: string;
  /** The game, or "multi" for an event of several games, whose steps then name their own. */
  game: DisciplineId | "multi";
  /** "LCK 2026". */
  name: string;
  /** "LCK". */
  short: string;
  year: number;
  /** The region a league plays in, as the boards name it; absent for an international circuit. */
  region?: string;
  /** What a Kiming event's name starts with when it belongs to this league: "LCK". */
  league?: RegExp;
  steps: StepRule[];
  /** The boards of slots this season's places lead into, as `season/board`. */
  boards?: string[];
  /** Boards that belong to this season itself (an international circuit). */
  own?: Board[];
  /** What Kiming cannot know about the season, said plainly where it would be asked. */
  unknown?: string[];
  /** Where the season's rules are published as a whole. */
  rules?: string;
  /** A championship of clubs across the season's games. */
  clubs?: ClubRules;
}

/** Where a Kiming event sits in a season. Written onto the event by the daily job. */
export interface SeasonMark {
  id: string;
  step: string;
  /** Where the event's stages are steps of their own, each stage's step. */
  stages?: { stage: string; step: string }[];
}
