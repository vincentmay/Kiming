import type { CSSProperties } from "react";
import type { GameEvent } from "@bearing/domain";
import { Arrival, useReady } from "~/ui/tick";
import { rocketClock } from "~/view/match";
import type { SideView } from "~/view/side";
import { gameClock } from "~/view/time";

const SIZE: Record<GameEvent["kind"], number> = { goal: 12, tower: 8, dragon: 12, baron: 13 };

/**
 * Things that happened, on the game's clock. With `two`, one side sits above the line and the
 * other below, and what it was is told by its shape: a tower is square, a baron stands on edge.
 */
export function Clockline({
  events,
  sides,
  span,
  at,
  live,
  two = false,
  down = false,
  labels,
}: {
  events: GameEvent[];
  sides: SideView[];
  /** Seconds the whole line stands for. */
  span: number;
  /** Seconds played. */
  at: number;
  live: boolean;
  two?: boolean;
  /** Its clock counts down, as Rocket League's does. */
  down?: boolean;
  labels?: { at: number; text: string; end?: boolean }[];
}) {
  const ready = useReady();
  const pct = (seconds: number) =>
    `${(Math.max(0, Math.min(1, seconds / span)) * 100).toFixed(1)}%`;
  const cls = ["bx-tl", two && "bx-tl-two", labels && "bx-tl-labelled"].filter(Boolean).join(" ");
  return (
    <div className={cls}>
      <i className="bx-tl-el" style={{ width: pct(at) }} />
      {events.map((e, i) => (
        <Arrival
          key={i}
          play={ready}
          enter="bx-land"
          data-k={e.kind}
          className={`bx-tl-d${two ? (e.side === 0 ? " bx-tl-up" : " bx-tl-dn") : ""}`}
          style={
            {
              left: pct(e.at),
              "--z": `${SIZE[e.kind]}px`,
              background: sides[e.side]?.color,
            } as CSSProperties
          }
          title={`${sides[e.side]?.name ?? ""}, ${e.kind}, ${down ? rocketClock({ clock: e.at }) : gameClock(e.at)}`}
        />
      ))}
      {live ? <i className="bx-tl-d bx-tl-now" style={{ left: pct(at) }} /> : null}
      {labels?.map((l) => (
        <span key={l.text} style={{ left: pct(l.at) }} data-end={l.end ? "" : undefined}>
          {l.text}
        </span>
      ))}
    </div>
  );
}
