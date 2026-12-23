import { Check, Trophy, X } from "lucide-react";
import type { Fate } from "@bearing/domain";

/** What became of someone in a stage, as a mark: through, out, the winner. */
export function FateMark({ fate, size = 12 }: { fate: Fate | undefined; size?: number }) {
  if (fate?.state === "through")
    return (
      <i className="bx-fate" data-k="go" aria-label="Through">
        <Check size={size} strokeWidth={3} aria-hidden />
      </i>
    );
  if (fate?.state === "won")
    return (
      <i className="bx-fate" data-k="won" aria-label="Winner">
        <Trophy size={size} strokeWidth={2.6} aria-hidden />
      </i>
    );
  if (fate?.state === "out" && !fate.place)
    return (
      <i className="bx-fate" data-k="out" aria-label="Out">
        <X size={size} strokeWidth={3} aria-hidden />
      </i>
    );
  return null;
}
