import { ArrowUpRight, CircleHelp, ListOrdered, ScrollText } from "lucide-react";
import { CIRCUIT_STANDINGS, type Season } from "@bearing/domain/seasons";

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
