import { createFileRoute } from "@tanstack/react-router";
import { ArchivedGamePage } from "../bearing/archive-game";
import { numbersIn } from "../bearing/rows";

export const Route = createFileRoute("/_app/game/$gameId")({
  validateSearch: numbersIn("ply", "turn"),
  component: function GameRoute() {
    const { gameId } = Route.useParams();
    return <ArchivedGamePage gameId={gameId} />;
  },
});
