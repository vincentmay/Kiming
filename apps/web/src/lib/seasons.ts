import type { Atlas } from "@bearing/domain";
import { confident, type Rated, winChance } from "@bearing/domain/rating";
import {
  type KnownPlace,
  SEASONS,
  type Season,
  type SeasonRead,
  type StepRead,
  readSeason,
  simulate,
  cutOf,
} from "@bearing/domain/seasons";
import { convexQuery } from "@convex-dev/react-query";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { api } from "../../convex/_generated/api";
import { reader } from "./backend";
import { useArchived, pinned } from "./world";

/**
 * Seasons on the screens: Kiming's own rules (`@bearing/domain/seasons`), the events the store
 * has marked as their steps, and the row the daily job keeps for each season (`seasons.ts` in
 * the backend): its older events by id, who is listed at an international event, and Valve's
 * standings of a Major's invitation day.
 */

/** The sample's seasons, moved along its calendar; asked for only on the sample world. */
const sampleSeasons = queryOptions({
  queryKey: ["seasons", "sample"],
  queryFn: async (): Promise<Season[]> =>
    (await import("@bearing/domain/sample/seasons")).SAMPLE_SEASONS,
  staleTime: Infinity,
});

/**
 * Every season, as this world has them. On the sample world, its own copies stand in for the
 * real seasons of the same id. Undefined only while the sample's are on their way.
 */
export function useSeasonBook(): readonly Season[] | undefined {
  const sample = pinned();
  const { data } = useQuery({ ...sampleSeasons, enabled: sample });
  return useMemo(() => {
    if (!sample) return SEASONS;
    if (!data) return undefined;
    return SEASONS.map((s) => data.find((x) => x.id === s.id) ?? s);
  }, [sample, data]);
}

export interface SeasonRow {
  key: string;
  events: { step: string; tournament: string }[];
  listed: { step: string; name: string; region: string; team?: string }[];
  places: KnownPlace[];
}

/** The daily job's rows for these seasons; none on the sample world, which has every event. */
export function useSeasonRows(ids: string[]): SeasonRow[] {
  const wanted = useMemo(() => [...new Set(ids)].sort(), [ids]);
  const { data } = useQuery({
    ...convexQuery(api.seasons.get, { ids: wanted }),
    enabled: !!reader && wanted.length > 0,
  });
  return data ?? [];
}

/**
 * Seasons read whole: their events from the archive where they are older than the weeks the
 * screens read at once, and what the rows add.
 */
export function useSeasons(
  atlas: Atlas,
  seasons: readonly Season[],
  now: number,
): { reads: SeasonRead[]; rows: SeasonRow[]; atlas: Atlas; loading: boolean } {
  const rows = useSeasonRows(useMemo(() => seasons.map((s) => s.id), [seasons]));
  const ids = useMemo(
    () => rows.flatMap((r) => r.events.map((e) => e.tournament)).slice(0, 20),
    [rows],
  );
  const archived = useArchived(atlas, ids, []);
  // A result the viewer keeps for later (Watch later) is left out of the matches already; what
  // the daily job found out besides (final places, who is listed at the next event) would tell
  // it all the same, so while any match of these seasons is kept back, it is not used.
  const told = useMemo(() => {
    const ids = new Set(seasons.map((s) => s.id));
    const events = new Set([
      ...rows.flatMap((r) => r.events.map((e) => e.tournament)),
      ...archived.atlas.world.tournaments
        .filter((t) => t.season && ids.has(t.season.id))
        .map((t) => t.id),
    ]);
    const kept = archived.atlas.world.matches.some((m) => m.veiled && events.has(m.tournamentId));
    return kept ? rows.map((r) => ({ ...r, listed: [], places: [] })) : rows;
  }, [rows, seasons, archived.atlas]);
  const reads = useMemo(
    () =>
      seasons.map((season) =>
        readSeason(
          archived.atlas,
          season,
          now,
          told.flatMap((r) => r.places),
        ),
      ),
    [archived.atlas, seasons, now, told],
  );
  return { reads, rows: told, atlas: archived.atlas, loading: archived.loading };
}

/** The season of a team: the latest league season with an event the team is in. */
export function seasonOfTeam(
  atlas: Atlas,
  book: readonly Season[],
  teamId: string,
): Season | undefined {
  const team = atlas.team(teamId);
  if (!team) return undefined;
  const marked = atlas.world.tournaments.filter(
    (t) => t.season && t.discipline === team.discipline && t.participantIds.includes(teamId),
  );
  const seasons = book.filter(
    (s) => s.game === team.discipline && s.region && marked.some((t) => t.season!.id === s.id),
  );
  return seasons.sort((x, y) => y.year - x.year)[0];
}

/**
 * Kiming's chance for each team of a table to finish within its cut: the series left played out
 * many times, each won with the chance the two teams' ratings give. Only where every team still
 * to play has a confident rating, as the ratings' own page shows them; otherwise nothing.
 */
export function chancesOf(
  step: StepRead,
  ratings: ReadonlyMap<string, Rated>,
  now: number,
): Map<string, number> | undefined {
  const table = step.table;
  if (!table || !table.fixtures.length || step.state !== "now") return undefined;
  const cut = cutOf(step.rule);
  if (!cut) return undefined;
  const sure = (id: string) => {
    const r = ratings.get(id);
    return r && confident(r, now) ? r : undefined;
  };
  if (!table.fixtures.every(({ a, b }) => sure(a) && sure(b))) return undefined;
  return simulate(
    table.lines,
    table.fixtures,
    cut,
    (a, b) => winChance(sure(a)!, sure(b)!),
    4000,
    7,
  );
}
