import { createFileRoute } from "@tanstack/react-router";
import { RankingPage } from "../bearing/ranking";

export const Route = createFileRoute("/_app/ranking/$discipline")({
  // `by=kiming` opens on Kiming's own rating where the game has a ranking of its makers too.
  validateSearch: (search: Record<string, unknown>): { by?: "kiming" } =>
    search.by === "kiming" ? { by: "kiming" } : {},
  component: function RankingRoute() {
    const { discipline } = Route.useParams();
    const { by } = Route.useSearch();
    return <RankingPage key={by ?? ""} discipline={discipline} by={by} />;
  },
});
