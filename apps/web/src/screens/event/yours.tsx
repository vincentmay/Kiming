import type { ReactNode } from "react";
import { type EventRead, type Fate, type Match, routeOf } from "@bearing/domain";
import { Go } from "~/parts/go";
import { Disc } from "~/parts/marks/disc";
import { Later } from "~/parts/score/score";
import { fact, type FactIn, Meta } from "~/ui/facts";
import { Ping } from "~/ui/ping";
import type { Board } from "~/view/board";
import { scoreLine } from "~/view/live";
import { plainName, sideOf } from "~/view/side";

/** One line of a panel: an icon or a mark, two lines of words, and something at the end. */
export function Line({
  icon,
  title,
  sub,
  end,
}: {
  icon: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  end?: ReactNode;
}) {
  return (
    <div className="bx-e-li">
      {icon}
      <div>
        <b>{title}</b>
        {sub ? <span>{sub}</span> : null}
      </div>
      {end ?? <span />}
    </div>
  );
}

/** What has become of someone in the event by now: the last thing its stages say about them. */
export function fateOf(event: EventRead | undefined, id: string): Fate | undefined {
  return event ? routeOf(event, id).at(-1)?.fate : undefined;
}

/** A competitor's way through the stages so far, a fact a stage: "Stage 1 3–1", "Stage 2 2–0". */
export function wayOf(event: EventRead | undefined, id: string): FactIn[] {
  if (!event || event.steps.length < 2) return [];
  return routeOf(event, id)
    .filter((leg) => leg.said)
    .map((leg) => (
      <>
        {leg.step.name} <b>{leg.said}</b>
      </>
    ));
}

/** What the viewer follows in this event: how each one stands, and what it is doing now. */
export function Yours({
  ids: all,
  board,
  matches,
  event,
}: {
  ids: string[];
  board: Board;
  matches: Match[];
  event: EventRead | undefined;
}) {
  const { atlas, times } = board;
  const playing = (id: string) =>
    matches.some(
      (m) =>
        (m.status === "live" || m.status === "scheduled") &&
        m.sides.some((s) => s.competitorId === id),
    );
  // Only those with a match on or to come: how the others finished is in the list of the field,
  // and a line here would say it a second time.
  const ids = all.filter((id) => atlas.followsCompetitor(id) && playing(id)).slice(0, 6);
  if (!ids.length) return null;
  return (
    <>
      <h2 className="bx-h2">Yours here</h2>
      <div className="bx-panel">
        {ids.map((id) => {
          const kind = atlas.competitor(id)?.kind ?? "team";
          const theirs = matches.filter((m) => m.sides.some((s) => s.competitorId === id));
          const live = theirs.find((m) => m.status === "live");
          const next = theirs
            .filter((m) => m.status === "scheduled")
            .sort((x, y) => x.scheduledAt.localeCompare(y.scheduledAt))[0];
          const against = (m: Match) =>
            plainName(atlas, m.sides.find((s) => s.competitorId !== id)?.competitorId);
          const way = wayOf(event, id);
          const sub: FactIn[] | string = live
            ? [fact.live(`Against ${against(live)} now`)]
            : next
              ? [
                  fact.lead(against(next) || "Next"),
                  // The day as the list of matches beside it writes it.
                  `${times.weekday(next.scheduledAt)} ${times.dayOfMonth(next.scheduledAt)}, ${times.clock(next.scheduledAt)}`,
                ]
              : "";
          return (
            <Go key={id} to={{ kind, id }} className="bx-e-lgo">
              <Line
                icon={<Disc side={sideOf(atlas, id)} size={30} />}
                title={plainName(atlas, id)}
                sub={<Meta wrap facts={[...(Array.isArray(sub) ? sub : [sub]), ...way]} />}
                end={
                  live ? (
                    <em className="bx-e-live">
                      <Ping />
                      {live.veiled ? <Later size="s" /> : scoreLine(live)}
                    </em>
                  ) : undefined
                }
              />
            </Go>
          );
        })}
      </div>
    </>
  );
}
