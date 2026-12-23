import { ArrowUpRight } from "lucide-react";
import type { Match } from "@bearing/domain";
import { PersonRow } from "~/parts/people/person-row";
import { SquadMoveRow, wikiPage } from "~/parts/roster/squad";
import { formOf } from "~/view/form";
import { newsOf, type Place } from "./place";

/** What has been announced of the player lately. */
export function Announced({ place, now }: { place: Place; now: number }) {
  const news = newsOf(place, now);
  const [latest] = news;
  if (!latest) return null;
  return (
    <>
      <h2 className="bx-h2">
        Announced
        <a href={wikiPage(latest.page)} target="_blank" rel="noreferrer" className="bx-sq-src">
          Leaguepedia
          <ArrowUpRight size={14} aria-hidden />
        </a>
      </h2>
      <div className="bx-panel bx-sq">
        {news.map((m) => (
          <SquadMoveRow
            key={m.id}
            move={m}
            atlas={place.career.atlas}
            team={m.team}
            now={now}
            showTeam
          />
        ))}
      </div>
    </>
  );
}

/** The others of their team, each with their form in its matches. */
export function Mates({
  place,
  matches,
  unit,
}: {
  place: Place;
  matches: Match[];
  /** What the game calls its games: "maps". */
  unit: string;
}) {
  if (!place.mates.length) return null;
  return (
    <>
      <h2 className="bx-h2">Team-mates</h2>
      <div className="bx-panel">
        {place.mates.map(({ player, stint }) => (
          <PersonRow
            key={player.id}
            atlas={place.atlas}
            player={player}
            stint={stint}
            form={formOf(matches, player.id, unit)}
          />
        ))}
      </div>
    </>
  );
}
