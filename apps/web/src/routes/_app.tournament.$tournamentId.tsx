import { createFileRoute } from "@tanstack/react-router";
import { TournamentPage } from "../bearing/tournament";

/**
 * An event, with what the viewer chose to look at in its address, so that a reload, a shared link
 * and the way back all show the same: the stage (`stage`), whoever is followed through the event
 * (`route`), and a table read head to head (`view=versus`).
 */
export const Route = createFileRoute("/_app/tournament/$tournamentId")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { stage?: string; route?: string; view?: "versus" } => ({
    ...(typeof search.stage === "string" && search.stage ? { stage: search.stage } : {}),
    ...(typeof search.route === "string" && search.route ? { route: search.route } : {}),
    ...(search.view === "versus" ? { view: "versus" as const } : {}),
  }),
  component: function TournamentRoute() {
    const { tournamentId } = Route.useParams();
    const { stage, route } = Route.useSearch();
    return <TournamentPage tournamentId={tournamentId} stage={stage} route={route} />;
  },
});
