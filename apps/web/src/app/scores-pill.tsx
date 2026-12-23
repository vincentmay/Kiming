import { Check, Contrast } from "lucide-react";
import { useRef, useState } from "react";
import { type HideScores, setPrefs, usePrefs } from "~/viewer/prefs";
import { useBackCloses } from "~/ui/back-closes";
import { useDismiss } from "~/ui/dismiss";

/**
 * Hidden scores, where the viewer chooses them: the three ways (none, what they follow, all),
 * and the pill in the top bar that says scores are hidden and opens the choice. What is hidden
 * is taken out of the world every screen reads (`viewer/hidden-scores.ts`); a hidden score is revealed
 * where it is drawn (`Later` in `ui.tsx`).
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

/** What each way does, in the menu under the pill. */
const SAID: Record<HideScores, string> = {
  off: "Show every score",
  followed: "Hide results of what you follow and of My games until you tap one",
  all: "Hide every result until you tap it",
};

/**
 * In the top bar while any scores are hidden: so that a page without results never looks broken,
 * and the way back to seeing them is one tap away.
 */
export function ScoresPill() {
  const { scores, teams } = usePrefs();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useDismiss(open, () => setOpen(false), [box]);
  useBackCloses(open, () => setOpen(false));
  if (scores === "off") return null;
  return (
    <span className="bx-account bx-hide" ref={box}>
      <button
        type="button"
        className="bx-hide-pill"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={scores === "all" ? "Scores hidden" : "Scores of what you follow hidden"}
        onClick={() => setOpen(!open)}
      >
        <Contrast size={15} aria-hidden />
        {/* A phone's bar has room for one word beside the mark, search and the account. */}
        <span className="bx-hide-long">{scores === "all" ? "Scores hidden" : "Yours hidden"}</span>
        <span className="bx-hide-short">Hidden</span>
      </button>
      {open ? (
        <div className="bx-menu" role="menu" aria-label="Hide scores">
          <div className="bx-menu-head">Hide scores</div>
          {SCORES.map((o) => (
            <button
              key={o.value}
              type="button"
              role="menuitemradio"
              aria-checked={o.value === scores}
              onClick={() => {
                setPrefs({ scores: o.value });
                setOpen(false);
              }}
            >
              <span>
                {o.label}
                <small>{SAID[o.value]}</small>
              </span>
              {o.value === scores ? <Check size={16} aria-hidden className="bx-menu-on" /> : null}
            </button>
          ))}
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={teams}
            onClick={() => setPrefs({ teams: !teams })}
          >
            <span>
              Hide teams too
              <small>Later rounds say “Vitality or NAVI”</small>
            </span>
            {teams ? <Check size={16} aria-hidden className="bx-menu-on" /> : null}
          </button>
        </div>
      ) : null}
    </span>
  );
}
