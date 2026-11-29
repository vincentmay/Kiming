import { createFileRoute } from "@tanstack/react-router";
import { RankingsPage } from "../bearing/rankings";

/** Every game's rankings at a glance, or one game's with what can be drawn from them. */
export const Route = createFileRoute("/_app/rankings")({
  validateSearch: (search: Record<string, unknown>): { game?: string } =>
    typeof search.game === "string" && search.game ? { game: search.game } : {},
  component: function RankingsRoute() {
    const { game } = Route.useSearch();
    return <RankingsPage game={game} />;
  },
});
