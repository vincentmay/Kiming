import {
  Atlas,
  type CareerEvent,
  type CareerSpan,
  type Competitor,
  type DisciplineId,
  type EventPlayer,
  playedFor,
} from "@bearing/domain";
import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { api } from "../../convex/_generated/api";
import { reader } from "./backend";

/**
 * A League player's whole career as Leaguepedia has it (`rosters.career`), and who each team
 * entered at an event (`rosters.event`). Both are newer than some copies of the store: a store
 * that does not have them yet answers with an error, which here is the same as having nothing,
 * so that a page never breaks over a part it can do without. Nothing is asked twice.
 */

/** The teams a career names that the world does not have yet, put in for their marks and links. */
function withPeople(atlas: Atlas, competitors: Competitor[]): Atlas {
  const missing = competitors.filter((c) => !atlas.competitor(c.id));
  if (!missing.length) return atlas;
  return new Atlas({ ...atlas.world, competitors: [...atlas.world.competitors, ...missing] });
}

export interface LeagueCareer {
  /** The player's page on Leaguepedia, for the credit. */
  page: string;
  spans: CareerSpan[];
  events: CareerEvent[];
  /** The world with the career's teams in it. */
  atlas: Atlas;
}

/**
 * A League player's career from Leaguepedia, where the store has asked for it. Undefined for
 * every other game, while it is on its way, where the store has none, and where the store
 * cannot answer at all.
 */
export function useLeagueCareer(
  atlas: Atlas,
  player: string | undefined,
  game: DisciplineId | undefined,
): { career?: LeagueCareer; loading: boolean } {
  const asked = !!reader && !!player && game === "lol";
  const stored = useQuery({
    ...convexQuery(api.rosters.career, { player: player ?? "" }),
    enabled: asked,
    retry: false,
  });
  const data = stored.data;
  return useMemo(() => {
    if (!data || !data.events.length) return { loading: asked && stored.isPending };
    return {
      career: {
        page: data.page,
        spans: data.spans,
        events: data.events,
        atlas: withPeople(atlas, data.competitors),
      },
      loading: false,
    };
  }, [data, atlas, asked, stored.isPending]);
}

/** One player of a team at an event: entered by the event's source, played in its games, or both. */
export interface EventLineupPlayer extends EventPlayer {
  /** The event's source lists the player in the team's line-up for it. */
  entered: boolean;
}

/**
 * Who each team had at one event, by team id: everyone the event's source entered
 * (`rosters.event`) and everyone the games' lines show playing (`playedFor`), the most games
 * first, then those entered who played none. `matches` are the event's own matches, with their
 * lines where the page has them whole. Where the store cannot say who was entered, the lines
 * alone answer; where neither says anything, a team is not in the map.
 *
 * For the event pages: `const { teams } = useEventLineups(board.atlas, eventId, eventMatches)`,
 * then `teams.get(teamId)`; a player with `games: 0` was entered and did not play.
 */
export function useEventLineups(
  atlas: Atlas,
  event: string | undefined,
  matches: Parameters<typeof playedFor>[0],
): { teams: Map<string, EventLineupPlayer[]>; atlas: Atlas; loading: boolean } {
  const stored = useQuery({
    ...convexQuery(api.rosters.event, { event: event ?? "" }),
    enabled: !!reader && !!event,
    retry: false,
  });
  const data = stored.data;
  return useMemo(() => {
    const teams = new Map<string, EventLineupPlayer[]>();
    const ids = new Set([
      ...(data?.teams.map((t) => t.team) ?? []),
      ...matches.flatMap((m) => m.sides.flatMap((s) => (s.competitorId ? [s.competitorId] : []))),
    ]);
    for (const team of ids) {
      const entered = data?.teams.find((t) => t.team === team)?.players ?? [];
      const played = playedFor(matches, team);
      const list: EventLineupPlayer[] = played.map((p) => ({
        ...p,
        ...(!p.role && {
          role: entered.find((e) => e.player === p.playerId)?.role,
        }),
        entered: entered.some((e) => e.player === p.playerId),
      }));
      for (const e of entered)
        if (!played.some((p) => p.playerId === e.player))
          list.push({
            playerId: e.player,
            ...(e.role && { role: e.role }),
            games: 0,
            entered: true,
          });
      if (list.length) teams.set(team, list);
    }
    return {
      teams,
      atlas: withPeople(atlas, data?.competitors ?? []),
      loading: !!reader && !!event && stored.isPending && !stored.isError,
    };
  }, [data, matches, atlas, event, stored.isPending, stored.isError]);
}
