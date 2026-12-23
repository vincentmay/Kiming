import { convexQuery } from "@convex-dev/react-query";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useMemo, useState } from "react";
import { Atlas, type Match, type World } from "@bearing/domain";
import { inParts, reader } from "~/data/backend";
import { rawOf } from "~/viewer/hidden-scores";
import { api } from "../../../convex/_generated/api";
import { useVeiled } from "./atlas";

/**
 * The same world with older events, teams and players read in. A screen reads the last few
 * weeks at once; a page about something from before then asks for it here, by name.
 */
export function useArchived(
  seen: Atlas,
  tournaments: string[],
  competitors: string[],
  /** Organisations whose teams are all wanted, whether the screens have them or not. */
  organizations: string[] = NONE,
): { atlas: Atlas; loading: boolean } {
  // Read into the whole world, and the viewer's marks laid over it again.
  const atlas = rawOf(seen);
  const wanted = useMemo(
    () => ({
      tournaments: [...new Set(tournaments)].filter((id) => !atlas.tournament(id)).sort(),
      // In the order asked, so that a list that grows at its end keeps its first parts.
      competitors: [...new Set(competitors)].filter((id) => !atlas.competitor(id)),
      organizations: [...new Set(organizations)].sort(),
    }),
    [atlas, tournaments, competitors, organizations],
  );
  const on =
    !!reader &&
    wanted.tournaments.length + wanted.competitors.length + wanted.organizations.length > 0;
  // The teams and players in parts: one read takes ARCHIVE_IDS of them (with their stints), the
  // events and organisations go with the first.
  const parts = useMemo(() => {
    const teams = inParts(wanted.competitors, ARCHIVE_IDS);
    return (teams.length ? teams : [[]]).map((competitors, i) => ({
      tournaments: i ? NONE : wanted.tournaments,
      competitors,
      organizations: i ? NONE : wanted.organizations,
    }));
  }, [wanted]);
  const { data, isPending } = useQueries({
    queries: parts.map((part) => ({ ...convexQuery(api.world.archive, part), enabled: on })),
    combine: allArchived,
  });
  const merged = useMemo(() => {
    if (!on || !data) return atlas;
    return withRead(atlas, data);
  }, [atlas, data, on]);
  return { atlas: useVeiled(merged), loading: on && isPending };
}

/** Teams and players one read of `world.archive` is asked for (it takes 200, stints and all). */
const ARCHIVE_IDS = 50;

type Archived = FunctionReturnType<typeof api.world.archive>;

/**
 * The parts' answers as one, as far as they have come: a part still on its way adds nothing yet,
 * so that what was shown stays while a longer list is read. A team or player that two parts
 * read is kept once.
 */
function allArchived(results: { data?: Archived; isPending: boolean }[]): {
  data: Archived | undefined;
  isPending: boolean;
} {
  const isPending = results.some((r) => r.isPending);
  const answered = results.flatMap((r) => (r.data ? [r.data] : []));
  if (!answered.length) return { data: undefined, isPending };
  const once = <T extends { id: string }>(list: T[]) => [
    ...new Map(list.map((x) => [x.id, x])).values(),
  ];
  return {
    data: {
      tournaments: once(answered.flatMap((d) => d.tournaments)),
      competitors: once(answered.flatMap((d) => d.competitors)),
      stints: once(answered.flatMap((d) => d.stints ?? [])),
    },
    isPending,
  };
}

const NONE: string[] = [];

const bare = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Finds an event by the name a source gives it, in the whole store: asked only when called. */
export function useEventNamed(): (name: string, game: string) => Promise<string | undefined> {
  const client = useQueryClient();
  return async (name, game) => {
    if (!reader) return undefined;
    try {
      const { tournaments } = await client.fetchQuery(
        convexQuery(api.world.search, { text: name.toLowerCase() }),
      );
      const is = bare(name);
      return tournaments.find(
        (t) => t.discipline === game && (bare(t.name) === is || bare(t.short) === is),
      )?.id;
    } catch {
      return undefined;
    }
  };
}

/** The world with what was read by name put in: whatever of it the world does not have yet. */
function withRead(
  atlas: Atlas,
  read: {
    tournaments: World["tournaments"];
    competitors: unknown[];
    stints?: World["stints"];
  },
): Atlas {
  const events = read.tournaments.filter((t) => !atlas.tournament(t.id));
  const people = (read.competitors as World["competitors"]).filter((c) => !atlas.competitor(c.id));
  const had = new Set(atlas.world.stints.map((s) => s.id));
  const stints = (read.stints ?? []).filter((s) => !had.has(s.id));
  if (!events.length && !people.length && !stints.length) return atlas;
  return new Atlas({
    ...atlas.world,
    tournaments: [...atlas.world.tournaments, ...events],
    competitors: [...atlas.world.competitors, ...people],
    stints: [...atlas.world.stints, ...stints],
  });
}

/**
 * Chess players of note as search found them: the other names they go by ("Bobby Fischer",
 * "Michail Tal") and how well known they are, by player id. Kept for the visit.
 */
export interface Notable {
  aka: string[];
  fame: number;
  born?: number;
  died?: number;
}

const notable = new Map<string, Notable>();

export function notableOf(id: string): Notable | undefined {
  return notable.get(id);
}

/**
 * The same world with the teams, players and events whose names match what was typed, from
 * the whole store: the screens have only the last few weeks at hand. Asked once typing has
 * paused.
 */
export function useFound(seen: Atlas, typed: string): Atlas {
  // Read into the whole world, and the viewer's marks laid over what was found as well.
  const atlas = rawOf(seen);
  const [term, setTerm] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setTerm(typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed]);
  const on = !!reader && term.length >= 2;
  const { data } = useQuery({
    ...convexQuery(api.world.search, { text: term.toLowerCase() }),
    enabled: on,
  });
  const read = useMemo(() => {
    for (const { id, ...p } of data?.people ?? []) notable.set(id, p);
    return on && data ? withRead(atlas, data) : atlas;
  }, [atlas, data, on]);
  return useVeiled(read);
}

/**
 * The same world with some of its matches whole. A list carries a match without the inside
 * of its games; a page about one match, or about one team's games, asks for those here. Until
 * they arrive the page stands on what the list has, and nothing waits.
 */
export function useDetailed(seen: Atlas, ids: string[]): { atlas: Atlas; loading: boolean } {
  // A match read whole is whole: the viewer's marks are laid over it again.
  const atlas = rawOf(seen);
  const wanted = useMemo(() => [...new Set(ids)].sort().slice(0, 200), [ids]);
  const on = !!reader && wanted.length > 0;
  const { data, isPending } = useQuery({
    ...convexQuery(api.world.detail, { ids: wanted }),
    enabled: on,
  });
  const detailed = useMemo(() => {
    if (!data?.length) return atlas;
    const whole = new Map(data.map((m) => [m.id, m as Match]));
    const had = new Set(atlas.world.matches.map((m) => m.id));
    return new Atlas({
      ...atlas.world,
      matches: [
        ...atlas.world.matches.map((m) => whole.get(m.id) ?? m),
        // A match from before the weeks a list reaches back is known only by being asked for.
        ...[...whole.values()].filter((m) => !had.has(m.id)),
      ],
    });
  }, [atlas, data]);
  return { atlas: useVeiled(detailed), loading: on && isPending };
}

/** How many matches one read of `listed` asks for, and how many an event page reads at most. */
const LISTED = 500;

const LISTED_MOST = 4000;

/**
 * Matches by name as a list needs them, the inside of their games left out: the matches of an
 * event the screens do not have at hand. An open of hundreds of games is read in a few parts,
 * each kept apart, so that a change to one game asks for its part alone again.
 */
export function useListed(seen: Atlas, ids: string[]): { atlas: Atlas; loading: boolean } {
  const atlas = rawOf(seen);
  const parts = useMemo(() => {
    const wanted = [...new Set(ids)].sort().slice(0, LISTED_MOST);
    return Array.from({ length: Math.ceil(wanted.length / LISTED) }, (_, i) =>
      wanted.slice(i * LISTED, (i + 1) * LISTED),
    );
  }, [ids]);
  const answers = useQueries({
    queries: parts.map((part) => ({
      ...convexQuery(api.world.listed, { ids: part }),
      enabled: !!reader,
    })),
  });
  // What changes when a part arrives: the list of answers itself is new every render.
  const stamp = answers.map((a) => a.dataUpdatedAt).join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `stamp` stands for the parts' data
  const listed = useMemo(() => {
    const found = answers.flatMap((a) => a.data ?? []);
    if (!found.length) return atlas;
    const whole = new Map(found.map((m) => [m.id, m as Match]));
    const had = new Set(atlas.world.matches.map((m) => m.id));
    return new Atlas({
      ...atlas.world,
      matches: [
        ...atlas.world.matches.map((m) => whole.get(m.id) ?? m),
        ...[...whole.values()].filter((m) => !had.has(m.id)),
      ],
    });
  }, [atlas, stamp]);
  const loading = !!reader && answers.some((a) => a.isPending);
  return { atlas: useVeiled(listed), loading };
}
