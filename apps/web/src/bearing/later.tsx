import { Check, Contrast } from "lucide-react";
import { useRef, useState } from "react";
import { type HideScores, setPrefs, usePrefs } from "../lib/prefs";
import { useDismiss } from "./ui";

/**
 * Hidden scores, where the viewer chooses them: the three ways (none, what they follow, all),
 * and the pill in the top bar that says scores are hidden and opens the choice. What is hidden
 * is taken out of the world every screen reads (`lib/later.ts`); a hidden score is revealed
 * where it is drawn (`Later` in `ui.tsx`).
 */

export const SCORES = [
  { value: "off", label: "Off" },
  { value: "followed", label: "What I follow" },
  { value: "all", label: "Everything" },
] as const satisfies readonly { value: HideScores; label: string }[];

/**
 * In the top bar while any scores are hidden: so that a page without results never looks broken,
 * and the way back to seeing them is one tap away.
 */
export function ScoresPill() {
  const { scores } = usePrefs();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useDismiss(open, () => setOpen(false), [box]);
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
        <span className="bx-hide-long">Scores hidden</span>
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
              {o.label}
              {o.value === scores ? <Check size={16} aria-hidden className="bx-menu-on" /> : null}
            </button>
          ))}
        </div>
      ) : null}
    </span>
  );
}
