import { ChevronRight } from "lucide-react";
import type { Match, Team } from "@bearing/domain";
import { CompareLink } from "~/parts/compare-link";
import { FollowButton } from "~/parts/follow/button";
import { Go } from "~/parts/go";
import { Disc } from "~/parts/marks/disc";
import { countryFact, Facts } from "~/parts/people/facts";
import { type Figure, Figures } from "~/parts/people/figures";
import { NowStrip } from "~/parts/people/now-strip";
import { CardSky, light } from "~/ui/sky/sky";
import { TopCard } from "~/ui/sky/top-card";
import type { Board } from "~/view/board";
import { orgIdOfTeam, useOrgWorld } from "~/view/orgs";
import { sideOf } from "~/view/side";

/** The team's top card: who they are, how they stand, and what they play now or next. */
export function TeamCard({
  team,
  figs,
  live,
  front,
  board,
}: {
  team: Team;
  figs: Figure[];
  live: boolean;
  front: Match | undefined;
  board: Board;
}) {
  const side = sideOf(board.atlas, team.id);
  return (
    <TopCard className="bx-stage" data-live={live ? "" : undefined}>
      <CardSky />
      <div className="bx-ent-in">
        <div className="bx-eh">
          <span className="bx-pp-mark" {...light(side.color, 620, 1)}>
            <Disc side={side} size={84} />
          </span>
          <div>
            <h1>{team.name}</h1>
            <Facts
              facts={[
                { label: "Game", value: board.atlas.discipline(team.discipline).name },
                countryFact(team.country),
                !!team.region && { label: "Region", value: team.region },
                !!team.founded && { label: "Founded", value: team.founded },
              ]}
            />
            <House team={team} board={board} />
          </div>
          <Figures figs={figs} />
          <div className="bx-eh-acts">
            <FollowButton follow={{ kind: "team", id: team.id }} name={team.name} />
            <CompareLink a={team.id} />
          </div>
        </div>
        {front ? (
          <NowStrip match={front} board={board} subject={team.id} />
        ) : (
          <p className="bx-enow-none">No match scheduled</p>
        )}
      </div>
    </TopCard>
  );
}

/** The organisation the team plays for, with its teams in the other games. */
function House({ team, board: { atlas } }: { team: Team; board: Board }) {
  const { org, teams } = useOrgWorld(atlas, orgIdOfTeam(atlas, team));
  const siblings = teams.filter((t) => t.id !== team.id);
  // An organisation of one team is the team: it is named only where it has more to show.
  if (!org || (!siblings.length && !org.colors)) return null;
  return (
    <p className="bx-pp-also">
      <Go to={{ kind: "organization", id: org.id }}>
        {/* The organisation often has the team's own name, or nearly ("Team Vitality"): say what
            the way leads to. */}
        {org.name.includes(team.name) ? `All ${team.name} teams` : org.name}
        <ChevronRight size={14} aria-hidden />
      </Go>
      {siblings.length ? "Also plays" : null}
      {siblings.map((s) => (
        <Go key={s.id} to={{ kind: "team", id: s.id }}>
          {atlas.discipline(s.discipline).short}
          <ChevronRight size={14} aria-hidden />
        </Go>
      ))}
    </p>
  );
}
