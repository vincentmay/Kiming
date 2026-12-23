import { ChevronRight } from "lucide-react";
import type { CSSProperties } from "react";
import type { Team } from "@bearing/domain";
import { Go } from "~/parts/go";
import { Disc } from "~/parts/marks/disc";
import { fact, Meta } from "~/ui/facts";
import type { Board } from "~/view/board";
import { rankingLabel, rankOf } from "~/view/ranking/systems";
import { sideOf } from "~/view/side";

/**
 * Where a team stands in its game: Kiming's rating first (R1), the same measure for every team
 * of the organisation; else the ranking somebody else keeps.
 */
function standingOf(board: Board, team: Team, place: number | undefined) {
  if (place) return { n: place, label: "Kiming rating", kiming: true };
  const rank = rankOf(board.atlas, team.discipline, team.id);
  if (rank) return { n: rank, label: rankingLabel(board.atlas, team.discipline), kiming: false };
  return undefined;
}

/** A team of the organisation as a card: its game, and where it stands there. */
export function TeamCard({ team, board, at }: { team: Team; board: Board; at?: number }) {
  const { atlas } = board;
  const side = sideOf(atlas, team.id);
  const d = atlas.discipline(team.discipline);
  const place = standingOf(board, team, at);
  return (
    <Go
      to={{ kind: "team", id: team.id }}
      className="bx-og-card"
      style={{ "--og-c": side.color } as CSSProperties}
    >
      <Disc side={side} size={48} />
      <span className="bx-og-ct">
        <b>{d.name}</b>
        <Meta facts={[fact.lead(team.name), team.region]} />
      </span>
      {place ? (
        <span className="bx-pp-out">
          <b>#{place.n}</b>
          <small>{place.label}</small>
        </span>
      ) : (
        <ChevronRight size={18} aria-hidden className="bx-og-chev" />
      )}
    </Go>
  );
}
