import { createFileRoute } from "@tanstack/react-router";
import { SeasonPage } from "../bearing/season";

export const Route = createFileRoute("/_app/season/$seasonId")({
  component: function SeasonRoute() {
    const { seasonId } = Route.useParams();
    return <SeasonPage seasonId={seasonId} />;
  },
});
