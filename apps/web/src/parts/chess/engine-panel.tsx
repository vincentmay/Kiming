import { type CSSProperties, type PointerEvent, useMemo, useState } from "react";
import { fact, Meta } from "~/ui/facts";
import { chances, said, written } from "./judge";
import type { Judged } from "./judged";
import { type Walk, numbered } from "./walk";

/**
 * The judgement through the game as a line and the ground under it, where most of its moves
 * have one: a move without breaks the line rather than carry on the last figure. With too few
 * there is no graph.
 */
function curveOf(judged: (number | undefined)[]): { line: string; area: string } | undefined {
  const known = judged.filter((v) => v !== undefined).length;
  if (judged.length < 3 || known < judged.length * 0.6) return undefined;
  const runs: string[][] = [];
  judged.forEach((v, i) => {
    if (v === undefined) return;
    if (!i || judged[i - 1] === undefined) runs.push([]);
    runs.at(-1)!.push(`${i},${(20 - chances(v) * 19).toFixed(2)}`);
  });
  const ends = (run: string[]) => [run[0]!, run.at(-1)!].map((p) => p.split(",")[0]);
  return {
    line: runs.map((run) => `M${run.join("L")}`).join(""),
    area: runs.map((run) => `M${ends(run)[0]},20L${run.join("L")}L${ends(run)[1]},20Z`).join(""),
  };
}

/** The judgement through the whole game, which can be pointed at to go to a move. */
function Graph({ walk, judged }: { walk: Walk; judged: (number | undefined)[] }) {
  const { plies, base, go } = walk;
  const curve = useMemo(() => curveOf(judged), [judged]);
  /** The move the pointer rests on, said beside it before it is pressed. */
  const [rests, setRests] = useState<number>();
  if (!curve) return null;
  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const part = Math.max(0, Math.min(1, (event.clientX - box.left) / box.width));
    const index = Math.round(part * (judged.length - 1));
    if (event.pointerType === "mouse") setRests(index);
    if (event.type !== "pointermove" || event.buttons === 1) go(index + 1);
  };
  const here = Math.min(base, judged.length) - 1;
  return (
    <div className="bx-evalwrap">
      <svg
        className="bx-evalgraph"
        viewBox={`0 0 ${judged.length - 1} 40`}
        preserveAspectRatio="none"
        onPointerDown={pick}
        onPointerMove={pick}
        onPointerLeave={() => setRests(undefined)}
        role="img"
        aria-label="The engine's judgement through the game; point at it to go to a move"
      >
        <path data-area="" d={curve.area} />
        <path data-line="" d={curve.line} />
        {base > 0 ? <line data-at="" x1={here} x2={here} y1="0" y2="40" /> : null}
        {rests !== undefined ? <line data-over="" x1={rests} x2={rests} y1="0" y2="40" /> : null}
      </svg>
      {rests !== undefined && plies[rests] ? (
        <span
          className="bx-evaltip"
          style={{ "--at": rests / Math.max(1, judged.length - 1) } as CSSProperties}
          aria-hidden
        >
          {numbered(rests, true)} {plies[rests].san}
          {judged[rests] === undefined ? null : <b>{written(judged[rests])}</b>}
        </span>
      ) : null}
    </div>
  );
}

/** The bar beside the board: how much of it is White's. */
export function EvalBar({ engine, turned }: { engine: Judged; turned: boolean }) {
  const { now, judgement } = engine;
  return (
    <div
      className="bx-eval"
      data-turned={turned ? "" : undefined}
      data-ahead={now >= 0 ? "white" : "black"}
      data-thinking={judgement?.thinking ? "" : undefined}
      style={{ "--w": `${50 + 50 * chances(now)}%` } as CSSProperties}
      role="img"
      aria-label={`The engine's judgement: ${written(now)} for ${now >= 0 ? "White" : "Black"}`}
    >
      <i />
    </div>
  );
}

/** What the engine says of the position: a figure, words, the line it expects, and the graph. */
export function EnginePanel({ engine, walk }: { engine: Judged; walk: Walk }) {
  const { judgement, now, mated, expected } = engine;
  return (
    <>
      <div className="bx-cap" data-part="engine">
        <span>The engine</span>
        {judgement && !mated ? (
          <Meta
            facts={[
              fact.lead(judgement.by === "Stockfish" ? "Stockfish 19" : "Lichess"),
              `Depth ${judgement.depth}`,
            ]}
          />
        ) : null}
      </div>
      <div className="bx-engine" data-part="engine" data-ahead={now >= 0 ? "white" : "black"}>
        <div className="bx-engine-top">
          {mated ? null : <b className="bx-num">{written(now)}</b>}
          <span>{said(now)}</span>
        </div>
        {!mated && (expected.length || !judgement) ? (
          <span className="bx-engine-line">
            {expected.length ? (
              expected.map((ply, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => walk.explore(expected.slice(0, i + 1))}
                  title="Play this line on the board"
                >
                  <i>{numbered(walk.played + i, i === 0)}</i>
                  {ply.san}
                </button>
              ))
            ) : (
              <span className="bx-engine-wait">Looking at the position…</span>
            )}
          </span>
        ) : null}
        <Graph walk={walk} judged={engine.judged} />
      </div>
    </>
  );
}
