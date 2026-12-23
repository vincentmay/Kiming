/**
 * How a competition is played, read from what is known of it.
 *
 * A source seldom says "this is a Swiss stage" or "these four broadcasts are one event". The
 * matches do: who met whom, in what order, at what record, and who turned up in the stage after.
 * These files read an event into the few shapes every competition is made of, so that a screen
 * can draw any of them the same way, whatever the game:
 *
 * - `tree`: elimination. Lose and you are out, or down a bracket. Single and double
 *   elimination, a group of four played as a small bracket, a match for third place, several
 *   brackets side by side that play for places.
 * - `records`: Swiss by record. Teams with the same record meet; so many wins go through, so
 *   many losses go out.
 * - `table`: standings. Everyone plays everyone, a league season, a Swiss counted in points.
 * - `duel`: one match between two, however many games it has.
 * - `heats`: more than two in a match, the first few of each go on.
 * - `list`: rounds and their pairings, where nothing more can be said.
 *
 * An event is `steps` in the order they are played. A step has one `pool` or several side by
 * side (groups). What happened to each competitor in a pool is its `fate`: through, out, or
 * still in it. Nothing here is guessed: a fate is said only where the matches show it.
 *
 * `read.ts` puts an event together, of the parts `units.ts` sorts into steps and the pools
 * `pools.ts` makes of them (with `tree.ts`, `records.ts` and `table.ts`); `fates.ts` says what
 * became of everyone, `route.ts` what one match decides and how one competitor came through.
 */
export { readEvent } from "./read.ts";
export { type Leg, poolOf, routeOf, type Stakes, stakesOf } from "./route.ts";
export { roundsOf, treeWinner } from "./tree.ts";
export type * from "./types.ts";
