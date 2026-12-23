import { Atlas } from "@bearing/domain";
import { laidOver } from "@bearing/domain/grid";
import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { api } from "../../convex/_generated/api";
import { reader } from "./backend";
import { rawOf } from "~/viewer/hidden-scores";
import { useVeiled } from "~/data/world/atlas";

/**
 * The official record of League matches, from GRID (`convex/grid.ts`), laid over what the page
 * has: the official start time, and once a series is over who won each game and what happened
 * in it. Asked for only by the page about one match and the page about one event, which then
 * credit GRID as its terms ask; no other screen, and nothing outside the app, is sent it.
 *
 * `grid` says whether anything of GRID's is on the page.
 */
export function useOfficial(
  seen: Atlas,
  whole: { match?: string; event?: string },
  on: boolean,
): { atlas: Atlas; grid: boolean } {
  const { match, event } = whole;
  const one = useQuery({
    ...convexQuery(api.grid.match, { id: match ?? "" }),
    enabled: on && !!reader && !!match,
  });
  const many = useQuery({
    ...convexQuery(api.grid.event, { id: event ?? "" }),
    enabled: on && !!reader && !match && !!event,
  });
  const records = useMemo(
    () => (match ? (one.data ? [one.data] : []) : (many.data ?? [])),
    [match, one.data, many.data],
  );
  const raw = rawOf(seen);
  const laid = useMemo(() => {
    if (!records.length) return raw;
    const by = new Map(records.map((r) => [r.key, r]));
    let changed = false;
    const matches = raw.world.matches.map((m) => {
      const record = by.get(m.id);
      if (!record) return m;
      const next = laidOver(m, record);
      if (next !== m) changed = true;
      return next;
    });
    return changed ? new Atlas({ ...raw.world, matches }) : raw;
  }, [raw, records]);
  const veiled = useVeiled(laid);
  // Nothing was laid over: the page keeps the world it was given, veiled as it was.
  return { atlas: laid === raw ? seen : veiled, grid: records.length > 0 };
}
