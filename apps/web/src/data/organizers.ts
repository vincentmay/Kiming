import { Atlas, type Competitor } from "@bearing/domain";
import { type HostedEvent, hostCountry, hostedEvent, hostsOf } from "@bearing/domain/organizers";
import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { api } from "../../convex/_generated/api";
import { reader } from "./backend";
import { withheldOf } from "~/viewer/hidden-scores";
import { pinned } from "./clock";

/**
 * An organiser's events (`hosted.ts` in the backend), with the ones the screens hold laid over
 * them: those are fresher, and already show only what the viewer lets them see. A winner of an
 * older event is left out while a result of theirs is kept back from the viewer, as a team's
 * page leaves out its titles then.
 *
 * The atlas that comes back also knows the winners' teams and players, for their marks.
 */
export function useOrganizerEvents(
  seen: Atlas,
  id: string,
): { events: HostedEvent[]; atlas: Atlas; loading: boolean } {
  const on = !!reader && !pinned();
  const { data, isPending } = useQuery({
    ...convexQuery(api.hosted.get, { id }),
    enabled: on,
  });
  const withheld = withheldOf(seen);
  const events = useMemo(() => {
    const here = new Map<string, HostedEvent>();
    for (const t of seen.world.tournaments)
      if ((t.hosts ?? hostsOf(t)).includes(id)) here.set(t.id, hostedEvent(t));
    const kept = (data?.events ?? []).map((stored) => {
      const e = { ...stored, country: hostCountry(stored.country) };
      if (here.has(e.id)) return here.get(e.id)!;
      if (e.winners?.some((w) => withheld.has(w))) return { ...e, winners: undefined };
      return e;
    });
    const all = [...kept, ...[...here.values()].filter((e) => !kept.some((k) => k.id === e.id))];
    return all.sort((a, b) => b.end.localeCompare(a.end) || b.start.localeCompare(a.start));
  }, [seen, data, id, withheld]);
  const atlas = useMemo(() => {
    const more = ((data?.competitors ?? []) as Competitor[]).filter((c) => !seen.competitor(c.id));
    if (!more.length) return seen;
    return new Atlas({ ...seen.world, competitors: [...seen.world.competitors, ...more] });
  }, [seen, data]);
  return { events, atlas, loading: on && isPending };
}
