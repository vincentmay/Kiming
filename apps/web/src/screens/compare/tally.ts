import type { DisciplineId, Match } from "@bearing/domain";
import type { Board } from "~/view/board";
import type { Tally } from "./duel";
import { type Met, tallyOf } from "./meetings";
import type { LaneGame } from "./players";
import { sharedRaces } from "./races";
import type { Subject } from "./subject";

/**
 * How often each of the two came out ahead: of teams and chess players over their meetings, of
 * drivers over the races both drove, since one field has no games against each other, of other
 * players over the games they played on opposite sides.
 */
export function tallyBetween(
  board: Board,
  A: Subject,
  B: Subject,
  { met, lane, matches }: { met: Met[]; lane: LaneGame[]; matches: Match[] },
): Tally {
  const unit = (n: number, one: string, many: string) => (n === 1 ? one : many);
  const teams = A.kind === "team";
  if (A.game === "trackmania") {
    const shared = sharedRaces(board, matches, A.id, B.id);
    const n = shared.length;
    const a = shared.filter((x) => x.places[0] < x.places[1]).length;
    const word = teams ? unit(n, "meeting", "meetings") : unit(n, "race", "races");
    return { n, a, b: n - a, unit: word };
  }
  if (teams) return { ...tallyOf(met), unit: unit(met.length, "meeting", "meetings") };
  if (A.game === "chess") return { ...tallyOf(met), unit: unit(met.length, "game", "games") };
  const words = board.atlas.discipline(A.game as DisciplineId).unit;
  return {
    n: lane.length,
    a: lane.filter((g) => g.won === 0).length,
    b: lane.filter((g) => g.won === 1).length,
    unit: unit(lane.length, words.one, words.many).toLowerCase(),
  };
}
