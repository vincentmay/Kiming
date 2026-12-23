import { ChevronRight } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import type { Player } from "@bearing/domain";
import { CLUB_ORGS, orgOfPlayer } from "@bearing/domain/seasons";
import { CompareLink } from "~/parts/compare-link";
import { FollowButton } from "~/parts/follow/button";
import { Go } from "~/parts/go";
import { Role } from "~/parts/marks/champion";
import { Disc } from "~/parts/marks/disc";
import { countryFact, Facts } from "~/parts/people/facts";
import { Figures } from "~/parts/people/figures";
import { NowStrip } from "~/parts/people/now-strip";
import { ChessIdle } from "~/parts/ratings/marks";
import { contractChip } from "~/parts/roster/squad";
import { CardSky } from "~/ui/sky/sky";
import { TopCard } from "~/ui/sky/top-card";
import type { Board } from "~/view/board";
import { memberOf, sideOf } from "~/view/side";
import { ageFact, Face } from "./facts";
import type { Matches } from "./matches";
import type { Place } from "./place";

/** The player's top card: who they are, whom they play for, how they stand, what they play now. */
export function PlayerCard({
  player,
  place,
  matches,
  figs,
  board,
}: {
  player: Player;
  place: Place;
  matches: Matches;
  figs: ComponentProps<typeof Figures>["figs"];
  board: Board;
}) {
  const { atlas, now } = board;
  const { team, stint, career } = place;
  // A player in a team, or signed to an organisation, wears its colour with their own beside
  // it; someone who plays for nobody wears their own pair.
  const side = {
    ...memberOf(atlas, player.id, team?.id),
    name: player.handle,
    short: player.handle.slice(0, 2).toUpperCase(),
  };
  // The second light of the card: the player's own colour beside their house's, or the second
  // of their own pair.
  const second = side.own !== side.color ? side.own : atlas.signature(player).secondary;
  const role = stint?.role || player.role;
  // How their contract with the team stands, as Leaguepedia has it (League only).
  const member = team ? career.places.find((p) => p.team === team.id)?.member : undefined;
  const contract = member ? contractChip(member, now) : undefined;
  return (
    <TopCard className="bx-stage" data-live={matches.live.length ? "" : undefined}>
      <CardSky />
      <div className="bx-ent-in">
        <div className="bx-eh">
          <Face side={side} second={second} />
          <div>
            <h1>{player.handle}</h1>
            {player.name || player.title ? (
              <p className="bx-pp-real">
                {player.title ? <span className="bx-pp-badge">{player.title}</span> : null}
                {player.name}
              </p>
            ) : null}
            <Facts
              facts={[
                { label: "Game", value: atlas.discipline(player.discipline).name },
                countryFact(player.country),
                ageFact(player.born, now),
                !!role && { label: "Role", value: <Role role={role} /> },
                !!contract && { label: "Contract", value: contract.text },
              ]}
            />
            {player.discipline === "chess" ? (
              <>
                <Club player={player} board={board} />
                <ChessIdle pid={player.id} />
              </>
            ) : null}
            <TeamLine place={place} board={board} />
          </div>
          <Figures figs={figs.slice(0, 3)} />
          <div className="bx-eh-acts">
            <FollowButton follow={{ kind: "player", id: player.id }} name={player.handle} />
            <CompareLink a={player.id} />
          </div>
        </div>
        {matches.front ? (
          <NowStrip match={matches.front} board={board} subject={team?.id ?? player.id} />
        ) : (
          <p className="bx-enow-none">No match scheduled</p>
        )}
      </div>
    </TopCard>
  );
}

/** The organisation a chess player has signed with: said as that, and the way to it. */
function Club({ player, board }: { player: Player; board: Board }): ReactNode {
  const id = orgOfPlayer(player);
  const club =
    board.atlas.world.organizations.find((o) => o.id === id) ?? CLUB_ORGS.find((o) => o.id === id);
  return club ? (
    <Go to={{ kind: "organization", id: club.id }} className="bx-pp-team bx-pl-club">
      <i aria-hidden style={{ background: club.colors.primary }} />
      <span>Plays for</span>
      <b>{club.name}</b>
      <ChevronRight size={15} aria-hidden />
    </Go>
  ) : null;
}

function TeamLine({ place: { team, since }, board }: { place: Place; board: Board }) {
  if (!team) return null;
  const side = sideOf(board.atlas, team.id);
  return (
    <Go to={{ kind: "team", id: team.id }} className="bx-pp-team">
      <Disc side={side} size={24} />
      <b>{side.name}</b>
      {since ? <span>{since}</span> : null}
      <ChevronRight size={15} aria-hidden />
    </Go>
  );
}
