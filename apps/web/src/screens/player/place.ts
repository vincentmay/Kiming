import type { Atlas, CareerEvent, Player, Stint, Team, Tenure } from "@bearing/domain";
import { DAY, isoDay } from "@bearing/domain/days";
import { type LeagueCareer, useLeagueCareer } from "~/data/careers";
import { useCareer, useTeamHistory } from "~/data/rosters";
import { lineupOf, type Person, peopleOf, withStintDates } from "~/view/lineup";
import { sinceOf, sinceWords } from "~/view/since";
import { startDay, startUnknown } from "~/view/tenure";
import { withheldOf } from "~/viewer/hidden-scores";
import { leftOn, withLeaves } from "./career-seasons";

type Career = ReturnType<typeof useCareer>;

/** Where a player plays, and where they have played before. */
export interface Place {
  career: Career;
  /** A League player's whole career, where the store has it from Leaguepedia. */
  league?: LeagueCareer;
  /** The world with the people of their team in it. */
  atlas: Atlas;
  stint?: Stint;
  team?: Team;
  tenures: Tenure[];
  /** The day Leaguepedia's career dates the join of the stretch going on, renames and all (T1
      since SK Telecom T1). */
  joined?: string;
  /** Since when they are in the team ("since March 2024"), as far as it is known. */
  since?: string;
  /** Their team-mates in the order of the team's own page: the line-up by position, then the
      substitutes, then the staff. */
  mates: Person[];
}

export function usePlace(atlas: Atlas, player: Player): Place {
  const career = useCareer(atlas, player.id);
  const league = withLeaves(
    useLeagueCareer(atlas, player.id, player.discipline).career,
    career.places,
  );
  // The team they are in: the events' own source lists a guest for a day as well, so where the
  // squads are kept (League) those decide.
  const listed = atlas.world.stints.find((s) => s.playerId === player.id && !s.to);
  const kept = career.places.find((p) => p.member);
  const home = useTeamHistory(
    atlas,
    player.discipline === "lol" ? (kept?.team ?? listed?.teamId) : undefined,
  );
  const stint: Stint | undefined =
    kept?.member && listed?.teamId !== kept.team
      ? {
          id: `squad-${kept.member.page}`,
          playerId: player.id,
          teamId: kept.team,
          role: kept.member.role ?? "",
          ...(kept.member.since && { from: kept.member.since, fromBy: "leaguepedia" as const }),
        }
      : listed;
  const team = stint ? (atlas.team(stint.teamId) ?? home.atlas.team(stint.teamId)) : undefined;
  const joined = team
    ? league?.spans.find((s) => !s.to && s.from && (s.team === team.id || s.current))?.from
    : undefined;
  // A League stretch the records show only from their first day begins where Leaguepedia dates
  // the join, as on the team's page.
  const tenures = withStintDates(career.tenures, stint ? [stint] : [], player.discipline).map(
    (t) => {
      const to = t.to || t.team === team?.id ? undefined : leftOn(career.places, t.team);
      return to && to > (startDay(t) ?? "") ? { ...t, to } : t;
    },
  );
  const squad = team
    ? lineupOf(peopleOf(home.atlas, team.id, home.squad), atlas.matchesFor(team.id))
    : undefined;
  return {
    career,
    league,
    atlas: home.atlas,
    stint,
    team,
    tenures,
    joined,
    since: joined ? sinceWords(joined) : stint && sinceIn(stint, team, tenures, player),
    mates: squad
      ? [...squad.playing, ...squad.bench, ...squad.staff].filter((r) => r.player.id !== player.id)
      : [],
  };
}

function sinceIn(stint: Stint, team: Team | undefined, tenures: Tenure[], player: Player) {
  const tenure = team ? tenures.find((t) => t.team === team.id && !t.to) : undefined;
  const cameFrom =
    !!tenure &&
    tenures.some((o) => o.team !== tenure.team && !!o.to && o.to <= (startDay(tenure) ?? ""));
  return sinceOf(stint, player.discipline, tenure, !!tenure && startUnknown(tenure, cameFrom));
}

/** What Leaguepedia has announced of the player lately: a move to another team, a leave, an
    extension. It may run ahead of the team the events still list them in. */
export function newsOf({ career }: Place, now: number) {
  const lately = isoDay(now - 120 * DAY);
  return career.places
    .flatMap((p) => p.moves.map((m) => ({ ...m, team: p.team })))
    .filter((m) => m.date >= lately)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 4);
}

/**
 * Whether a career event tells nothing of how it went. While the viewer keeps results of the
 * player's teams back, that is one that reaches into the time of the first match kept back.
 * Where no such match is at hand, this year's events are kept back.
 */
export function keptBack(atlas: Atlas, playerId: string, now: number) {
  const withheld = withheldOf(atlas);
  const firstKept = (id: string) =>
    atlas
      .matchesFor(id)
      .filter((m) => m.veiled)
      .map((m) => m.scheduledAt)
      .sort()[0]
      ?.slice(0, 10);
  return (e: CareerEvent) => {
    const ids = [e.team, playerId].filter((id): id is string => !!id && withheld.has(id));
    if (!ids.length) return false;
    const since = ids.flatMap((id) => firstKept(id) ?? []).sort()[0];
    const end = e.last ?? e.first ?? `${e.year}-12-31`;
    return since ? end >= since : e.year >= String(new Date(now).getUTCFullYear());
  };
}
