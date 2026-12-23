import type { HideScores } from "./prefs";

/**
 * Hidden scores, where the viewer chooses them: the three ways (none, what they follow, all),
 * and the pill in the top bar that says scores are hidden and opens the choice. What is hidden
 * is taken out of the world every screen reads (`viewer/hidden-scores.ts`); a hidden score is revealed
 * where it is drawn (`Later` in `parts/score/score.tsx`).
 */

export const SCORES = [
  { value: "off", label: "Off" },
  { value: "followed", label: "What I follow" },
  { value: "all", label: "Everything" },
] as const satisfies readonly { value: HideScores; label: string }[];

export const TEAMS = [
  { value: "off", label: "Off" },
  { value: "on", label: "On" },
] as const;
