import type { Atlas } from "@bearing/domain";
import type { HostedEvent } from "@bearing/domain/organizers";
import { Go } from "~/parts/go";
import { Disc } from "~/parts/marks/disc";
import { sideOf } from "~/view/side";

/** The teams and players who won more than one of the organiser's events, the most first. */
export function mostWins(events: HostedEvent[], atlas: Atlas): [string, number][] {
  const wins = new Map<string, number>();
  for (const e of events)
    for (const w of e.winners ?? []) if (atlas.competitor(w)) wins.set(w, (wins.get(w) ?? 0) + 1);
  return [...wins.entries()]
    .filter(([, n]) => n > 1)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);
}

export function MostWins({
  top,
  events,
  main,
  atlas,
}: {
  top: [string, number][];
  events: HostedEvent[];
  /** Whether qualifiers were left out of the count. */
  main: boolean;
  atlas: Atlas;
}) {
  return (
    <>
      <h2 className="bx-h2">
        Most titles
        <small>
          of {events.filter((e) => e.winners?.length).length} {main ? "main events" : "events"} with
          a known winner
        </small>
      </h2>
      <div className="bx-hz-champs">
        {top.map(([id, n]) => {
          const side = sideOf(atlas, id);
          const c = atlas.competitor(id)!;
          return (
            <Go
              key={id}
              to={{ kind: c.kind === "team" ? "team" : "player", id }}
              className="bx-hz-champ"
            >
              <Disc side={side} size={40} />
              <span>
                <b>{side.name}</b>
                <small>{atlas.discipline(c.discipline).short}</small>
              </span>
              <span className="bx-hz-n">
                <b>{n}</b>
                <small>titles</small>
              </span>
            </Go>
          );
        })}
      </div>
    </>
  );
}
