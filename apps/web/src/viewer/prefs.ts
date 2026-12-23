import { useSyncExternalStore } from "react";

/**
 * What the viewer has chosen for this device: appearance, how times are written, and which
 * scores to hide. It stays in this browser. Only whether scores are hidden is told to the
 * account, so that alerts hold results back (`HideScoresSync`).
 */
export interface Prefs {
  theme: "system" | "light" | "dark";
  /** "auto" follows the viewer's locale. */
  hours: "auto" | "12" | "24";
  /** An IANA time zone, or null for the device's own. */
  zone: string | null;
  /** How the chess board looks, and which pieces stand on it. */
  board: BoardStyle;
  pieces: PieceSet;
  /** Whether an engine judges the chess positions shown, and draws the move it would make. */
  engine: boolean;
  hint: boolean;
  /**
   * Which results are hidden until the viewer reveals them one by one: none, those of what they
   * follow, or every one (`viewer/hidden-scores.ts`).
   */
  scores: HideScores;
  /**
   * While scores are hidden, whether later rounds also keep back who came through a hidden
   * result ("Vitality or NAVI"): a name in a semifinal tells how the quarterfinal went.
   */
  teams: boolean;
  /** Matches the viewer had name who plays while their scores stay hidden; the latest last. */
  named: string[];
  /** The language recordings were last chosen in, as a tag ("en"); empty before any choice. */
  spoken: string;
}

export const HIDES = ["off", "followed", "all"] as const;
export type HideScores = (typeof HIDES)[number];

export const BOARDS = ["indigo", "ink", "slate", "green", "walnut"] as const;
export type BoardStyle = (typeof BOARDS)[number];
export const PIECES = ["mpchess", "cburnett", "merida"] as const;
export type PieceSet = (typeof PIECES)[number];

const KEY = "bearing.prefs.v1";
const DEFAULTS: Prefs = {
  theme: "system",
  hours: "auto",
  zone: null,
  board: "indigo",
  pieces: "mpchess",
  engine: true,
  hint: false,
  scores: "off",
  teams: true,
  named: [],
  spoken: "",
};
const listeners = new Set<() => void>();
let current: Prefs | null = null;

function load(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const kept = { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Prefs>) };
      // A choice that is no longer offered falls back to the first that is.
      if (!BOARDS.includes(kept.board)) kept.board = DEFAULTS.board;
      if (!PIECES.includes(kept.pieces)) kept.pieces = DEFAULTS.pieces;
      if (!HIDES.includes(kept.scores)) kept.scores = DEFAULTS.scores;
      if (typeof kept.teams !== "boolean") kept.teams = DEFAULTS.teams;
      if (!Array.isArray(kept.named)) kept.named = DEFAULTS.named;
      if (typeof kept.spoken !== "string") kept.spoken = DEFAULTS.spoken;
      return kept;
    }
  } catch {
    // Storage unavailable: the defaults apply.
  }
  return DEFAULTS;
}

export function usePrefs(): Prefs {
  current ??= load();
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current!,
    () => current!,
  );
}

/** The settings as they stand, for a function that is no component; its caller subscribes. */
export function prefsNow(): Prefs {
  return (current ??= load());
}

export function setPrefs(change: Partial<Prefs>) {
  current = { ...(current ?? load()), ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // Not remembered; still applies for this visit.
  }
  for (const l of listeners) l();
}

/** Who plays a match is shown from now on, though its score stays hidden. */
export function nameSides(match: string) {
  const { named } = prefsNow();
  if (!named.includes(match)) setPrefs({ named: [...named, match].slice(-60) });
}
