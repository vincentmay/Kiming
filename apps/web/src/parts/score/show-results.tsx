import { Eye, EyeOff } from "lucide-react";
import type { Match } from "@bearing/domain";
import { useHideAgain, useReveal } from "~/data/world/atlas";
import { useMarks } from "~/data/world/veil";
import { usePrefs } from "~/viewer/prefs";

/** The most results shown again at one press: an account keeps a mark for each. */
const REVEALED = 200;

/** Every hidden result of an event at one press, in place of one press for each; and back. */
export function ShowResults({ matches }: { matches: Match[] }) {
  const reveal = useReveal();
  const hide = useHideAgain();
  const marks = useMarks();
  const { scores } = usePrefs();
  // The one being played too: its score stands in the same drawing.
  const ids = matches.filter((m) => m.veiled && m.status !== "scheduled").map((m) => m.id);
  const here = new Set(matches.map((m) => m.id));
  const shown = marks.filter((m) => m.kind === "match" && m.watched && here.has(m.id));
  if (!ids.length && scores !== "off" && shown.length)
    return (
      <button
        type="button"
        className="bx-btn"
        data-k="quiet"
        onClick={() => hide(shown.map((m) => m.id))}
      >
        <EyeOff size={17} aria-hidden />
        Hide results
      </button>
    );
  if (!ids.length || ids.length > REVEALED) return null;
  return (
    <button type="button" className="bx-btn" data-k="quiet" onClick={() => reveal(ids)}>
      <Eye size={17} aria-hidden />
      Show results
    </button>
  );
}
