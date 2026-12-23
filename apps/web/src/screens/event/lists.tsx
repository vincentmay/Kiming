import { noonOf } from "@bearing/domain/days";
import { MatchRow } from "~/parts/rows/match-row";
import { RoundLine } from "~/parts/rows/round-line";
import { useFold } from "~/ui/kept";
import { ShowAll } from "~/ui/show-all";
import type { Board } from "~/view/board";
import { Past } from "./past";
import { listsOf, NEXT, type Step, type Whole } from "./whole";

/** Under the stage: what is on now and next, and the rounds of its table that are played. */
export function EventLists({
  whole,
  step,
  board,
}: {
  whole: Whole;
  step: Step | undefined;
  board: Board;
}) {
  const [all, setAll] = useFold("next");
  const { lines, onNow, past, unpaired } = listsOf(board.atlas, board.now, whole, step);
  // A first round of eight is shown as its first few until the rest is asked for.
  const long = lines.length > NEXT + 2;
  const title =
    onNow && lines.length === 1
      ? // A round folded into one line says its own name there.
        lines[0]!.length > 6
        ? "On now"
        : onNow.name
      : whole.live.length > 1
        ? "On now and next"
        : "Next";
  return (
    <>
      {lines.length ? (
        <>
          <h2 className="bx-h2">{title}</h2>
          <div className="bx-rows">
            {(long && !all ? lines.slice(0, NEXT) : lines).map((ms) =>
              ms.length > 6 ? (
                <RoundLine key={ms[0]!.id} matches={ms} board={board} inEvent day />
              ) : (
                ms.map((m) => <MatchRow key={m.id} match={m} board={board} day inEvent />)
              ),
            )}
          </div>
          {long ? (
            <ShowAll open={all} onChange={setAll} count={lines.length} what="matches" />
          ) : null}
        </>
      ) : null}
      {unpaired ? (
        <>
          <h2 className="bx-h2">Next</h2>
          <p className="bx-e-empty">
            {/* The last round is played on the last day; of the others no time is known. */}
            {unpaired.id === step?.pools[0]?.stage.rounds.at(-1)?.id
              ? `${unpaired.name}, ${board.times.day(noonOf(whole.end), board.now)}`
              : unpaired.name}
            : the pairings are not out yet.
          </p>
        </>
      ) : null}
      {past.length ? <Past rounds={past} board={board} /> : null}
    </>
  );
}
