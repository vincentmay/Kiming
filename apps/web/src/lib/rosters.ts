import {
  Atlas,
  type Competitor,
  type DisciplineId,
  type Move,
  type Squad,
  type SquadMember,
  type SquadMove,
  type Tenure,
  type World,
  careerOf,
  movesOf,
} from "@bearing/domain";
import { convexQuery } from "@convex-dev/react-query";
import { queryOptions, useQueries, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { api } from "../../convex/_generated/api";
import { reader } from "./backend";

/**
 * Roster history on the screens: a team's stretches and moves, a player's career, and the
 * latest moves of a game. Read from the store's own small queries (`convex/rosters.ts`), apart
 * from the world, by the pages that show them; on the sample world, from the sample's own
 * history, worked out in the browser.
 */

interface Bundle {
  main: Tenure[];
  around: Tenure[];
  competitors: Competitor[];
  /** A League team's roster now, from Leaguepedia; absent where the backend has none yet. */
  squad?: Squad | null;
  /** Where a player stands in the squads of their teams. */
  places?: SquadPlace[];
}

/** One person's place in a team's squad: in it now, and what was announced of them. */
export interface SquadPlace {
  team: string;
  page: string;
  member?: SquadMember;
  moves: SquadMove[];
}

const NONE: Bundle = { main: [], around: [], competitors: [] };

/** The sample's whole roster history, worked out once from the sample's teams and players. */
function sampleQuery(world: World) {
  return queryOptions({
    queryKey: ["tenures", "sample"],
    queryFn: async (): Promise<Tenure[]> => {
      const { sampleTenures } = await import("@bearing/domain/sample");
      return sampleTenures(world);
    },
    staleTime: Infinity,
  });
}

/** The teams and players the history names that the world does not have yet, put in. */
function withPeople(atlas: Atlas, competitors: Competitor[]): Atlas {
  const missing = competitors.filter((c) => !atlas.competitor(c.id));
  if (!missing.length) return atlas;
  return new Atlas({ ...atlas.world, competitors: [...atlas.world.competitors, ...missing] });
}

/** A bundle from the sample's history: some stretches, and the players' others around them. */
function sampleBundle(all: Tenure[] | undefined, pick: (t: Tenure) => boolean): Bundle {
  if (!all) return NONE;
  const main = all.filter(pick);
  const players = new Set(main.map((t) => t.player));
  const had = new Set(main.map((t) => t.id));
  return {
    main,
    around: all.filter((t) => players.has(t.player) && !had.has(t.id)),
    competitors: [],
  };
}

export interface TeamHistory {
  /** Every stretch of every player in the team, the earliest first. */
  tenures: Tenure[];
  /** The team's joins and leaves, the latest first. */
  moves: Move[];
  /** The world with the history's teams and players in it. */
  atlas: Atlas;
  /** The team's roster now as Leaguepedia has it (League only), or null. */
  squad: Squad | null;
  loading: boolean;
}

/** One team's roster history and moves. */
export function useTeamHistory(atlas: Atlas, team: string | undefined): TeamHistory {
  const stored = useQuery({
    ...convexQuery(api.rosters.team, { team: team ?? "" }),
    enabled: !!reader && !!team,
  });
  const sample = useQuery({ ...sampleQuery(atlas.world), enabled: !reader && !!team });
  const data = stored.data;
  const all = sample.data;
  return useMemo(() => {
    const bundle = reader ? (data ?? NONE) : sampleBundle(all, (t) => t.team === team);
    return {
      tenures: bundle.main,
      moves: movesOf(bundle.main, bundle.around),
      atlas: withPeople(atlas, bundle.competitors),
      squad: bundle.squad ?? null,
      loading: reader ? !data : !all,
    };
  }, [data, all, team, atlas]);
}

/** One player's career: every team they have been in, the latest first. */
export function useCareer(
  atlas: Atlas,
  player: string | undefined,
): { tenures: Tenure[]; atlas: Atlas; places: SquadPlace[]; loading: boolean } {
  const stored = useQuery({
    ...convexQuery(api.rosters.player, { player: player ?? "" }),
    enabled: !!reader && !!player,
  });
  const sample = useQuery({ ...sampleQuery(atlas.world), enabled: !reader && !!player });
  const data = stored.data;
  const all = sample.data;
  return useMemo(() => {
    const bundle = reader ? (data ?? NONE) : sampleBundle(all, (t) => t.player === player);
    return {
      tenures: careerOf(bundle.main),
      atlas: withPeople(atlas, bundle.competitors),
      places: bundle.places ?? [],
      loading: reader ? !data : !all,
    };
  }, [data, all, player, atlas]);
}

/**
 * The world with each player named in the team whose squad has them (League, from Leaguepedia):
 * the events' own source lists a guest for a day as well, and runs behind a move.
 */
export function useAtHome(atlas: Atlas, a: string | undefined, b: string | undefined): Atlas {
  const lol = (id: string | undefined) =>
    id && atlas.player(id)?.discipline === "lol" ? id : undefined;
  const first = useCareer(atlas, lol(a));
  const second = useCareer(first.atlas, lol(b));
  return useMemo(() => {
    let world = second.atlas.world;
    for (const [id, career] of [
      [lol(a), first],
      [lol(b), second],
    ] as const) {
      const place = career.places.find((p) => p.member);
      const now = world.stints.find((s) => s.playerId === id && !s.to);
      if (!id || !place || now?.teamId === place.team) continue;
      world = {
        ...world,
        stints: [
          ...world.stints.filter((s) => s.playerId !== id || s.to),
          {
            id: `squad-${id}`,
            playerId: id,
            teamId: place.team,
            role: place.member!.role ?? "",
          },
        ],
      };
    }
    return world === second.atlas.world ? second.atlas : new Atlas(world);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [first, second, a, b]);
}

/** Moves of one game read at once. */
const FEED = 40;

/** The answers for each game, kept the same object for as long as none of them changes. */
function combined(results: { data?: Bundle; isPending: boolean }[]) {
  return { bundles: results.map((r) => r.data ?? NONE), pending: results.some((r) => r.isPending) };
}

/**
 * The latest moves of some games, the moves of `teams` (the viewer's own) among them, the latest
 * first, by game. `games` is best kept the same array between renders.
 */
export function useMoves(
  atlas: Atlas,
  games: DisciplineId[],
  teams: string[],
): { moves: Map<DisciplineId, Move[]>; atlas: Atlas; loading: boolean } {
  const stored = useQueries({
    queries: games.map((game) => ({
      ...convexQuery(api.rosters.moves, {
        game,
        teams: teams.filter((id) => atlas.team(id)?.discipline === game).sort(),
      }),
      enabled: !!reader,
    })),
    combine: combined,
  });
  const sample = useQuery({ ...sampleQuery(atlas.world), enabled: !reader && games.length > 0 });
  const all = sample.data;
  return useMemo(() => {
    const bundles = reader
      ? stored.bundles
      : games.map((game) => sampleBundle(all, (t) => t.game === game && !t.minor));
    const moves = new Map<DisciplineId, Move[]>();
    games.forEach((game, i) => {
      const b = bundles[i] ?? NONE;
      moves.set(game, movesOf(b.main, b.around).slice(0, FEED));
    });
    return {
      moves,
      atlas: withPeople(
        atlas,
        bundles.flatMap((b) => b.competitors),
      ),
      loading: reader ? stored.pending : !all,
    };
  }, [games, stored, all, atlas]);
}
