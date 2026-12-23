import { createFileRoute } from "@tanstack/react-router";
import { OrgPage } from "~/screens/org/org";

/** An organisation across games: its teams, its players, its places. */
export const Route = createFileRoute("/_app/org/$orgId")({
  component: function OrgRoute() {
    const { orgId } = Route.useParams();
    return <OrgPage orgId={orgId} />;
  },
});
