import {
  type EventRead,
  type Fate,
  type Match,
  type Pool,
  formatPoints,
  ordinal,
  roundsOf,
  routeOf,
  seriesScore,
  treeWinner,
  winnerOf,
} from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, ChevronRight, Route, Star, Trophy, X } from "lucide-react";
import { Fragment } from "react";
import { scoreLine } from "~/view/live";
import type { Board } from "~/view/board";
import { plainCode } from "~/parts/stages/bracket-feeds";
import { Go } from "~/parts/links";
import { plainName, sideOf } from "~/view/side";
import { Disc } from "~/parts/marks/disc";
import { Later } from "~/parts/score/score";
import { Ping } from "~/ui/ping";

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
  onPick,
  board,
}: {
  event: EventRead;
  /** Everyone who can be picked, in the order they are offered. */
  ids: string[];
  /** The one picked. */
  id: string | undefined;
  onPick: (id: string | undefined) => void;
  board: Board;
}) {
  const { atlas, times, now } = board;
  const kind = atlas.competitor(id ?? ids[0] ?? "")?.kind ?? "team";
  const legs = id ? routeOf(event, id) : [];

  const placeIn = (match: Match) => {
    const rows = board.view(match).standings;
    const at = rows.findIndex((row) => row.side.id === id);
    return at < 0 || !rows.some((row) => row.points > 0)
      ? undefined
      : `${ordinal(at + 1)}, ${formatPoints(rows[at]!.points)} points`;
  };

  /** One match of the one picked: against whom, in which round, and how it went. */
  const told = (match: Match, pool: Pool) => {
    const mine = match.sides.findIndex((s) => s.competitorId === id);
    const otherId = match.sides.find((s) => s.competitorId !== id)?.competitorId ?? undefined;
    const tree = pool.trees.find((t) => roundsOf(t).some((r) => r.matchIds.includes(match.id)));
    const round = tree ? roundsOf(tree).find((r) => r.matchIds.includes(match.id)) : undefined;
    const base = {
      match,
      // A field of many (a heat) has no one opponent: it is told by its own name.
      other: match.sides.length > 2 ? undefined : otherId,
      name: match.sides.length > 2 ? board.view(match).where : plainName(atlas, otherId),
      // A heat's name says its round already.
      // "R" alone is a round without its number, which its name has.
      round:
        round?.short && match.sides.length <= 2
          ? plainCode(round.short).replace(
              /\bR$/,
              () => `R${/(\d+)\s*$/.exec(round.name)?.[1] ?? ""}`,
            )
          : undefined,
      roundName: round?.name,
    };
    if (match.veiled && match.status !== "scheduled") return { ...base, k: "veiled", score: "" };
    // In a field of many the place says how it stands, and how it went.
    const place = match.sides.length > 2 ? placeIn(match) : undefined;
    if (match.status === "live") return { ...base, k: "live", score: place ?? "Live" };
    if (match.status !== "finished")
      return {
        ...base,
        k: "next",
        score: `${times.day(match.scheduledAt, now)}, ${times.clock(match.scheduledAt)}`,
      };
    if (match.sides.length > 2) return { ...base, k: "drew", score: place ?? "" };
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
      <div className="bx-way-top">
        <span className="bx-way-cap" id="bx-way-cap">
          <Route size={15} strokeWidth={2.4} aria-hidden />
          {ids.length} {kind === "team" ? "teams" : "players"}
          <small>pick one to see {kind === "team" ? "its" : "their"} way</small>
        </span>
        <div className="bx-way-pick" role="group" aria-labelledby="bx-way-cap">
          {ids.map((x) => {
            const side = sideOf(atlas, x);
            const mine = atlas.followsCompetitor(x);
            const out = routeOf(event, x).at(-1)?.fate.state === "out";
            // Every one named: a mark alone tells only those who know it, and a short tag only
            // those who know the team, so the full name unless it is long.
            return (
              <button
                key={x}
                type="button"
                aria-pressed={x === id}
                title={side.name}
                data-out={out ? "" : undefined}
                onClick={() => onPick(x === id ? undefined : x)}
              >
                <Disc side={side} size={24} />
                <span>{kind === "team" && side.name.length > 22 ? side.label : side.name}</span>
                {mine ? <Star size={12} data-mine="" aria-label="You follow" /> : null}
              </button>
            );
          })}
        </div>
      </div>
      {id ? (
        <section className="bx-way-card" aria-live="polite" aria-label={plainName(atlas, id)}>
          <div className="bx-way-top2">
            <Go to={{ kind, id }} className="bx-way-who">
              <Disc side={sideOf(atlas, id)} size={30} />
              <b>{plainName(atlas, id)}</b>
              <ChevronRight size={16} aria-hidden />
            </Go>
            <button
              type="button"
              className="bx-btn"
              data-k="quiet"
              data-s="sm"
              onClick={() => onPick(undefined)}
            >
              <X size={15} aria-hidden />
              Clear
            </button>
          </div>
          <div className="bx-way-legs">
            {legs.map((leg, i) => {
              const matches = leg.pool.matches
                .filter((m) => m.sides.some((s) => s.competitorId === id))
                .sort((x, y) => x.scheduledAt.localeCompare(y.scheduledAt))
                .map((m) => told(m, leg.pool));
              // Before a stage's first match nobody plays in it yet.
              const first = matches.every((m) => m.k === "next") ? matches[0] : undefined;
              const said =
                leg.fate.place ??
                (leg.said ||
                  (first
                    ? `Starts ${
                        times.dayKey(first.match.scheduledAt) === times.dayKey(now)
                          ? times.clock(first.match.scheduledAt)
                          : times.date(first.match.scheduledAt)
                      }`
                    : "Playing"));
              return (
                <Fragment key={leg.pool.key}>
                  {i ? <ArrowRight size={15} className="bx-way-go" aria-hidden /> : null}
                  <div className="bx-way-leg" data-k={leg.fate.state}>
                    {/* The stages in the card above are the way to a stage. */}
                    <div className="bx-way-h">
                      <span>{leg.step.name}</span>
                      <b>
                        {said}
                        <FateMark fate={leg.fate} />
                      </b>
                    </div>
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
                                {m.round ? <small title={m.roundName}>{m.round}</small> : null}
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
