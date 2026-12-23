import { Ping } from "~/ui/ping";
import type { MatchView } from "~/view/match";
import { until } from "~/view/time";
import { HOUR } from "@bearing/domain/days";

/** The state of a match as a small tag: live, starting within the hour, later, or over. */
export function StateTag({ view, now }: { view: MatchView; now: number }) {
  const { match } = view;
  if (view.live)
    return (
      <span className="bx-tag">
        <Ping />
        Live
      </span>
    );
  // "Ended", not "Final": a final is a round of an event.
  if (match.status === "finished")
    return (
      <span className="bx-tag" data-k="done">
        Ended
      </span>
    );
  if (match.withdrawn)
    return (
      <span className="bx-tag" data-k="done">
        Withdrawn
      </span>
    );
  if (match.lapsed)
    return (
      <span className="bx-tag" data-k="done">
        Result pending
      </span>
    );
  const soon = Date.parse(match.scheduledAt) - now < HOUR;
  return (
    <span className="bx-tag" data-k={soon ? "soon" : "later"}>
      {view.resumes ? "Continues" : "Starts"} {until(match.scheduledAt, now)}
    </span>
  );
}
