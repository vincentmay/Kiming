import { createFileRoute } from "@tanstack/react-router";
import { Today } from "~/screens/live/live";

/** Live, with the match the viewer put on top of it (`m=<match id>`), so a reload keeps it. */
export const Route = createFileRoute("/_app/")({
  validateSearch: (search: Record<string, unknown>): { m?: string } =>
    typeof search.m === "string" && search.m ? { m: search.m } : {},
  component: function LiveRoute() {
    const { m } = Route.useSearch();
    return <Today focus={m} />;
  },
});
