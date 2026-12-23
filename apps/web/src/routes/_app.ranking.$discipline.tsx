import { createFileRoute } from "@tanstack/react-router";
import { RankingPage } from "~/screens/ranking/ranking";
import { type SystemId, isSystemId } from "~/view/ranking-systems";

export const Route = createFileRoute("/_app/ranking/$discipline")({
  // `by` picks the system where a game has more than one: Kiming's own rating, or the one
  // somebody else keeps (Valve's, FIDE's standard list; FIDE's rapid and blitz lists are `rapid`
  // and `blitz`). Without it the page opens on Kiming's. `league` narrows Kiming's table to one
  // League league (`ps-league-293`, RATINGS.md §11.6), or opens it to `all` of them: without it
  // League shows its top leagues. `all`: the whole table and not its first
  // places, so that Back finds the row it left. `at`: the team or player a link came from, whose
  // row the table opens at.
  validateSearch: (
    search: Record<string, unknown>,
  ): { by?: SystemId; league?: string; all?: true; at?: string } => ({
    ...(isSystemId(search.by) ? { by: search.by } : {}),
    ...(typeof search.league === "string" && /^(all|ps-league-\d+)$/.test(search.league)
      ? { league: search.league }
      : {}),
    ...(search.all ? { all: true as const } : {}),
    ...(typeof search.at === "string" && search.at ? { at: search.at } : {}),
  }),
  component: function RankingRoute() {
    const { discipline } = Route.useParams();
    return <RankingPage {...Route.useSearch()} discipline={discipline} />;
  },
});
