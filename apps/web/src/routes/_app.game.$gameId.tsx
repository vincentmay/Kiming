import { createFileRoute } from "@tanstack/react-router";
import { ArchivedGamePage } from "~/screens/archive-game/archive-game";
import { numbersIn } from "~/parts/rows/match-row";

export const Route = createFileRoute("/_app/game/$gameId")({
  validateSearch: numbersIn("ply", "turn"),
  component: function GameRoute() {
    const { gameId } = Route.useParams();
    return <ArchivedGamePage gameId={gameId} />;
  },
});
