import { createFileRoute } from "@tanstack/react-router";
import { ArchivedGamePage } from "../bearing/archive-game";

export const Route = createFileRoute("/_app/game/$gameId")({
  component: function GameRoute() {
    const { gameId } = Route.useParams();
    return <ArchivedGamePage gameId={gameId} />;
  },
});
