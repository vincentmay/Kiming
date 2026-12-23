import { usePrefs } from "~/viewer/prefs";
import type { Atlas } from "@bearing/domain";
import { type Rated, isPredicted } from "@bearing/domain/rating";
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
import { chanceOf } from "./ratings";
import { useArchived } from "~/data/world/archive";
import { pinned } from "./clock";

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
): {
  reads: SeasonRead[];
  rows: SeasonRow[];
  atlas: Atlas;
  loading: boolean;
  /** A result of these seasons is kept from the viewer: who won what is then not said. */
  kept: boolean;
} {
  // A step may be another season's own (the World Cup's League event is a step of League's
  // international season): that season's row has its events, of which this one is wanted.
  const own = useMemo(() => new Set(seasons.map((s) => s.id)), [seasons]);
  const refs = useMemo(
    () => new Set(seasons.flatMap((s) => s.steps.flatMap((step) => step.ref ?? []))),
    [seasons],
  );
  const all = useSeasonRows(
    useMemo(
      () => [...own, ...[...refs].map((ref) => ref.slice(0, ref.lastIndexOf("/")))],
      [own, refs],
    ),
  );
  const rows = useMemo(
    () =>
      all.map((r) =>
        own.has(r.key)
          ? r
          : { ...r, events: r.events.filter((e) => refs.has(`${r.key}/${e.step}`)), listed: [] },
      ),
    [all, own, refs],
  );
  const ids = useMemo(
    () =>
      [
        ...new Set([
          ...rows.flatMap((r) => r.events.map((e) => e.tournament)),
          ...seasons.flatMap((s) => s.steps.flatMap((step) => step.events ?? [])),
        ]),
      ].slice(0, 20),
    [rows, seasons],
  );
  const archived = useArchived(atlas, ids, []);
  // A result the viewer keeps for later (Watch later) is left out of the matches already; what
  // the daily job found out besides (final places, who is listed at the next event) would tell
  // it all the same, so while any match of these seasons is kept back, it is not used.
  const { scores } = usePrefs();
  const kept = useMemo(() => {
    const ids = new Set(seasons.map((s) => s.id));
    const events = new Set([
      ...rows.flatMap((r) => r.events.map((e) => e.tournament)),
      ...archived.atlas.world.tournaments
        .filter((t) => t.season && ids.has(t.season.id))
        .map((t) => t.id),
    ]);
    return (
      // Events whose matches are not on hand have results all the same.
      scores === "all" ||
      archived.atlas.world.matches.some(
        (m) => m.veiled && m.status === "finished" && events.has(m.tournamentId),
      )
    );
  }, [rows, seasons, archived.atlas, scores]);
  const told = useMemo(
    () => (kept ? rows.map((r) => ({ ...r, listed: [], places: [] })) : rows),
    [kept, rows],
  );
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
  return { reads, rows: told, atlas: archived.atlas, loading: archived.loading, kept };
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
 * Each team's chance to finish within the cut of a table still being played: the fixtures left
 * played out many times over with Kiming's chances (RATINGS.md §5). Only where every fixture's
 * chance can be told: both teams rated and known well enough (`chanceOf`'s `shown`). A series'
 * length comes from its match where `lengthOf` knows it; a best of three otherwise.
 */
export function chancesOf(
  step: StepRead,
  ratings: ReadonlyMap<string, Rated>,
  now: number,
  lengthOf: (match: string) => number | undefined = () => undefined,
): Map<string, number> | undefined {
  const table = step.table;
  if (!table || !table.fixtures.length || step.state !== "now") return undefined;
  const cut = cutOf(step.rule);
  if (!cut) return undefined;
  const odds = new Map<string, number>();
  for (const { a, b, match } of table.fixtures) {
    const ra = ratings.get(a);
    const rb = ratings.get(b);
    // A game whose chances have not passed their backtest says none here either.
    if (!ra || !rb || !isPredicted(ra.game)) return undefined;
    const f = chanceOf(ra, rb, (match && lengthOf(match)) || 3, now);
    if (!f.shown) return undefined;
    // A drawn series (a best of two) is shared: half of it to each side.
    odds.set(`${a}|${b}`, f.win + f.draw / 2);
  }
  return simulate(
    table.lines,
    table.fixtures,
    cut,
    (a, b) => odds.get(`${a}|${b}`) ?? 1 - (odds.get(`${b}|${a}`) ?? 0.5),
    4000,
    7,
  );
}
