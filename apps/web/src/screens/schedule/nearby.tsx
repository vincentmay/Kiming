import type { Tournament } from "@bearing/domain";
import type { Day } from "./day";
import { EventList, RunningRows, SoonRows } from "./events";

/** The events with nothing on the day: those running, and those about to begin. */
export function Nearby({
  day,
  running,
  soon,
  shown,
  mineOnly,
}: {
  day: Day;
  running: Tournament[];
  soon: Tournament[];
  shown: Tournament[];
  mineOnly: boolean;
}) {
  return (
    <>
      {running.length ? (
        <EventList said={mineOnly ? "Your events running" : "Also running"}>
          <RunningRows day={day} events={running} shown={shown} />
        </EventList>
      ) : null}
      {soon.length ? (
        <EventList
          said={
            mineOnly
              ? "Your events beginning"
              : day.key === day.today
                ? "Beginning soon"
                : "Beginning in the week after"
          }
        >
          <SoonRows day={day} events={soon} />
        </EventList>
      ) : null}
    </>
  );
}
