import { createFileRoute } from "@tanstack/react-router";
import { ErasPage } from "~/screens/eras/eras";

/** A game's eras: its most dominant years, longest reigns at #1 and widest leads over #2. */
export const Route = createFileRoute("/_app/eras/$discipline")({
  component: function ErasRoute() {
    const { discipline } = Route.useParams();
    return <ErasPage discipline={discipline} />;
  },
});
