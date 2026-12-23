import { countryOfFederation } from "@bearing/domain/lichess";
import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";
import { api } from "../../convex/_generated/api";
import { reader } from "./backend";
import { askEdge, json } from "./edge";
import { HOUR } from "@bearing/domain/days";

/**
 * Chess players Bearing does not have in an event right now, from the list FIDE keeps of every
 * rated player, as Lichess serves it (lichess.org/api, open to any page). Lichess is asked by
 * Kiming's edge, once for everyone (see `ask`); nothing is stored.
 */
export interface FidePlayer {
  /** The id Bearing uses for chess players everywhere: `fide-<number>`. */
  id: string;
  name: string;
  family: string;
  country: string;
  title?: string;
  born?: number;
  ratings: { label: string; value: number }[];
  image?: string;
  imageLarge?: string;
  credit?: string;
}

interface Raw {
  id: number;
  name: string;
  federation?: string;
  year?: number;
  title?: string;
  standard?: number;
  rapid?: number;
  blitz?: number;
  photo?: { small?: string; medium?: string; credit?: string };
}

function read(raw: Raw): FidePlayer {
  const [family = raw.name, given] = raw.name.split(",").map((part) => part.trim());
  return {
    id: `fide-${raw.id}`,
    name: given ? `${given} ${family}` : family,
    family,
    country: countryOfFederation(raw.federation),
    title: raw.title,
    born: raw.year,
    ratings: [
      { label: "Classical", value: raw.standard },
      { label: "Rapid", value: raw.rapid },
      { label: "Blitz", value: raw.blitz },
    ].filter((r): r is { label: string; value: number } => !!r.value),
    image: raw.photo?.small,
    imageLarge: raw.photo?.medium,
    credit: raw.photo?.credit?.replace(/\s*<[^>]*>/g, ""),
  };
}

const BASE = "https://lichess.org/api/fide/player";

/**
 * Lichess's answer, kept by Kiming's edge for everyone (`functions/data/fide/`): a player for a
 * week, a search for a day. Where there is no edge, this browser asks Lichess itself.
 */
async function ask<T>(edge: string, source: string): Promise<T | null> {
  const kept = await askEdge(edge);
  if (kept) return json<T>(kept);
  const response = await fetch(source, { headers: { Accept: "application/json" } }).catch(
    () => null,
  );
  return json<T>(response);
}

/** Players whose name matches what was typed, strongest first. Asked once typing has paused. */
export function useFideSearch(typed: string): FidePlayer[] {
  const [term, setTerm] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setTerm(typed.trim()), 320);
    return () => clearTimeout(timer);
  }, [typed]);
  const { data } = useQuery({
    queryKey: ["fide-search", term.toLowerCase()],
    queryFn: async () =>
      (await ask<Raw[]>(
        `/data/fide/search?q=${encodeURIComponent(term)}`,
        `${BASE}?q=${encodeURIComponent(term)}`,
      )) ?? [],
    enabled: term.length >= 3,
    staleTime: 10 * 60_000,
  });
  if (term.length < 3 || !data) return [];
  // Typed on since: of the answer to what was typed before, only those who still fit.
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  return data
    .filter((p) => term === typed.trim() || words.every((w) => p.name.toLowerCase().includes(w)))
    .map(read)
    .sort((x, y) => (y.ratings[0]?.value ?? 0) - (x.ratings[0]?.value ?? 0))
    .slice(0, 6);
}

/** One player by their Bearing id, or null while it is not known or when there is none. */
export function useFidePlayer(id: string): { player: FidePlayer | null; waiting: boolean } {
  const number = id.startsWith("fide-") ? id.slice("fide-".length) : "";
  const { data, isPending } = useQuery({
    queryKey: ["fide-player", number],
    queryFn: async () => ask<Raw>(`/data/fide/player/${number}`, `${BASE}/${number}`),
    enabled: /^\d+$/.test(number),
    staleTime: HOUR,
  });
  return { player: data ? read(data) : null, waiting: /^\d+$/.test(number) && isPending };
}

/**
 * FIDE's top players by standard, rapid and blitz rating, as Kiming last put the lists together
 * (`convex/fide.ts`).
 */
export type FideTop = NonNullable<FunctionReturnType<typeof api.fide.top>>;

/**
 * The lists, read only by the screens that show them: undefined while they are on their way,
 * null where there are none (before the first refresh, or with no backend, on the sample world).
 */
export function useFideTop(wanted: boolean): FideTop | null | undefined {
  const { data, isError } = useQuery({
    ...convexQuery(api.fide.top, {}),
    enabled: !!reader && wanted,
    retry: false,
  });
  // A backend without the lists yet (an older deployment) is the same as none.
  if (!reader || !wanted || isError) return null;
  return data;
}
