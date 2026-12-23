import { useReveal } from "~/data/world/atlas";
import { Tick } from "~/ui/tick";
import type { MatchView } from "~/view/match";
import type { Times } from "~/view/time";
import { revealing } from "~/viewer/hidden-scores";

/**
 * A hidden score, where the score would be: the shape of one, blurred. Given the match (`id`),
 * at the sizes that have room, a tap reveals that match's score and those of the matches that led
 * to it (`useReveal`); the small one
 * in a bracket or a table opens the match like the rest of its cell, and its page reveals it.
 * Nothing of the real score is drawn: the match the screens read has none (`viewer/hidden-scores.ts`).
 */
export function Later({ size = "m", id }: { size?: "s" | "m" | "l"; id?: string }) {
  if (id && size !== "s") return <Reveal id={id} size={size} />;
  return (
    <span className="bx-later" data-size={size} role="img" aria-label="Score hidden">
      <span className="bx-later-blur" aria-hidden>
        0–0
      </span>
    </span>
  );
}

function Reveal({ id, size }: { id: string; size: "m" | "l" }) {
  const reveal = useReveal();
  const show = (event: { preventDefault: () => void; stopPropagation: () => void }) => {
    // Often inside a row that opens the match: the tap is this score's, and goes no further.
    event.preventDefault();
    event.stopPropagation();
    reveal(id);
  };
  return (
    // Not a <button>: it may stand inside a link, where a button may not.
    <span
      className="bx-later"
      data-size={size}
      data-tap=""
      role="button"
      tabIndex={0}
      aria-label="Score hidden: show it"
      onClick={show}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") show(event);
      }}
    >
      <span className="bx-later-blur" aria-hidden>
        0–0
      </span>
      <small aria-hidden>Show</small>
    </span>
  );
}

/** For a score just shown again: it arrives, instead of being there. */
export function revealed(id: string): { "data-reveal"?: "" } {
  return revealing(id) ? { "data-reveal": "" } : {};
}

/** The score to lead with: two numbers and a dash, or the start time, or a few words. */
export function Score({ view, times }: { view: MatchView; times: Times }) {
  // A match still to begin leads with its time; one that has begun, with how it stands.
  if (view.match.status === "scheduled" && !view.resumes)
    return <>{times.clock(view.match.scheduledAt)}</>;
  if (view.veiled) return <Later size="l" id={view.match.id} />;
  const [a, b] = view.headline;
  if (b === undefined) return <Tick>{a ?? ""}</Tick>;
  return (
    <>
      <Tick>{a ?? ""}</Tick>
      <i className="bx-dash" />
      <Tick>{b}</Tick>
    </>
  );
}
