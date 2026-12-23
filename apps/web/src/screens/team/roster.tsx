import type { Atlas, Player, Stint, Team, Tenure } from "@bearing/domain";
import { useTeamHistory } from "~/data/rosters";
import { PersonRow } from "~/parts/people/person-row";
import { SquadSection } from "~/parts/roster/squad";
import type { Board } from "~/view/board";
import { formOf } from "~/view/form";
import { lineupOf, membersOnly, peopleOf, withStintDates } from "~/view/lineup";
import { sinceOf } from "~/view/since";
import { spellStart, unknownStarts } from "~/view/tenure";

/** The stints at hand as a roster history, until that has arrived or where there is none. */
const fromStints = (atlas: Atlas, team: Team): Tenure[] =>
  atlas.stints(team.id).flatMap((s) => {
    if (!s.from) return [];
    // The line-up's day is a join only where Leaguepedia dates it; Valve's is the first match of
    // the run.
    const by = s.fromBy ?? (team.discipline === "cs2" ? "valve" : "leaguepedia");
    return [
      {
        id: s.id,
        team: s.teamId,
        player: s.playerId,
        game: team.discipline,
        role: s.role,
        ...(by === "leaguepedia"
          ? { from: s.from, fromBy: "leaguepedia" as const }
          : { first: s.from, firstBy: "valve" as const }),
        to: s.to,
        sources: [],
      },
    ];
  });

/** Who is in the team, and who has been. */
export function useRoster(atlas: Atlas, team: Team) {
  const roster = useTeamHistory(atlas, team.id);
  const history = roster.tenures.length
    ? membersOnly(roster.tenures, roster.squad)
    : fromStints(atlas, team);
  const tenures = withStintDates(history, atlas.stints(team.id), team.discipline);
  return {
    /** The world with these people in it. */
    atlas: roster.atlas,
    /** The roster as Leaguepedia has it now (League only), its moves told with it. */
    squad: roster.squad,
    moves: roster.moves,
    tenures,
    // A first match on the day the records begin is no join: the moves leave it out, and the
    // chart fades the stretch in from before.
    unknown: unknownStarts(tenures, roster.moves),
    unknownMoves: unknownStarts(history, roster.moves),
  };
}

export type TeamRoster = ReturnType<typeof useRoster>;

/** The team's people now, each with how long they have been in it and their form. */
export function Roster({ team, roster, board }: { team: Team; roster: TeamRoster; board: Board }) {
  const { atlas, now } = board;
  const all = atlas.matchesFor(team.id);
  const unit = atlas.discipline(team.discipline).unit.many.toLowerCase();
  // League: as Leaguepedia has it, contracts and announcements with it. Elsewhere as the events'
  // source lists it; no free source says more.
  if (roster.squad)
    return (
      <SquadSection
        squad={roster.squad}
        atlas={roster.atlas}
        team={team.id}
        now={now}
        form={(id) => formOf(all, id, unit)}
      />
    );
  const { playing, bench, staff } = lineupOf(peopleOf(roster.atlas, team.id, roster.squad), all);
  if (!playing.length && !bench.length && !staff.length) return null;
  const { tenures, unknown } = roster;
  const row = ({ player, stint }: { player: Player; stint: Stint }) => {
    const t = tenures.find((x) => x.player === player.id && !x.to);
    const first = spellStart(tenures, t);
    return (
      <PersonRow
        key={player.id}
        atlas={atlas}
        player={player}
        stint={stint}
        since={sinceOf(
          stint,
          team.discipline,
          t,
          !!t && unknown.has(t.id),
          first && { first, unknown: unknown.has(first.id) },
        )}
        form={formOf(all, player.id, unit)}
      />
    );
  };
  return (
    <>
      <h2 className="bx-h2">Roster</h2>
      <div className="bx-sq">
        {(
          [
            // The line-up needs no name of its own under "Roster".
            ["", playing],
            ["Substitutes", bench],
            ["Staff", staff],
          ] as const
        ).map(([label, list]) =>
          list.length ? (
            <div key={label} className="bx-panel">
              {label ? <h3 className="bx-mv-h">{label}</h3> : null}
              {list.map(row)}
            </div>
          ) : null,
        )}
      </div>
    </>
  );
}
