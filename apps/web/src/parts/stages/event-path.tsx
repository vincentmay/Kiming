import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { Fragment, useRef } from "react";
import { dateRange, type EventRead, roundsOf, type Step } from "@bearing/domain";
import { useCentred, useEdges } from "~/ui/edges";
import { Meta } from "~/ui/facts";
import { Ping } from "~/ui/ping";
import type { Board } from "~/view/board";
import { inSentence, roundLabel } from "~/view/rounds";
import { noonOf } from "@bearing/domain/days";

/** Where a step stands, in the small line over its name: "Now, round 4", "From Mon 30 Nov". */
function stepWhen(board: Board, step: Step): string {
  const { times } = board;
  if (step.state === "done") return "Finished";
  if (step.state === "later") return `From ${times.date(noonOf(step.start)).replace(",", "")}`;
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
      .flatMap(roundsOf)
      .find((r) => playing && r.matchIds.includes(playing.id));
    if (round) return `Now, ${inSentence(roundLabel(round.name))}`;
  }
  return step.pools.some((p) => p.matches.some((m) => m.status === "live")) ? "Now" : "Under way";
}

/** The few words under a step's name: the way it is played, and how many play it. */
function stepKind(step: Step, team: boolean): string[] {
  const pools = step.pools;
  const kind =
    pools.length > 1
      ? `${pools.length} ${pools.every((p) => p.shape === "tree") ? "group brackets" : "groups"}`
      : // One bracket of four that is a stage of its own is no group.
        (pools[0]?.kind ?? "").replace(/^Group$/, "Bracket");
  // "Swiss stage" says how it is played: only the size is left to say.
  // Of everyone who set a time, only the fastest are in the list.
  const size = !step.size
    ? []
    : [
        kind === "Time attack"
          ? `the ${step.size} fastest`
          : `${step.size} ${team ? "teams" : "players"}`,
      ];
  return step.name.toLowerCase().startsWith(kind.toLowerCase()) ? size : [kind, ...size];
}

/**
 * An event from its first stage to its winner, as one line: every stage in the order it is
 * played, how many go on from each to the next. The stage being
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
  const edges = useEdges(strip);
  useCentred(strip, chosen);
  return (
    <nav className="bx-path" aria-label="The stages of the event" ref={strip} data-edges={edges}>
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
                    : `${before.through} ${before.through === 1 ? "goes" : "go"} on to ${step.name}`
                }
              >
                {before.through === undefined ? null : (
                  <b>
                    {before.through}
                    <small>{before.through === 1 ? "goes on" : "go on"}</small>
                  </b>
                )}
                {before.whole ? null : <ArrowRight size={15} aria-hidden />}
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
    </nav>
  );
}

/** "Rapid: Open: Boards 1-30", as a source files a part: "Rapid, Open" and the boards it shows. */
function partOf(name: string): { name: string; boards?: string } {
  const parts = name.replace(/(\d)-(\d)/g, "$1–$2").split(/:\s*/);
  const boards = parts.length > 1 && /^boards \d/i.test(parts.at(-1)!) ? parts.pop() : undefined;
  return { name: parts.join(", "), boards };
}

/**
 * The competitions side by side under one name (Masters, Challengers), one picked. A part's
 * boards are small under its name, except where only they tell two parts apart.
 */
export function EventParts({ of, parts }: { of: string; parts: EventRead["sections"] }) {
  const strip = useRef<HTMLElement>(null);
  const edges = useEdges(strip);
  useCentred(strip, parts.find((p) => p.current)?.key);
  const read = parts.map((p) => partOf(p.name));
  return (
    <nav
      className="bx-picks bx-e-picks"
      aria-label={`Parts of ${of}`}
      ref={strip}
      data-edges={edges}
    >
      {parts.map((part, i) => {
        const { name, boards } = read[i]!;
        const twin = read.some((other, k) => k !== i && other.name === name);
        return (
          <Link
            key={part.key}
            to="/tournament/$tournamentId"
            params={{ tournamentId: part.tournamentId }}
            replace
            resetScroll={false}
            aria-current={part.current ? "page" : undefined}
          >
            {twin && boards ? `${name}, ${inSentence(boards)}` : name}
            <small>
              <Meta facts={[twin ? undefined : boards, dateRange(part.start, part.end)]} />
            </small>
          </Link>
        );
      })}
    </nav>
  );
}
