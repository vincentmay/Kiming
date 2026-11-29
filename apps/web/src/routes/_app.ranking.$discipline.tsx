import { createFileRoute } from "@tanstack/react-router";
import { RankingPage } from "../bearing/ranking";
import type { SystemId } from "../bearing/systems";

export const Route = createFileRoute("/_app/ranking/$discipline")({
  // `by` picks the system where a game has more than one: Kiming's own rating, or the one
  // somebody else keeps (Valve's, FIDE's). Without it the page opens on the latter.
  validateSearch: (search: Record<string, unknown>): { by?: SystemId } =>
    search.by === "kiming" || search.by === "official" ? { by: search.by } : {},
  component: function RankingRoute() {
    const { discipline } = Route.useParams();
    const { by } = Route.useSearch();
    return <RankingPage discipline={discipline} by={by} />;
  },
});
