import {
  boardsOf,
  type Season,
  seasonById,
  type SeasonRead,
  type StepRead,
} from "@bearing/domain/seasons";

/** The seasons whose places fill these boards, besides the season itself. */
export function feeding(season: Season, book: readonly Season[]): Season[] {
  const ids = new Set<string>();
  for (const { season: owner, board } of boardsOf(season, book)) {
    ids.add(owner.id);
    for (const slot of board.slots)
      if ("step" in slot.fill) ids.add(slot.fill.step.slice(0, slot.fill.step.lastIndexOf("/")));
  }
  ids.delete(season.id);
  return [...ids].flatMap((id) => seasonById(id, book) ?? []);
}

/** The one event a short season is about, once it has begun. */
export function soleEvent(steps: StepRead[]): string | undefined {
  const held = steps.filter((s) => s.events.length);
  const one = held[0];
  return steps.length <= 2 &&
    held.length === 1 &&
    one!.events.length === 1 &&
    one!.state !== "later"
    ? one!.events[0]!.id
    : undefined;
}

const known = (s: StepRead) => !s.rule.hidden && (s.places.size > 0 || s.events.length > 0);

/**
 * The step a season opens on: the one it is at. A season that is over opens on its own last step
 * with results: a league's on its playoffs, not on the World Championship its teams went on to.
 */
export function opensOn({ season, steps, at }: SeasonRead): number {
  if (!steps.every((s) => s.rule.hidden || s.state === "done")) return at;
  const own =
    season.game === "multi" ? -1 : steps.findLastIndex((s) => known(s) && !s.rule.international);
  const last = own >= 0 ? own : steps.findLastIndex(known);
  return last >= 0 ? last : at;
}
