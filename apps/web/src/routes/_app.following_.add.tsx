import { createFileRoute, redirect } from "@tanstack/react-router";

/** What there is to follow used to be a page of its own; it stands on Following now. */
export const Route = createFileRoute("/_app/following_/add")({
  beforeLoad: () => {
    throw redirect({ to: "/following", replace: true });
  },
});
