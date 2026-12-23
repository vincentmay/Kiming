import type { Match } from "@bearing/domain";
import { RoundLine } from "~/parts/rows/round-line";
import { useFold } from "~/ui/kept";
import { ShowAll } from "~/ui/show-all";
import type { Board } from "~/view/board";
import { DAY } from "@bearing/domain/days";

/** Rounds played that are listed before the rest is asked for. */
const PAST = 5;

/** A round its source gives for a whole season ("Opening", 90 matches over two months), by week. */
export function byWeek(matches: Match[], now: number): Match[][] {
  const at = (m: Match) => Date.parse(m.scheduledAt);
  const sorted = [...matches].sort((a, b) => at(a) - at(b));
  if (sorted.length < 2 || at(sorted.at(-1)!) - at(sorted[0]!) < 8 * DAY) return [matches];
  const weeks = new Map<string, Match[]>();
  for (const m of sorted) {
    const key = isoWeek(at(m));
    weeks.set(key, [...(weeks.get(key) ?? []), m]);
  }
  return [...weeks.values()].filter((ms) => at(ms[0]!) <= now);
}

/** The Monday of a day's week. */
function isoWeek(at: number): string {
  const day = new Date(at);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

/** The rounds that are played, a line each, which opens to its games. */
export function Past({
  rounds,
  board,
}: {
  rounds: { matches: Match[]; name?: string }[];
  board: Board;
}) {
  const [all, setAll] = useFold("past");
  const long = rounds.length > PAST + 2;
  // One round its source gives for a whole stage, taken week by week.
  const of = rounds.map((r) => board.atlas.roundOf(r.matches[0]!)?.name);
  const weekly = rounds.length > 1 && !rounds[0]!.name && new Set(of).size === 1;
  return (
    <>
      <h2 className="bx-h2">{weekly ? "Matches played" : "Rounds played"}</h2>
      <div className="bx-rows">
        {(long && !all ? rounds.slice(0, PAST) : rounds).map(({ matches: ms, name }, i) => (
          <RoundLine
            key={ms[0]!.id}
            matches={ms}
            board={board}
            inEvent
            day
            name={weekly ? `Week ${rounds.length - i}` : name}
          />
        ))}
      </div>
      {long ? (
        <ShowAll
          open={all}
          onChange={setAll}
          count={rounds.length}
          what={weekly ? "weeks" : "rounds"}
        />
      ) : null}
    </>
  );
}
