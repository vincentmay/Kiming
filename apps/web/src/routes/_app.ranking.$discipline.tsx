import { createFileRoute } from "@tanstack/react-router";
import { RankingPage } from "../bearing/ranking";
import { type SystemId, isSystemId } from "../bearing/systems";

export const Route = createFileRoute("/_app/ranking/$discipline")({
  // `by` picks the system where a game has more than one: Kiming's own rating, or the one
  // somebody else keeps (Valve's, FIDE's standard list; FIDE's rapid and blitz lists are `rapid`
  // and `blitz`). Without it the page opens on the one somebody else keeps. `league`
  // narrows Kiming's table to one group of teams: a tier (`tier:a`) or a League league
  // (`ps-league-293`, RATINGS.md §11.6).
  validateSearch: (search: Record<string, unknown>): { by?: SystemId; league?: string } => ({
    ...(isSystemId(search.by) ? { by: search.by } : {}),
    ...(typeof search.league === "string" && /^(tier:[a-e]|ps-league-\d+)$/.test(search.league)
      ? { league: search.league }
      : {}),
  }),
  component: function RankingRoute() {
    const { discipline } = Route.useParams();
    const { by, league } = Route.useSearch();
    return <RankingPage discipline={discipline} by={by} league={league} />;
  },
});
