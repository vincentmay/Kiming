import type { DisciplineId } from "@bearing/domain";
import { leagueOf, mapResult, type PandaPast } from "@bearing/domain/pandascore";
import type { Fresh } from "../store/results";

/** What a page of a game's past matches gives the store: the results, and the leagues once each. */
export function resultsOfPage(list: PandaPast[], game: DisciplineId) {
  const results: Fresh[] = list.flatMap((m) => mapResult(m, game) ?? []);
  const leagues = [
    ...new Map(
      list.flatMap((m) => {
        const l = leagueOf(m);
        return l ? [[l.key, { ...l, game }] as const] : [];
      }),
    ).values(),
  ];
  return { results, leagues };
}
