import { keepPreviousData, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";
import type { Match, World } from "@bearing/domain";
import { mergeMatches, type Seen, stillShown } from "@bearing/domain/freshness";
import { reader } from "~/data/backend";
import { setClock, useSlot } from "~/data/clock";
import { keep, liveQuery, recentQuery, snapshotQuery, worldQuery } from "./load";

function useLocalWorld(): World {
  return useSuspenseQuery(worldQuery).data;
}

/** Matches that were being played at the last reading and are not now, as last seen. */
type Lingering = (Seen<Match> & { left: number })[];

function useStoredWorld(): World {
  const snapshot = useSuspenseQuery(snapshotQuery).data;
  const live = useSuspenseQuery(liveQuery);
  const recent = useQuery({
    ...recentQuery(useSlot()),
    placeholderData: keepPreviousData,
    // The window moves every half hour; the one before is let go soon after.
    gcTime: 60_000,
  });
  const recentMatches = (recent.data ?? NO_MATCHES) as Match[];

  // A match that leaves the live part is shown as it was last seen until a newer reading says
  // what became of it: it never drops out of the screens in between.
  const lingering = useRef<{ before?: { matches: Match[]; asOf: number }; kept: Lingering }>({
    kept: [],
  });
  const left = useMemo(() => {
    const was = lingering.current;
    if (was.before?.matches === live.data) return was.kept;
    const now = { matches: live.data, asOf: live.dataUpdatedAt };
    was.kept = stillShown(was.kept, was.before, now, Date.now());
    was.before = now;
    return was.kept;
  }, [live.data, live.dataUpdatedAt]);

  const matches = useMemo(
    () =>
      mergeMatches([
        { matches: snapshot.settled, asOf: snapshot.asOf },
        ...left.map((k) => ({ matches: [k.match], asOf: k.asOf })),
        { matches: recentMatches, asOf: recent.isPlaceholderData ? 0 : recent.dataUpdatedAt },
        { matches: live.data, asOf: live.dataUpdatedAt },
      ]),
    [
      snapshot,
      left,
      recentMatches,
      recent.isPlaceholderData,
      recent.dataUpdatedAt,
      live.data,
      live.dataUpdatedAt,
    ],
  );

  useEffect(() => {
    if (!snapshot.frame.ready) return;
    keep({
      snapshot,
      live: live.data,
      liveAsOf: live.dataUpdatedAt,
      recent: recentMatches,
      recentAsOf: recent.dataUpdatedAt,
    });
  }, [snapshot, live.data, live.dataUpdatedAt, recentMatches, recent.dataUpdatedAt]);

  return useMemo(() => {
    const { clock, ready: _ready, ...rest } = snapshot.frame;
    setClock(clock);
    // A game nothing is known about is not offered. A game between seasons has no event in the
    // weeks read at once, but the store still has its teams, their history and their search
    // results, so the store says which games it knows (`known`). Every game stays drawable:
    // a search can bring up a team of any game.
    const { known, ...kept } = rest as typeof rest & { known?: string[] };
    const played = new Set([
      ...(known ?? []),
      ...kept.tournaments.map((t) => t.discipline),
      ...kept.competitors.map((c) => c.discipline),
    ]);
    // A match is drawn inside its event's stage. One whose event does not list that stage (an
    // event a source has since laid out anew) has nowhere to be drawn, and is left out rather
    // than break every page that lists it.
    const stages = new Set(kept.tournaments.flatMap((t) => t.stages.map((s) => `${t.id} ${s.id}`)));
    const placed = matches.filter((m) => stages.has(`${m.tournamentId} ${m.stageId}`));
    return {
      ...kept,
      allDisciplines: kept.disciplines,
      disciplines: kept.disciplines.filter((d) => played.has(d.id)),
      now: clock ? clock.pinned : new Date().toISOString(),
      matches: placed.length === matches.length ? matches : placed,
      // Nobody starts out following anything: a first look shows the welcome, which asks.
      follows: [],
    };
  }, [snapshot, matches]);
}

const NO_MATCHES: Match[] = [];

export const useWorld: () => World = reader ? useStoredWorld : useLocalWorld;
