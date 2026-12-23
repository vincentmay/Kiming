import { createFileRoute } from "@tanstack/react-router";
import { OrganizerPage } from "~/screens/organizer/organizer";

/** An organiser of events: every event of theirs Kiming has, across games and years. */
export const Route = createFileRoute("/_app/organizer/$organizerId")({
  component: function OrganizerRoute() {
    const { organizerId } = Route.useParams();
    return <OrganizerPage key={organizerId} organizerId={organizerId} />;
  },
});
