import type { Infer } from "convex/values";
import { match, tournament } from "../validators";

type TimeControl = Infer<typeof tournament>["timeControl"];

/** The event's time control as read now, with the games' clock read before where this look has none. */
export function timeControlKept(
  fresh: TimeControl,
  before: TimeControl,
): { timeControl?: NonNullable<TimeControl> } {
  const clock = fresh?.clock ?? before?.clock;
  const whole = { ...before, ...fresh, ...(clock && { clock }) };
  return Object.keys(whole).length ? { timeControl: whole } : {};
}

/** The source's id of a game: of a match by where it is kept, of a board by the row's own. */
export const gameIdOf = (row: Infer<typeof match>, game: Infer<typeof match>["games"][number]) =>
  game.ref?.split("/")[1] ?? row.id.replace(/^lichess-/, "");
