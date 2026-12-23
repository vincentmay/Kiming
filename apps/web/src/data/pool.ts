import { useQuery } from "@tanstack/react-query";
import { askEdge, json } from "./edge";
import { HOUR } from "@bearing/domain/days";
import { poolUrl } from "@bearing/domain/champion-pool";

/**
 * The champions a League player has played this year, with games and wins: counted by
 * Leaguepedia (lol.fandom.com, CC BY-SA 3.0). Kiming's edge asks the wiki once a day for each
 * player and keeps the answer for everyone (`functions/data/pool.json.ts`); where there is no
 * edge, the viewer's own browser asks, which the wiki allows from any page. Nothing of it is
 * stored.
 */
interface Played {
  champion: string;
  games: number;
  wins: number;
}

type Answer = { cargoquery?: { title?: { champion?: string; games?: string; wins?: string } }[] };

/** The wiki asked from this browser, as before there was an edge. */
async function fromWiki(handle: string, team: string, year: number): Promise<Answer | null> {
  const response = await fetch(poolUrl({ handle, team, year }, "*")).catch(() => null);
  return json<Answer>(response);
}

export function useChampionPool(
  handle: string | undefined,
  team: string | undefined,
  year: number,
): Played[] {
  const { data } = useQuery({
    queryKey: ["champion-pool", handle, team, year],
    enabled: !!handle && !!team,
    staleTime: 6 * HOUR,
    queryFn: async (): Promise<Played[]> => {
      if (!handle || !team) return [];
      const edge = await askEdge(
        `/data/pool.json?${new URLSearchParams({ handle, team, year: String(year) }).toString()}`,
      );
      const body = edge ? await json<Answer>(edge) : await fromWiki(handle, team, year);
      return (body?.cargoquery ?? []).flatMap((row) =>
        row.title?.champion
          ? [
              {
                champion: row.title.champion,
                games: Number(row.title.games) || 0,
                wins: Number(row.title.wins) || 0,
              },
            ]
          : [],
      );
    },
  });
  return data ?? [];
}
