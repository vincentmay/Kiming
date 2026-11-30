import type { EventRead, Step } from "@bearing/domain";
import { ArrowRight, Trophy } from "lucide-react";
import { Fragment, useLayoutEffect, useRef } from "react";
import type { Board } from "./board";
import { plainName, sideOf } from "./model";
import { Disc, Meta, Ping } from "./ui";

/** Where a step stands, in the small line over its name: "Now, round 4", "From Mon 30 Nov". */
export function stepWhen(board: Board, step: Step): string {
  const { times } = board;
  if (step.state === "done") return "Finished";
  if (step.state === "later")
    return `From ${times.date(`${step.start}T12:00:00Z`).replace(",", "")}`;
  const byId = new Map(step.pools.flatMap((p) => p.matches).map((m) => [m.id, m]));
  // A Swiss by record says its round; a bracket the round of the match being played.
  for (const pool of step.pools) {
    const column = pool.records?.columns.find((c) =>
      c.buckets.some(
        (b) => b.open > 0 || b.matchIds.some((id) => byId.get(id)?.status !== "finished"),
      ),
    );
    if (column) return `Now, round ${column.round}`;
    const playing = pool.matches.find((m) => m.status === "live");
    const round = pool.trees
      .flatMap((t) => [...t.upper, ...t.lower])
      .find((r) => playing && r.matchIds.includes(playing.id));
    if (round) return `Now, ${round.name.charAt(0).toLowerCase()}${round.name.slice(1)}`;
  }
  return step.pools.some((p) => p.matches.some((m) => m.status === "live")) ? "Now" : "Under way";
}

/** The few words under a step's name: the way it is played, and how many play it. */
function stepKind(step: Step, team: boolean): string[] {
  const pools = step.pools;
  const kind =
    pools.length > 1
      ? `${pools.length} ${pools.every((p) => p.shape === "tree") ? "group brackets" : "groups"}`
      : (pools[0]?.kind ?? "");
  return step.size ? [kind, `${step.size} ${team ? "teams" : "players"}`] : [kind];
}

/**
 * An event from its first stage to its winner, as one line: every stage in the order it is
 * played, how many go on from each to the next, and at the end whoever won. The stage being
 * looked at is picked here; the one being played says so.
 */
export function EventPath({
  event,
  chosen,
  onChoose,
  board,
  team,
}: {
  event: EventRead;
  chosen: number;
  onChoose: (index: number) => void;
  board: Board;
  team: boolean;
}) {
  const strip = useRef<HTMLElement>(null);
  // On a narrow screen the line is pushed along; it starts at the stage being looked at.
  useLayoutEffect(() => {
    const box = strip.current;
    const at = box?.querySelector<HTMLElement>("[aria-pressed='true']");
    if (!box || !at || box.scrollWidth <= box.clientWidth) return;
    const [inner, outer] = [at.getBoundingClientRect(), box.getBoundingClientRect()];
    box.scrollLeft += inner.left - outer.left - outer.width / 2 + inner.width / 2;
  }, [chosen]);
  const last = event.steps.at(-1);
  const winner = last?.pools
    .flatMap((p) => Object.entries(p.fates))
    .find(([, fate]) => fate.state === "won")?.[0];
  return (
    <nav className="bx-path" aria-label="The stages of the event" ref={strip}>
      {event.steps.map((step, i) => {
        const before = event.steps[i - 1];
        return (
          <Fragment key={step.key}>
            {before ? (
              <span
                className="bx-path-go"
                data-done={before.state === "done" ? "" : undefined}
                aria-label={
                  before.through === undefined
                    ? undefined
                    : `${before.through} go on to ${step.name}`
                }
              >
                {before.through === undefined ? null : <b>{before.through}</b>}
                <ArrowRight size={15} aria-hidden />
              </span>
            ) : null}
            <button
              type="button"
              aria-pressed={i === chosen}
              data-state={step.state}
              onClick={() => onChoose(i)}
            >
              <small>
                {step.state === "now" ? <Ping /> : null}
                {stepWhen(board, step)}
              </small>
              {step.name}
              <i>
                <Meta facts={stepKind(step, team)} />
              </i>
            </button>
          </Fragment>
        );
      })}
      {winner ? (
        <>
          <span className="bx-path-go" data-done="">
            <ArrowRight size={15} aria-hidden />
          </span>
          <span className="bx-path-end">
            <small>
              <Trophy size={12} aria-hidden />
              Winner
            </small>
            <span>
              <Disc side={sideOf(board.atlas, winner)} size={22} />
              {plainName(board.atlas, winner)}
            </span>
          </span>
        </>
      ) : null}
    </nav>
  );
}
