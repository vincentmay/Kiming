import { Fragment, useMemo } from "react";
import type { Match } from "@bearing/domain";
import {
  CHESS_LIVE_MODEL,
  chessChance,
  liveRating,
  ownLive,
  type Speed,
} from "@bearing/domain/predict";
import type { FidePlayer } from "~/data/fide";
import { useChessLive } from "~/data/live-rating";
import type { Board } from "~/view/board";
import { ChanceRow, Duel, Heads } from "./duel";
import { HeadToHead } from "./head-to-head";
import { half, type Met } from "./meetings";
import { shortDay, type Subject } from "./subject";

/** A time control as FIDE's lists are named. */
const CONTROL: Record<Speed, string> = { standard: "Classical", rapid: "Rapid", blitz: "Blitz" };

// ---------------------------------------------------------------------------------------------
// Chess players

export function ChessCompare({
  board,
  A,
  B,
  met,
  hide,
  fide,
  matches,
}: {
  board: Board;
  A: Subject;
  B: Subject;
  met: Met[];
  hide: boolean;
  fide: [FidePlayer | null, FidePlayer | null];
  matches: [Match[], Match[]];
}) {
  const { atlas } = board;
  const own = [A.id, B.id].map((id) => atlas.player(id));
  const { states } = useChessLive(useMemo(() => [A.id, B.id], [A.id, B.id]));
  // FIDE's list in a control, by way of Lichess; classical also as the event gives it.
  const listed = (i: 0 | 1, speed: Speed) =>
    fide[i]?.ratings.find((r) => r.label === CONTROL[speed])?.value ??
    (speed === "standard" && own[i]?.rating?.system === "FIDE"
      ? own[i]!.rating!.value
      : states.get(i ? B.id : A.id)?.[speed]?.base);
  // Kiming's live rating in a control, only where Kiming keeps one for the player there.
  const live = (i: 0 | 1, speed: Speed) => {
    const state = states.get(i ? B.id : A.id);
    return state && !hide ? ownLive(state, speed) : undefined;
  };
  const fideOf = (i: 0 | 1, speed: Speed) => {
    const [own, list] = [live(i, speed), listed(i, speed)];
    return own !== undefined && list !== undefined && Math.round(own) !== list
      ? `FIDE ${list}`
      : undefined;
  };
  // The chances of one classical game, as a game's page works them out (M4): from both live
  // ratings, FIDE's list standing in where Kiming has no row yet; who has White is not known.
  const la = liveRating(states.get(A.id) ?? {}, "standard", listed(0, "standard"));
  const lb = liveRating(states.get(B.id) ?? {}, "standard", listed(1, "standard"));
  const odds =
    la !== undefined && lb !== undefined
      ? chessChance(la, lb, "standard", undefined, CHESS_LIVE_MODEL)
      : undefined;
  const born = [fide[0]?.born, fide[1]?.born];
  // Points from the games Kiming keeps: a win one, a draw a half.
  const scored = ([0, 1] as const).map((i) => {
    const id = i ? B.id : A.id;
    let points = 0;
    let games = 0;
    for (const m of matches[i]) {
      const me = m.sides.findIndex((s) => s.competitorId === id);
      // Single games only: a long match of blitz against one opponent would outweigh them all.
      if (me < 0 || m.sides.length !== 2 || m.bestOf > 1) continue;
      for (const g of m.games) {
        if (g.status !== "finished" || g.winner === undefined) continue;
        games++;
        points += g.winner === "draw" ? 0.5 : g.winner === me ? 1 : 0;
      }
    }
    const first = matches[i].at(-1)?.scheduledAt;
    return { points, games, first };
  });
  const firstOf = [scored[0]!.first, scored[1]!.first].filter((x): x is string => !!x).sort()[0];
  const titles = [own[0]?.title ?? fide[0]?.title, own[1]?.title ?? fide[1]?.title];
  return (
    <>
      <HeadToHead board={board} A={A} B={B} met={met} hide={hide} />
      <h2 className="bx-h2">Side by side</h2>
      <div className="bx-panel bx-cmp-pad">
        <Heads A={A} B={B} />
        {(["standard", "rapid", "blitz"] as const).map((speed) => (
          <Fragment key={speed}>
            {/* The live figure, with FIDE's own under it where the games since have moved it. */}
            <Duel
              label={
                <>
                  {CONTROL[speed]}
                  <span className="bx-cmp-sys">
                    {fideOf(0, speed) || fideOf(1, speed) ? "Kiming live" : "FIDE"}
                  </span>
                </>
              }
              a={live(0, speed) ?? listed(0, speed)}
              b={live(1, speed) ?? listed(1, speed)}
              show={(n) => Math.round(n)}
              sub={[fideOf(0, speed), fideOf(1, speed)]}
            />
            {speed === "standard" && odds && !hide ? (
              <ChanceRow
                label="Kiming's chances in a classical game"
                win={odds.win}
                draw={odds.draw}
                chess
              />
            ) : null}
          </Fragment>
        ))}
        {titles[0] || titles[1] ? (
          <div className="bx-cmp-duel" data-plain="">
            <span className="bx-cmp-fig">
              <b>{titles[0] ?? "–"}</b>
            </span>
            <span className="bx-cmp-mid">
              <small>Title</small>
            </span>
            <span className="bx-cmp-fig" data-end="">
              <b>{titles[1] ?? "–"}</b>
            </span>
          </div>
        ) : null}
        <Duel label="Born" a={born[0]} b={born[1]} plain />
        {hide ? null : (
          <Duel
            label={firstOf ? `Score in games since ${shortDay(firstOf)}` : "Score"}
            a={scored[0]!.games ? scored[0]!.points / scored[0]!.games : undefined}
            b={scored[1]!.games ? scored[1]!.points / scored[1]!.games : undefined}
            show={(n) => `${Math.round(n * 100)}%`}
            sub={[
              scored[0]!.games ? `${half(scored[0]!.points)}/${scored[0]!.games}` : undefined,
              scored[1]!.games ? `${half(scored[1]!.points)}/${scored[1]!.games}` : undefined,
            ]}
          />
        )}
      </div>
    </>
  );
}
