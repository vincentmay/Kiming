import { createFileRoute } from "@tanstack/react-router";
import { SeasonPage } from "~/screens/season/season";

/**
 * A season, with the step being looked at (`step`) in its address, so that a reload, a shared
 * link and the way back show the same.
 */
export const Route = createFileRoute("/_app/season/$seasonId")({
  validateSearch: (search: Record<string, unknown>): { step?: string; view?: "versus" } => ({
    ...(typeof search.step === "string" && search.step ? { step: search.step } : {}),
    ...(search.view === "versus" ? { view: "versus" as const } : {}),
  }),
  component: function SeasonRoute() {
    const { seasonId } = Route.useParams();
    const { step } = Route.useSearch();
    return <SeasonPage seasonId={seasonId} step={step} />;
  },
});
