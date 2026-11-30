import {
  type EventRead,
  type Fate,
  type Match,
  type Pool,
  routeOf,
  seriesScore,
  treeWinner,
  winnerOf,
} from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, ChevronRight, Route, Trophy, X } from "lucide-react";
import { Fragment } from "react";
import { scoreLine } from "../lib/view";
import type { Board } from "./board";
import { Go } from "./links";
import { plainName, sideOf } from "./model";
import { Disc, Later, Ping } from "./ui";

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

/** As many matches of a stage as are told one to a line; a league's eighteen become marks. */
const LINES = 7;

/**
 * One competitor's whole way through an event, in one place: every stage it played side by
 * side, in each of them every match with whom it was against and how it went, and what became
 * of it there (through, out, a place). It is what the drawings below cannot show at once: they
 * show one stage, and pointing at a team in one traces it there.
 *
 * Who is shown is picked from a row of the field's marks; a press on the same mark lets it go
 * again. A stage's name leads to that stage's drawing, each match to the match.
 */
export function Way({
  event,
  ids,
  id,
  at,
  onStep,
  onPick,
  board,
}: {
  event: EventRead;
  /** Everyone who can be picked, in the order they are offered. */
  ids: string[];
  /** The one picked. */
  id: string | undefined;
  /** The step being looked at. */
  at: number;
  onStep: (index: number) => void;
  onPick: (id: string | undefined) => void;
  board: Board;
}) {
  const { atlas, times, now } = board;
  const kind = atlas.competitor(id ?? ids[0] ?? "")?.kind ?? "team";
  const legs = id ? routeOf(event, id) : [];

  /** One match of the one picked: against whom, in which round, and how it went. */
  const told = (match: Match, pool: Pool) => {
    const mine = match.sides.findIndex((s) => s.competitorId === id);
    const otherId = match.sides.find((s) => s.competitorId !== id)?.competitorId ?? undefined;
    const tree = pool.trees.find((t) =>
      [...t.upper, ...t.lower].some((r) => r.matchIds.includes(match.id)),
    );
    const round = tree
      ? [...tree.upper, ...tree.lower].find((r) => r.matchIds.includes(match.id))
      : undefined;
    const base = {
      match,
      // A field of many (a heat) has no one opponent: it is told by its own name.
      other: match.sides.length > 2 ? undefined : otherId,
      name: match.sides.length > 2 ? board.view(match).where : plainName(atlas, otherId),
      round: round?.short || undefined,
    };
    if (match.veiled && match.status !== "scheduled") return { ...base, k: "veiled", score: "" };
    if (match.status === "live") return { ...base, k: "live", score: "Live" };
    if (match.status !== "finished")
      return {
        ...base,
        k: "next",
        score: `${times.day(match.scheduledAt, now)}, ${times.clock(match.scheduledAt)}`,
      };
    if (match.sides.length > 2) return { ...base, k: "drew", score: "" };
    const w = tree ? treeWinner(tree, match) : winnerOf(match);
    // A match won against the points (in an armageddon) says no score that would read wrong.
    const points = seriesScore(match);
    const upset = typeof w === "number" && (points[w] ?? 0) <= (points[1 - w] ?? 0);
    const line = scoreLine(match).split("–");
    const score =
      upset || line.length !== 2
        ? ""
        : mine === 1
          ? `${line[1]}–${line[0]}`
          : `${line[0]}–${line[1]}`;
    return {
      ...base,
      k: w === mine ? "won" : typeof w === "number" ? "lost" : "drew",
      score,
    };
  };
  const word = { won: "Won", lost: "Lost", drew: "Drew", live: "Live", next: "", veiled: "" };

  return (
    <div className="bx-way" data-on={id ? "" : undefined}>
      <div className="bx-way-pick" role="group" aria-label={`Show the way of one ${kind}`}>
        <span className="bx-way-cap">
          <Route size={15} strokeWidth={2.4} aria-hidden />
          Route of
        </span>
        {ids.map((x) => {
          const side = sideOf(atlas, x);
          return (
            <button
              key={x}
              type="button"
              aria-pressed={x === id}
              aria-label={side.name}
              title={side.name}
              onClick={() => onPick(x === id ? undefined : x)}
            >
              <Disc side={side} size={26} />
            </button>
          );
        })}
      </div>
      {id ? (
        <section className="bx-way-card" aria-live="polite" aria-label={plainName(atlas, id)}>
          <Go to={{ kind, id }} className="bx-way-who">
            <Disc side={sideOf(atlas, id)} size={30} />
            <b>{plainName(atlas, id)}</b>
            <ChevronRight size={16} aria-hidden />
          </Go>
          <div className="bx-way-legs">
            {legs.map((leg, i) => {
              const index = event.steps.indexOf(leg.step);
              const matches = leg.pool.matches
                .filter((m) => m.sides.some((s) => s.competitorId === id))
                .sort((x, y) => x.scheduledAt.localeCompare(y.scheduledAt))
                .map((m) => told(m, leg.pool));
              const said = leg.fate.place ?? (leg.said || "Playing");
              return (
                <Fragment key={leg.pool.key}>
                  {i ? <ArrowRight size={15} className="bx-way-go" aria-hidden /> : null}
                  <div
                    className="bx-way-leg"
                    data-at={index === at ? "" : undefined}
                    data-k={leg.fate.state}
                  >
                    <button type="button" aria-pressed={index === at} onClick={() => onStep(index)}>
                      <span>{leg.step.name}</span>
                      <b>
                        {said}
                        <FateMark fate={leg.fate} />
                      </b>
                    </button>
                    {matches.length > LINES ? (
                      // A league's season: each match a mark of whom it was against, lit by
                      // how it went.
                      <div className="bx-way-marks">
                        {matches.map((m) => (
                          <Link
                            key={m.match.id}
                            to="/match/$matchId"
                            params={{ matchId: m.match.id }}
                            data-k={m.k}
                            title={[word[m.k as keyof typeof word], m.name, m.score]
                              .filter(Boolean)
                              .join(" ")}
                            aria-label={`${m.name} ${m.score}`}
                          >
                            {m.other ? <Disc side={sideOf(atlas, m.other)} size={20} /> : null}
                          </Link>
                        ))}
                      </div>
                    ) : matches.length ? (
                      <ol className="bx-way-list">
                        {matches.map((m) => (
                          <li key={m.match.id}>
                            <Link
                              to="/match/$matchId"
                              params={{ matchId: m.match.id }}
                              data-k={m.k}
                            >
                              {m.other ? (
                                <Disc side={sideOf(atlas, m.other)} size={20} />
                              ) : (
                                <span className="bx-way-hole" aria-hidden />
                              )}
                              <span>
                                {m.name}
                                {m.round ? <small>{m.round}</small> : null}
                              </span>
                              {m.k === "veiled" ? (
                                <Later size="s" />
                              ) : (
                                <b>
                                  {m.k === "live" ? <Ping /> : null}
                                  {m.score}
                                </b>
                              )}
                            </Link>
                          </li>
                        ))}
                      </ol>
                    ) : null}
                  </div>
                </Fragment>
              );
            })}
          </div>
        </section>
      ) : null}
    </div>
  );
}
