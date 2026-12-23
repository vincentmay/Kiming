import { type EventRead, type Step, dateRange, roundsOf } from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import { Fragment, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Board } from "~/view/board";
import { inSentence, roundLabel } from "~/view/rounds";
import { Meta } from "~/ui/facts";
import { Ping } from "~/ui/ping";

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
      .flatMap(roundsOf)
      .find((r) => playing && r.matchIds.includes(playing.id));
    if (round) return `Now, ${inSentence(roundLabel(round.name))}`;
  }
  return step.pools.some((p) => p.matches.some((m) => m.status === "live")) ? "Now" : "Under way";
}

/**
 * Which ends of a row that is pushed sideways have more beyond them: "start", "end", "both", or
 * nothing where it all fits. The row fades out at those ends, so that a name cut off at the edge
 * reads as more to come and not as a mistake.
 */
export function useEdges(ref: RefObject<HTMLElement | null>): string | undefined {
  const [edges, setEdges] = useState<string>();
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const look = () => {
      const left = box.scrollLeft > 2;
      const right = box.scrollLeft + box.clientWidth < box.scrollWidth - 2;
      setEdges(left && right ? "both" : left ? "start" : right ? "end" : undefined);
    };
    look();
    box.addEventListener("scroll", look, { passive: true });
    const watch = new ResizeObserver(look);
    watch.observe(box);
    return () => {
      box.removeEventListener("scroll", look);
      watch.disconnect();
    };
  }, [ref]);
  return edges;
}

/** With a mouse, a row pushed sideways has a button at each end that has more beyond it. */
export function Nudges({ of, edges }: { of: RefObject<HTMLElement | null>; edges?: string }) {
  const push = (way: 1 | -1) =>
    of.current?.scrollBy({ left: way * of.current.clientWidth * 0.7, behavior: "smooth" });
  return (
    <>
      {edges === "start" || edges === "both" ? (
        <button
          type="button"
          className="bx-nudge"
          data-at="start"
          aria-label="Earlier"
          onClick={() => push(-1)}
        >
          <ChevronLeft size={18} aria-hidden />
        </button>
      ) : null}
      {edges === "end" || edges === "both" ? (
        <button
          type="button"
          className="bx-nudge"
          data-at="end"
          aria-label="Later"
          onClick={() => push(1)}
        >
          <ChevronRight size={18} aria-hidden />
        </button>
      ) : null}
    </>
  );
}

/**
 * On a narrow screen a row of picks is pushed along: it starts at the one being looked at, and
 * again once the lettering has loaded, which is wider or narrower than the one before it.
 */
export function useCentred(ref: RefObject<HTMLElement | null>, chosen: unknown) {
  useLayoutEffect(() => {
    let on = true;
    const box = ref.current;
    const centre = () => {
      const at = box?.querySelector<HTMLElement>("[aria-pressed='true'], [aria-current]");
      if (!on || !box || !at || box.scrollWidth <= box.clientWidth) return;
      const [inner, outer] = [at.getBoundingClientRect(), box.getBoundingClientRect()];
      box.scrollLeft += inner.left - outer.left - outer.width / 2 + inner.width / 2;
    };
    centre();
    // Names take their width with the font, and tiles say more once the matches are here: it is
    // centred again as they grow, until the viewer moves the line.
    const grown = new ResizeObserver(centre);
    for (const tile of box?.children ?? []) grown.observe(tile);
    const stop = () => {
      on = false;
      grown.disconnect();
    };
    const moves = ["pointerdown", "wheel", "touchstart"] as const;
    for (const move of moves) box?.addEventListener(move, stop, { passive: true, once: true });
    return () => {
      stop();
      for (const move of moves) box?.removeEventListener(move, stop);
    };
  }, [ref, chosen]);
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
