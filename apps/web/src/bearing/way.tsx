import {
  type EventRead,
  type Fate,
  type Match,
  routeOf,
  seriesScore,
  treeWinner,
  winnerOf,
} from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, ChevronRight, Trophy, X } from "lucide-react";
import { Fragment } from "react";
import { scoreLine } from "../lib/view";
import type { Board } from "./board";
import { Go } from "./links";
import { plainName, sideOf } from "./model";
import { Disc, Meta, Ping, fact } from "./ui";

/** What became of someone in a stage, as a mark: through, out, the winner. */
export function FateMark({ fate, size = 12 }: { fate: Fate | undefined; size?: number }) {
  if (fate?.state === "through")
    return (
      <i className="bx-fate" data-k="go" aria-label="Through">
        <Check size={size} strokeWidth={3} aria-hidden />
      </i>
    );
  if (fate?.state === "won")
    return (
      <i className="bx-fate" data-k="won" aria-label="Winner">
        <Trophy size={size} strokeWidth={2.6} aria-hidden />
      </i>
    );
  if (fate?.state === "out" && !fate.place)
    return (
      <i className="bx-fate" data-k="out" aria-label="Out">
        <X size={size} strokeWidth={3} aria-hidden />
      </i>
    );
  return null;
}

/**
 * One competitor followed through the whole event: every stage it played, how it did in each
 * and whether it went on, and under that its results in the stage being looked at. A stage is
 * pressed to go to it; the drawings mark the same competitor while it is picked.
 */
export function Way({
  event,
  id,
  at,
  onStep,
  onClose,
  board,
}: {
  event: EventRead;
  id: string;
  /** The step being looked at. */
  at: number;
  onStep: (index: number) => void;
  onClose: () => void;
  board: Board;
}) {
  const { atlas, times, now } = board;
  const legs = routeOf(event, id);
  const kind = atlas.competitor(id)?.kind ?? "team";
  const step = event.steps[at];
  // Its matches in the stage being looked at, in the order they are played.
  const here = (step?.pools ?? [])
    .flatMap((pool) =>
      pool.matches
        .filter((m) => m.sides.some((s) => s.competitorId === id))
        .map((match) => ({ match, pool })),
    )
    .sort((x, y) => x.match.scheduledAt.localeCompare(y.match.scheduledAt));
  const result = (match: Match, trees: EventRead["steps"][number]["pools"][number]["trees"]) => {
    const mine = match.sides.findIndex((s) => s.competitorId === id);
    const other = plainName(atlas, match.sides.find((s) => s.competitorId !== id)?.competitorId);
    if (match.veiled && match.status === "finished")
      return { k: "next", text: `Against ${other}, score hidden` };
    if (match.status === "live") return { k: "live", text: `Against ${other} now` };
    if (match.status !== "finished")
      return {
        k: "next",
        text: (
          <Meta
            facts={[
              fact.lead(other === "TBD" ? "Next" : other),
              `${times.day(match.scheduledAt, now)}, ${times.clock(match.scheduledAt)}`,
            ]}
          />
        ),
      };
    const tree = trees.find((t) =>
      [...t.upper, ...t.lower].some((r) => r.matchIds.includes(match.id)),
    );
    const w = tree ? treeWinner(tree, match) : winnerOf(match);
    // A match won against the points (in an armageddon) says so, not a score that reads wrong.
    const points = seriesScore(match);
    const upset = typeof w === "number" && (points[w] ?? 0) <= (points[1 - w] ?? 0);
    const score = upset
      ? /armageddon/i.test(match.games.at(-1)?.label ?? "")
        ? " in the armageddon"
        : ""
      : match.bestOf > 1 || match.games.length > 1
        ? ` ${scoreLine(match)}`
        : "";
    if (w === mine) return { k: "won", text: `Beat ${other}${score}` };
    if (typeof w === "number") return { k: "lost", text: `Lost to ${other}${score}` };
    return { k: "drew", text: `Drew with ${other}` };
  };
  return (
    <div className="bx-way" aria-live="polite">
      <div className="bx-way-top">
        <Go to={{ kind, id }} className="bx-way-who">
          <Disc side={sideOf(atlas, id)} size={30} />
          <b>{plainName(atlas, id)}</b>
          <ChevronRight size={16} aria-hidden />
        </Go>
        <div className="bx-way-legs">
          {legs.map((leg, i) => {
            const index = event.steps.indexOf(leg.step);
            return (
              <Fragment key={leg.pool.key}>
                {i ? <ArrowRight size={14} className="bx-way-go" aria-hidden /> : null}
                <button
                  type="button"
                  aria-pressed={index === at}
                  data-k={
                    leg.fate.state === "through"
                      ? "go"
                      : leg.fate.state === "won"
                        ? "won"
                        : leg.fate.state === "out"
                          ? "out"
                          : undefined
                  }
                  onClick={() => onStep(index)}
                >
                  <small>{leg.step.name}</small>
                  <span>
                    {leg.fate.place ?? (leg.said || "Playing")}
                    <FateMark fate={leg.fate} />
                  </span>
                </button>
              </Fragment>
            );
          })}
        </div>
        <button type="button" className="bx-way-x" aria-label="Stop following" onClick={onClose}>
          <X size={16} aria-hidden />
        </button>
      </div>
      {here.length ? (
        <ol className="bx-way-games">
          {here.map(({ match, pool }) => {
            const r = result(match, pool.trees);
            return (
              <li key={match.id} data-k={r.k}>
                <Link to="/match/$matchId" params={{ matchId: match.id }}>
                  {r.k === "live" ? <Ping /> : null}
                  {r.text}
                </Link>
              </li>
            );
          })}
        </ol>
      ) : null}
    </div>
  );
}
