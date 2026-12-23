import { ArrowUpRight, CircleHelp, ListOrdered, ScrollText } from "lucide-react";
import {
  boardsOf,
  CIRCUIT_STANDINGS,
  type Season,
  seasonById,
  type StepRead,
} from "@bearing/domain/seasons";

/** What Kiming cannot know about the season, and where its rules are. */
export function Facts({ season }: { season: Season }) {
  const circuit = season.id.startsWith("chess-");
  if (!season.unknown?.length && !season.rules) return null;
  return (
    <>
      {/* One link needs no heading over it. */}
      {season.unknown?.length ? <h2 className="bx-h2">About</h2> : null}
      <div className="bx-panel bx-se-facts">
        {season.unknown?.map((line) => (
          <div key={line} className="bx-se-fact" data-k="unknown">
            <CircleHelp size={15} aria-hidden />
            <span>{line}</span>
          </div>
        ))}
        {circuit ? (
          <a href={CIRCUIT_STANDINGS} target="_blank" rel="noreferrer" className="bx-se-fact">
            <ListOrdered size={15} aria-hidden />
            <span>FIDE Circuit standings</span>
            <ArrowUpRight size={15} aria-hidden />
          </a>
        ) : null}
        {season.rules ? (
          <a href={season.rules} target="_blank" rel="noreferrer" className="bx-se-fact">
            <ScrollText size={15} aria-hidden />
            <span>Rules</span>
            <ArrowUpRight size={15} aria-hidden />
          </a>
        ) : null}
      </div>
    </>
  );
}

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
