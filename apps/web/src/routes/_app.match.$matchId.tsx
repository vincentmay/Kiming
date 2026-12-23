import { createFileRoute } from "@tanstack/react-router";
import { MatchPage } from "~/screens/match/match";
import { numbersIn } from "~/parts/rows/match-row";

export const Route = createFileRoute("/_app/match/$matchId")({
  validateSearch: numbersIn("game", "ply", "whole", "turn"),
  component: function MatchRoute() {
    const { matchId } = Route.useParams();
    return <MatchPage matchId={matchId} />;
  },
});
